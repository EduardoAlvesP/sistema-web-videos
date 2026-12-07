/**
 * Watch party (T36): player sincronizado + chat.
 *
 * Carregado sob demanda pelo app.js só na tela da sala (import dinâmico; o Vite separa
 * em outro arquivo). Nada de script inline: o CSP não deixa.
 *
 * Fluxo:
 *  - o servidor é a fonte da verdade. Quem não é host nunca "conta o tempo" sozinho:
 *    aplica o estado que chega pelo canal (SSE) ou o que o GET de estado devolve;
 *  - o host manda POST de estado em play, pause e seek, e reenvia a cada 5s (heartbeat),
 *    para corrigir quem reconectou ou ficou com a aba em segundo plano;
 *  - autoplay com som é bloqueado pelo navegador: a sala só toca depois do clique em
 *    "Entrar na sessão" (cada participante clica uma vez). Isso é o fluxo, não um bug.
 */
import { Transmit } from '@adonisjs/transmit-client'

/**
 * Diferença (em segundos) entre o meu player e o host acima da qual eu dou seekTo.
 * Abaixo disso deixo rodar: a rede e o heartbeat sempre trazem uns décimos de atraso,
 * e cada seekTo faz o YouTube rebufferizar. Limiar baixo demais = vídeo engasgando a
 * cada heartbeat; alto demais = gente vendo cenas diferentes. 2s é o meio-termo.
 */
const LIMIAR_SEEK_SEGUNDOS = 2

/** Intervalo do heartbeat do host (o servidor não exige; é só para corrigir os outros). */
const HEARTBEAT_MS = 5000

/** Espera depois do último movimento da barra antes de mandar o seek (não inunda o servidor). */
const DEBOUNCE_SEEK_MS = 300

/** Estados do YT.Player (YT.PlayerState), repetidos aqui para não depender do global. */
const YT_ENCERRADO = 0
const YT_TOCANDO = 1
const YT_PAUSADO = 2
const YT_CARREGANDO = 3

export function iniciarSala(raiz) {
  const $ = (seletor) => raiz.querySelector(seletor)

  const codigo = raiz.dataset.codigo
  const eu = Number(raiz.dataset.eu)
  const csrf = raiz.dataset.csrf
  const urlEstado = raiz.dataset.urlEstado
  const urlMensagem = raiz.dataset.urlMensagem

  let hostId = Number(raiz.dataset.hostId)
  let ultimoEstado = lerJson(raiz.dataset.sincronia)
  let player = null
  let playerPronto = false
  let liberado = false // já clicou em "Entrar na sessão"
  let arrastando = false
  let transmit = null
  let saindo = false // clicou em "Sair da sessão"
  let silencioAte = 0 // host: não reenvia estado enquanto aplica o estado da sala

  const souHost = () => hostId === eu

  // ---------------------------------------------------------------- player

  carregarApiDoYoutube()
    .then((YT) => {
      player = new YT.Player('sala-player', {
        videoId: raiz.dataset.youtubeId,
        playerVars: {
          // controles do YouTube escondidos: o host usa os nossos, os outros só assistem
          controls: 0,
          disablekb: 1,
          rel: 0,
          playsinline: 1,
          enablejsapi: 1,
          // a origem REAL da página (no Codespaces ela difere do APP_URL); se não bater,
          // o YouTube ignora os comandos postMessage do player
          origin: window.location.origin,
        },
        events: {
          onReady: () => {
            playerPronto = true
            atualizarControles()
          },
          onStateChange: aoMudarEstadoDoPlayer,
          onError: () => avisarConexao('O YouTube não conseguiu tocar este vídeo.'),
        },
      })
    })
    .catch(() => avisarConexao('Não deu para carregar o player do YouTube.'))

  /** Host: cada play/pause vira um POST de estado (os outros seguem). */
  function aoMudarEstadoDoPlayer(evento) {
    atualizarControles()
    if (!souHost() || !liberado || Date.now() < silencioAte) return
    if (evento.data === YT_TOCANDO) enviarEstado('tocando')
    if (evento.data === YT_PAUSADO || evento.data === YT_ENCERRADO) enviarEstado('pausado')
  }

  /** Participante: segue o estado do servidor; seek só se passou do limiar. */
  function aplicarEstado(estado) {
    ultimoEstado = estado
    if (!playerPronto || !liberado || souHost()) return
    try {
      const diferenca = Math.abs(player.getCurrentTime() - estado.posicao)
      const pulou = diferenca > LIMIAR_SEEK_SEGUNDOS
      if (pulou) player.seekTo(estado.posicao, true)

      const atual = player.getPlayerState()
      if (estado.estado === 'tocando' && atual !== YT_TOCANDO && atual !== YT_CARREGANDO) {
        player.playVideo()
      } else if (
        estado.estado === 'pausado' &&
        (pulou || atual === YT_TOCANDO || atual === YT_CARREGANDO)
      ) {
        // seekTo num vídeo parado faz o YouTube começar a tocar: pausa de novo
        player.pauseVideo()
      }
    } catch (erro) {
      console.error('Falha ao aplicar o estado da sala', erro)
    }
  }

  /** Pergunta ao servidor onde o vídeo deveria estar agora (entrada, volta à aba, reconexão). */
  async function sincronizar() {
    try {
      const resposta = await fetch(urlEstado, { headers: { Accept: 'application/json' } })
      if (!resposta.ok) throw new Error(`HTTP ${resposta.status}`)
      const estado = await resposta.json()
      if (estado.encerrada) return saindo || window.location.reload()
      trocarHost(estado.hostId)
      aplicarEstado(estado)
      return estado
    } catch (erro) {
      console.error('Falha ao sincronizar', erro)
      avisarConexao('Não deu para buscar o estado da sala.')
    }
  }

  async function enviarEstado(estado, segundo) {
    if (!playerPronto) return
    try {
      const corpo = { estado, segundo: segundo ?? player.getCurrentTime() }
      const resposta = await postJson(urlEstado, corpo)
      if (resposta.status === 403) {
        // o comando mudou de mão e a notícia ainda não chegou: pergunta ao servidor
        await sincronizar()
        return
      }
      if (resposta.status === 410) return saindo || window.location.reload()
      if (!resposta.ok) throw new Error(`HTTP ${resposta.status}`)
      ultimoEstado = await resposta.json()
    } catch (erro) {
      console.error('Falha ao enviar o estado', erro)
      avisarConexao('O seu comando não chegou à sala.')
    }
  }

  // heartbeat do host: mesmo pausado, reenviar corrige quem chegou ou reconectou
  setInterval(() => {
    if (!souHost() || !liberado || !playerPronto) return
    const tocando = player.getPlayerState() === YT_TOCANDO
    enviarEstado(tocando ? 'tocando' : 'pausado')
  }, HEARTBEAT_MS)

  // aba voltou ao primeiro plano (timers ficam lentos em segundo plano): ressincroniza
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && liberado && !souHost()) sincronizar()
  })

  // "Entrar na sessão": o clique libera o som; daí aplica o estado do servidor
  $('[data-entrar-sessao-botao]').addEventListener('click', async () => {
    liberado = true
    $('[data-entrar-sessao]').hidden = true
    if (!playerPronto) return
    // o clique já conta como interação do usuário: a partir daqui o player pode tocar com som
    const estado = (await sincronizar()) ?? ultimoEstado
    if (souHost() && estado && estado.posicao > 0) {
      // host que recarregou a página continua de onde a sala estava, sem reenviar nada
      // enquanto o player se ajeita (o seekTo pode disparar PLAYING/PAUSED sozinho)
      silencioAte = Date.now() + 1500
      player.seekTo(estado.posicao, true)
      if (estado.estado === 'tocando') player.playVideo()
      else player.pauseVideo()
    }
    atualizarControles()
  })

  // ------------------------------------------------------------ controles do host

  const botaoPlay = $('[data-play]')
  const barra = $('[data-progresso]')
  const tempo = $('[data-tempo]')

  botaoPlay.addEventListener('click', () => {
    if (!playerPronto || !souHost()) return
    if (player.getPlayerState() === YT_TOCANDO) player.pauseVideo()
    else player.playVideo()
  })

  let esperaSeek = null
  barra.addEventListener('input', () => {
    arrastando = true
    tempo.textContent = `${formatar(Number(barra.value))} / ${formatar(Number(barra.max))}`
    clearTimeout(esperaSeek)
    esperaSeek = setTimeout(() => {
      arrastando = false
      const segundo = Number(barra.value)
      player.seekTo(segundo, true)
      const tocando = player.getPlayerState() === YT_TOCANDO
      enviarEstado(tocando ? 'tocando' : 'pausado', segundo)
    }, DEBOUNCE_SEEK_MS)
  })

  // só desenha a barra; não decide nada sobre sincronia
  setInterval(atualizarControles, 500)

  function atualizarControles() {
    if (!playerPronto || !souHost()) return
    const habilitar = liberado
    botaoPlay.disabled = !habilitar
    barra.disabled = !habilitar
    const tocando = player.getPlayerState() === YT_TOCANDO
    botaoPlay.textContent = tocando ? 'Pausar' : 'Play'
    const duracao = Math.floor(player.getDuration() || 0)
    const atual = Math.floor(player.getCurrentTime() || 0)
    barra.max = String(duracao)
    if (!arrastando) {
      barra.value = String(atual)
      tempo.textContent = `${formatar(atual)} / ${formatar(duracao)}`
    }
  }

  /** O host mudou (o anterior saiu): troca etiqueta, controles e o aviso. */
  function trocarHost(novoHostId) {
    if (!novoHostId || novoHostId === hostId) return
    const eraHost = souHost()
    hostId = novoHostId
    raiz.dataset.hostId = String(hostId)
    $('[data-etiqueta-papel]').textContent = souHost() ? 'VOCÊ É O HOST' : 'SEGUINDO O HOST'
    $('[data-controles-host]').hidden = !souHost()
    $('[data-aviso-seguindo]').hidden = souHost()
    if (!eraHost && souHost()) atualizarControles()
  }

  // ------------------------------------------------------------ presentes e chat

  function desenharPresentes(participantes) {
    const lista = $('[data-presentes]')
    lista.replaceChildren(
      ...participantes.map((pessoa) => {
        const item = el('li', 'flex items-center gap-3 border-b border-lilas py-2 last:border-b-0')
        if (pessoa.foto) {
          const foto = el('img', 'size-9 shrink-0 border-2 border-tinta object-cover')
          foto.src = pessoa.foto
          foto.alt = ''
          foto.referrerPolicy = 'no-referrer'
          item.append(foto)
        } else {
          const iniciais = el(
            'span',
            'flex size-9 shrink-0 items-center justify-center border-2 border-tinta bg-vinho font-mono text-sm font-bold text-papel',
            pessoa.iniciais
          )
          iniciais.setAttribute('aria-hidden', 'true')
          item.append(iniciais)
        }
        item.append(el('span', 'min-w-0 flex-1 truncate font-semibold', pessoa.nome))
        if (pessoa.id === hostId)
          item.append(el('span', 'font-mono text-xs font-bold text-rosa', 'HOST'))
        return item
      })
    )
    $('[data-presentes-total]').textContent = `(${participantes.length})`
  }

  const listaMensagens = $('[data-mensagens]')
  listaMensagens.querySelectorAll('time[datetime]').forEach((t) => {
    t.textContent = hora(t.getAttribute('datetime'))
  })
  rolarChat()

  /** Mensagem nova (do canal ou da resposta do POST). textContent: HTML vira texto. */
  function adicionarMensagem(mensagem) {
    if (listaMensagens.querySelector(`[data-mensagem-id="${mensagem.id}"]`)) return
    const item = el('li', 'ficha ficha--compacta')
    item.dataset.mensagemId = String(mensagem.id)
    const cabecalho = el('p', 'flex items-baseline justify-between gap-2')
    cabecalho.append(el('span', 'truncate font-bold', mensagem.autor.nome))
    const quando = el('time', 'font-mono text-xs text-apagado', hora(mensagem.criadaEm))
    quando.setAttribute('datetime', mensagem.criadaEm)
    cabecalho.append(quando)
    item.append(cabecalho, el('p', 'break-words whitespace-pre-line', mensagem.texto))
    listaMensagens.append(item)
    $('[data-chat-vazio]').hidden = true
    rolarChat()
  }

  function rolarChat() {
    listaMensagens.scrollTop = listaMensagens.scrollHeight
  }

  const formChat = $('[data-form-chat]')
  const campoChat = formChat.querySelector('textarea')
  const erroChat = $('[data-chat-erro]')

  campoChat.addEventListener('keydown', (evento) => {
    // Enter envia; Shift+Enter quebra linha
    if (evento.key === 'Enter' && !evento.shiftKey) {
      evento.preventDefault()
      formChat.requestSubmit()
    }
  })

  formChat.addEventListener('submit', async (evento) => {
    evento.preventDefault()
    const texto = campoChat.value.trim()
    if (!texto) return
    const botao = formChat.querySelector('button[type="submit"]')
    botao.disabled = true
    erroChat.hidden = true
    try {
      const resposta = await postJson(urlMensagem, { texto })
      const corpo = await resposta.json().catch(() => ({}))
      if (resposta.ok) {
        adicionarMensagem(corpo)
        campoChat.value = ''
      } else {
        mostrarErroChat(
          corpo.errors?.[0]?.message ?? corpo.erro ?? 'Não deu para enviar. Tente de novo.'
        )
      }
    } catch (erro) {
      console.error('Falha ao enviar mensagem', erro)
      mostrarErroChat('Sem conexão: a mensagem não foi enviada.')
    } finally {
      botao.disabled = false
      campoChat.focus()
    }
  })

  function mostrarErroChat(texto) {
    erroChat.textContent = texto
    erroChat.hidden = false
  }

  // ------------------------------------------------------------ tempo real (SSE)

  const avisoConexao = $('[data-conexao]')

  function avisarConexao(texto) {
    $('[data-conexao-texto]').textContent = texto
    avisoConexao.hidden = false
  }

  function tratarEvento(evento) {
    try {
      switch (evento.tipo) {
        case 'estado':
          trocarHost(evento.hostId)
          if (!souHost()) aplicarEstado(evento)
          break
        case 'mensagem':
          adicionarMensagem(evento)
          break
        case 'participantes':
          trocarHost(evento.hostId)
          desenharPresentes(evento.participantes)
          break
        case 'encerrada':
          // quem acabou de clicar em "Sair" já está indo embora: recarregar cancelaria isso
          if (!saindo) window.location.reload()
          break
      }
    } catch (erro) {
      console.error('Evento da sala com problema', evento, erro)
    }
  }

  async function conectar() {
    try {
      transmit?.close()
      transmit = new Transmit({
        baseUrl: window.location.origin,
        // o Shield exige CSRF em todo POST, inclusive na assinatura do canal
        beforeSubscribe: (request) => request.headers.set('X-CSRF-TOKEN', csrf),
        beforeUnsubscribe: (request) => request.headers.set('X-CSRF-TOKEN', csrf),
        onReconnectFailed: () => avisarConexao('A conexão com a sala caiu.'),
        onSubscribeFailed: () =>
          avisarConexao('Não deu para entrar no canal da sala. Você ainda está nela?'),
      })
      transmit.on('reconnecting', () => avisarConexao('Conexão instável, tentando de novo...'))
      transmit.on('connected', () => {
        avisoConexao.hidden = true
        // depois de uma queda, o que perdemos? o servidor diz
        if (liberado) sincronizar()
      })
      const inscricao = transmit.subscription(`sala/${codigo}`)
      inscricao.onMessage(tratarEvento)
      await inscricao.create()
    } catch (erro) {
      console.error('Falha ao conectar na sala', erro)
      avisarConexao('A conexão com a sala caiu.')
    }
  }

  $('[data-form-sair]').addEventListener('submit', () => {
    saindo = true
  })

  $('[data-reconectar]').addEventListener('click', () => {
    avisoConexao.hidden = true
    conectar()
  })

  conectar()

  // ------------------------------------------------------------ utilitários

  function postJson(url, corpo) {
    return fetch(url, {
      method: 'POST',
      headers: {
        'Accept': 'application/json',
        'Content-Type': 'application/json',
        'X-CSRF-TOKEN': csrf,
      },
      body: JSON.stringify(corpo),
    })
  }
}

/** Injeta https://www.youtube.com/iframe_api (liberado no scriptSrc do CSP) uma vez só. */
function carregarApiDoYoutube() {
  if (window.YT?.Player) return Promise.resolve(window.YT)
  return new Promise((resolve, reject) => {
    const anterior = window.onYouTubeIframeAPIReady
    window.onYouTubeIframeAPIReady = () => {
      anterior?.()
      resolve(window.YT)
    }
    const script = document.createElement('script')
    script.src = 'https://www.youtube.com/iframe_api'
    script.async = true
    script.onerror = reject
    document.head.append(script)
  })
}

function el(tag, classes, texto) {
  const elemento = document.createElement(tag)
  if (classes) elemento.className = classes
  if (texto !== undefined) elemento.textContent = texto
  return elemento
}

function lerJson(texto) {
  try {
    return JSON.parse(texto)
  } catch {
    return null
  }
}

function formatar(segundos) {
  const s = Math.max(0, Math.floor(segundos))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const resto = String(s % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${resto}` : `${m}:${resto}`
}

function hora(iso) {
  const data = new Date(iso)
  return Number.isNaN(data.getTime())
    ? ''
    : data.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
}
