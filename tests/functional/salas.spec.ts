import User from '#models/user'
import Video from '#models/video'
import SalaService from '#services/sala_service'
import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import db from '@adonisjs/lucid/services/db'
import { DateTime, Settings } from 'luxon'

const service = new SalaService()
const tempoReal = Settings.now

function congelar(iso: string) {
  const instante = DateTime.fromISO(iso, { zone: 'utc' }).toMillis()
  Settings.now = () => instante
}

async function cenario() {
  const criar = (nome: string, i: number) =>
    User.create({ nome, email: `salahttp${i}@teste.com`, password: 'senha12345' })
  const ana = await criar('Ana Host', 0)
  const bia = await criar('Bia Lima', 1)
  const caio = await criar('Caio Reis', 2)
  const video = await Video.create({
    youtubeId: 'httpsalahtt',
    titulo: 'Vídeo da Sala HTTP',
    publicadoPor: ana.id,
  })
  return { ana, bia, caio, video }
}

/**
 * Abre um stream SSE de verdade (o transmit só aceita assinatura de um uid conectado).
 * Devolve a função que fecha a conexão.
 */
async function abrirStream(uid: string) {
  const conexao = new AbortController()
  const resposta = await fetch(
    `http://${process.env.HOST}:${process.env.PORT}/__transmit/events?uid=${uid}`,
    { signal: conexao.signal }
  )
  if (resposta.headers.get('content-type')?.includes('text/event-stream') !== true) {
    throw new Error('o stream SSE não abriu')
  }
  return () => conexao.abort()
}

/** Sala da Ana com a Bia dentro; o Caio fica de fora. */
async function salaComBia() {
  const pessoas = await cenario()
  const sala = await service.criar(pessoas.video.id, pessoas.ana.id)
  await service.entrar(sala, pessoas.bia.id)
  return { ...pessoas, sala }
}

test.group('Watch party (T36): HTTP', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.teardown(() => {
    Settings.now = tempoReal
  })

  test('visitante sem login vai para o login', async ({ client }) => {
    const { video, sala } = await salaComBia()
    const respostas = [
      await client.post(`/videos/${video.id}/sala`).withCsrfToken().redirects(0),
      await client.get(`/sala/${sala.codigo}`).redirects(0),
      await client.post(`/sala/${sala.codigo}/entrar`).withCsrfToken().redirects(0),
      await client.delete(`/sala/${sala.codigo}/sair`).withCsrfToken().redirects(0),
      await client.post(`/sala/${sala.codigo}/estado`).withCsrfToken().redirects(0),
      await client.get(`/sala/${sala.codigo}/estado`).redirects(0),
      await client.post(`/sala/${sala.codigo}/mensagem`).withCsrfToken().redirects(0),
    ]
    for (const resposta of respostas) resposta.assertHeader('location', '/login')
  })

  test('"Assistir junto" cria a sala com quem clicou como host e leva para ela', async ({
    client,
    assert,
  }) => {
    const { ana, video } = await cenario()
    const resposta = await client
      .post(`/videos/${video.id}/sala`)
      .withCsrfToken()
      .loginAs(ana)
      .redirects(0)

    const sala = await db.from('salas').where('video_id', video.id).firstOrFail()
    resposta.assertHeader('location', `/sala/${sala.codigo}`)
    assert.equal(sala.host_id, ana.id)
    assert.isTrue(await service.ehParticipante(sala.id, ana.id))
  })

  test('entrar adiciona participante; entrar duas vezes não duplica', async ({
    client,
    assert,
  }) => {
    const { ana, caio, video } = await cenario()
    const sala = await service.criar(video.id, ana.id)

    for (let i = 0; i < 2; i++) {
      const resposta = await client
        .post(`/sala/${sala.codigo}/entrar`)
        .withCsrfToken()
        .loginAs(caio)
        .redirects(0)
      resposta.assertHeader('location', `/sala/${sala.codigo}`)
    }
    const linhas = await db.from('sala_participantes').where('sala_id', sala.id)
    assert.lengthOf(linhas, 2)
  })

  test('campo de código do vídeo: entra pelo código (minúsculo vale) e avisa código errado', async ({
    client,
    assert,
  }) => {
    const { ana, caio, video } = await cenario()
    const sala = await service.criar(video.id, ana.id)

    const certo = await client
      .post('/sala/entrar')
      .form({ codigo: sala.codigo.toLowerCase() })
      .withCsrfToken()
      .loginAs(caio)
      .redirects(0)
    certo.assertHeader('location', `/sala/${sala.codigo}`)
    assert.isTrue(await service.ehParticipante(sala.id, caio.id))

    const errado = await client
      .post('/sala/entrar')
      .form({ codigo: 'ZZZZZZ' })
      .header('referer', `/videos/${video.id}`)
      .withCsrfToken()
      .loginAs(caio)
      .redirects(0)
    errado.assertHeader('location', `/videos/${video.id}`)
    errado.assertFlashMessage('inputErrorsBag', { codigo: ['Nenhuma sala com esse código'] })
  })

  test('POST de estado de quem não é host -> 403 e o estado não muda', async ({
    client,
    assert,
  }) => {
    const { bia, sala } = await salaComBia()
    const resposta = await client
      .post(`/sala/${sala.codigo}/estado`)
      .json({ estado: 'tocando', segundo: 50 })
      .withCsrfToken()
      .loginAs(bia)
    resposta.assertStatus(403)

    await sala.refresh()
    assert.equal(sala.estado, 'pausado')
    assert.equal(sala.segundo, 0)
  })

  test('host muda o estado; valores inválidos -> 422', async ({ client, assert }) => {
    const { ana, sala } = await salaComBia()
    const ok = await client
      .post(`/sala/${sala.codigo}/estado`)
      .json({ estado: 'tocando', segundo: 42.6 })
      .withCsrfToken()
      .loginAs(ana)
    ok.assertStatus(200)
    ok.assertBodyContains({ estado: 'tocando', segundo: 43, hostId: ana.id })

    const invalido = await client
      .post(`/sala/${sala.codigo}/estado`)
      .json({ estado: 'voando', segundo: -1 })
      .header('accept', 'application/json')
      .withCsrfToken()
      .loginAs(ana)
    invalido.assertStatus(422)
    await sala.refresh()
    assert.equal(sala.segundo, 43)
  })

  test('GET de estado calcula a posição de quem entra no meio (tempo congelado)', async ({
    client,
  }) => {
    const { ana, bia, sala } = await salaComBia()
    congelar('2026-12-07T21:00:00.000Z')
    await service.alterarEstado(sala, ana.id, 'tocando', 300)

    congelar('2026-12-07T21:00:07.250Z')
    const resposta = await client.get(`/sala/${sala.codigo}/estado`).loginAs(bia)
    resposta.assertStatus(200)
    resposta.assertBodyContains({ estado: 'tocando', segundo: 300, posicao: 307.25 })
  })

  test('quem não está na sala não lê estado, histórico nem o canal', async ({ client, assert }) => {
    const { ana, caio, sala } = await salaComBia()
    await service.enviarMensagem(sala, ana.id, 'segredo da sala')

    const estado = await client.get(`/sala/${sala.codigo}/estado`).loginAs(caio)
    estado.assertStatus(403)

    // a tela mostra só o convite para entrar: sem mensagens
    const tela = await client.get(`/sala/${sala.codigo}`).loginAs(caio)
    tela.assertStatus(200)
    tela.assertTextIncludes('Entrar na sala')
    assert.notInclude(tela.text(), 'segredo da sala')

    const mensagem = await client
      .post(`/sala/${sala.codigo}/mensagem`)
      .json({ texto: 'oi' })
      .withCsrfToken()
      .loginAs(caio)
    mensagem.assertStatus(403)

    // assinatura do canal SSE (transmit.authorize): recusada para quem não está na sala
    const fechar = await abrirStream('teste-caio')
    const canal = await client
      .post('/__transmit/subscribe')
      .json({ uid: 'teste-caio', channel: `sala/${sala.codigo}` })
      .withCsrfToken()
      .loginAs(caio)
    fechar()
    canal.assertStatus(400)
  })

  test('participante assina o canal da sala', async ({ client }) => {
    const { bia, sala } = await salaComBia()
    const fechar = await abrirStream('teste-bia')
    const canal = await client
      .post('/__transmit/subscribe')
      .json({ uid: 'teste-bia', channel: `sala/${sala.codigo}` })
      .withCsrfToken()
      .loginAs(bia)
    fechar()
    canal.assertStatus(204)
  })

  test('participante vê histórico; mensagem é escapada na view', async ({ client, assert }) => {
    const { bia, sala } = await salaComBia()
    const enviada = await client
      .post(`/sala/${sala.codigo}/mensagem`)
      .json({ texto: '<script>alert("oi")</script>' })
      .header('accept', 'application/json')
      .withCsrfToken()
      .loginAs(bia)
    enviada.assertStatus(201)
    enviada.assertBodyContains({ tipo: 'mensagem', texto: '<script>alert("oi")</script>' })

    const tela = await client.get(`/sala/${sala.codigo}`).loginAs(bia)
    tela.assertStatus(200)
    tela.assertTextIncludes('SEGUINDO O HOST')
    tela.assertTextIncludes('&lt;script&gt;alert(&quot;oi&quot;)&lt;/script&gt;')
    assert.notInclude(tela.text(), '<script>alert("oi")</script>')
  })

  test('host vê a etiqueta de host na tela', async ({ client }) => {
    const { ana, sala } = await salaComBia()
    const tela = await client.get(`/sala/${sala.codigo}`).loginAs(ana)
    tela.assertStatus(200)
    tela.assertTextIncludes('VOCÊ É O HOST')
  })

  test('mensagem vazia ou acima de 500 caracteres -> erro de validação', async ({
    client,
    assert,
  }) => {
    const { bia, sala } = await salaComBia()
    for (const texto of ['   ', 'a'.repeat(501)]) {
      const resposta = await client
        .post(`/sala/${sala.codigo}/mensagem`)
        .json({ texto })
        .header('accept', 'application/json')
        .withCsrfToken()
        .loginAs(bia)
      resposta.assertStatus(422)
    }
    assert.lengthOf(await db.from('mensagens_sala').where('sala_id', sala.id), 0)

    const limite = await client
      .post(`/sala/${sala.codigo}/mensagem`)
      .json({ texto: 'a'.repeat(500) })
      .header('accept', 'application/json')
      .withCsrfToken()
      .loginAs(bia)
    limite.assertStatus(201)
  })

  test('chat tem limite: a 11ª mensagem no mesmo minuto -> 429', async ({ client, assert }) => {
    const { bia, sala } = await salaComBia()
    const enviar = () =>
      client
        .post(`/sala/${sala.codigo}/mensagem`)
        .json({ texto: 'flood' })
        .header('accept', 'application/json')
        .withCsrfToken()
        .loginAs(bia)
    for (let i = 0; i < 10; i++) {
      const resposta = await enviar()
      resposta.assertStatus(201)
    }
    const estourou = await enviar()
    estourou.assertStatus(429)
    assert.include(estourou.text(), 'Muitas mensagens seguidas')
    assert.lengthOf(await db.from('mensagens_sala').where('sala_id', sala.id), 10)
  })

  test('chat sem JS: o form normal grava e volta para a sala', async ({ client, assert }) => {
    const { bia, sala } = await salaComBia()
    const resposta = await client
      .post(`/sala/${sala.codigo}/mensagem`)
      .form({ texto: 'mandei pelo form' })
      .withCsrfToken()
      .loginAs(bia)
      .redirects(0)
    resposta.assertHeader('location', `/sala/${sala.codigo}`)
    assert.lengthOf(await db.from('mensagens_sala').where('sala_id', sala.id), 1)
  })

  test('host saindo passa o comando para o mais antigo; último a sair encerra', async ({
    client,
    assert,
  }) => {
    const { ana, bia, video } = await cenario()
    congelar('2026-12-07T22:00:00.000Z')
    const sala = await service.criar(video.id, ana.id)
    congelar('2026-12-07T22:01:00.000Z')
    await service.entrar(sala, bia.id)
    Settings.now = tempoReal

    const saiuAna = await client
      .delete(`/sala/${sala.codigo}/sair`)
      .withCsrfToken()
      .loginAs(ana)
      .redirects(0)
    saiuAna.assertHeader('location', `/videos/${video.id}`)
    await sala.refresh()
    assert.equal(sala.hostId, bia.id)
    assert.isNull(sala.encerradaEm)

    const telaBia = await client.get(`/sala/${sala.codigo}`).loginAs(bia)
    telaBia.assertTextIncludes('VOCÊ É O HOST')

    await client.delete(`/sala/${sala.codigo}/sair`).withCsrfToken().loginAs(bia).redirects(0)
    await sala.refresh()
    assert.isNotNull(sala.encerradaEm)
  })

  test('sala encerrada mostra o aviso e o link do vídeo (não 404); código inexistente -> 404', async ({
    client,
    assert,
  }) => {
    const { ana, video } = await cenario()
    const sala = await service.criar(video.id, ana.id)
    await service.sair(sala, ana.id)

    const encerrada = await client.get(`/sala/${sala.codigo}`).loginAs(ana)
    encerrada.assertStatus(200)
    encerrada.assertTextIncludes('Sessão encerrada')
    encerrada.assertTextIncludes(`href="/videos/${video.id}"`)

    // entrar numa encerrada não reabre: volta para a tela do aviso
    const entrar = await client
      .post(`/sala/${sala.codigo}/entrar`)
      .withCsrfToken()
      .loginAs(ana)
      .redirects(0)
    entrar.assertHeader('location', `/sala/${sala.codigo}`)
    await sala.refresh()
    assert.isNotNull(sala.encerradaEm)

    const inexistente = await client.get('/sala/ZZZZZZ').loginAs(ana)
    inexistente.assertStatus(404)
    const formatoInvalido = await client.get('/sala/nao-existe!').loginAs(ana)
    formatoInvalido.assertStatus(404)
  })

  test('detalhe do vídeo tem "Assistir junto" e o campo de código', async ({ client }) => {
    const { ana, video } = await cenario()
    const tela = await client.get(`/videos/${video.id}`).loginAs(ana)
    tela.assertStatus(200)
    tela.assertTextIncludes(`action="/videos/${video.id}/sala"`)
    tela.assertTextIncludes('action="/sala/entrar"')
  })

  test('o CSP libera a IFrame API do YouTube e o SSE (mesma origem)', async ({
    client,
    assert,
  }) => {
    const { ana, sala } = await salaComBia()
    const tela = await client.get(`/sala/${sala.codigo}`).loginAs(ana)
    const csp = tela.header('content-security-policy') ?? ''
    assert.match(csp, /script-src [^;]*https:\/\/www\.youtube\.com/)
    assert.include(csp, "connect-src 'self'")
    // nada de script inline na tela da sala
    assert.notMatch(tela.text(), /<script(?![^>]*\bsrc=)[^>]*>/)
  })
})
