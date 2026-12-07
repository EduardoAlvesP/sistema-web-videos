import Alpine from 'alpinejs'

Alpine.data('alert', function () {
  return {
    isVisible: false,
    dismiss() {
      this.isVisible = false
    },
    init() {
      setTimeout(() => {
        this.isVisible = true
      }, 80)
      // só o aviso de sucesso some sozinho; erro fica até a pessoa fechar
      if (this.$el.hasAttribute('data-autodispensar')) {
        setTimeout(() => {
          this.dismiss()
        }, 8000)
      }
    },
  }
})

/**
 * Perfil modular: tela "Editar módulos" (pages/perfis/modulos.edge).
 * A lista <ol x-ref="lista"> é o próprio formulário: cada linha tem o input hidden do tipo
 * e os campos do módulo. Reordenar/remover/adicionar mexe nos nós e depois renumera os
 * nomes na ordem da lista (modulos[0][tipo], modulos[0][criterio]...). Sem arrastar:
 * teclas ▲ ▼ × e um aviso aria-live. ▲ do primeiro e ▼ do último ficam aria-disabled
 * (sem efeito, mas no lugar). Linha nova vem de <template data-novo="tipo">.
 * O servidor confere tudo de novo ao salvar (PerfilModulosService.normalizar).
 */
Alpine.data('editorModulos', function () {
  return {
    anuncio: '',
    raiz: null,
    init() {
      // $root sai do elemento que disparou o evento; depois de remover a linha ele já
      // não está no DOM. A raiz guardada aqui vale para sempre.
      this.raiz = this.$el
      this.atualizar()
    },
    linhas() {
      return Array.from(this.$refs.lista.querySelectorAll(':scope > [data-modulo]'))
    },
    /** "movid" + "a" -> "movida" (concordância vem do registry: data-genero) */
    flexao(linha, radical) {
      return radical + (linha.dataset.genero || 'o')
    },
    mover(evento, delta) {
      const tecla = evento.currentTarget
      if (tecla.getAttribute('aria-disabled') === 'true') return
      const linha = tecla.closest('[data-modulo]')
      const linhas = this.linhas()
      const de = linhas.indexOf(linha)
      const para = de + delta
      if (para < 0 || para >= linhas.length) return
      if (delta < 0) this.$refs.lista.insertBefore(linha, linhas[para])
      else this.$refs.lista.insertBefore(linhas[para], linha)
      this.atualizar()
      tecla.focus()
      this.anunciar(
        `${linha.dataset.rotulo} ${this.flexao(linha, 'movid')} para a posição ${para + 1}`
      )
    },
    remover(evento) {
      const linha = evento.currentTarget.closest('[data-modulo]')
      const posicao = this.linhas().indexOf(linha)
      linha.remove()
      this.atualizar()
      const restantes = this.linhas()
      const proxima = restantes[Math.min(posicao, restantes.length - 1)]
      if (proxima) proxima.querySelector('[data-acao="remover"]').focus()
      else this.$refs.adicionar.focus()
      this.anunciar(`${linha.dataset.rotulo} ${this.flexao(linha, 'removid')}`)
    },
    adicionar(tipo) {
      const modelo = Array.from(this.raiz.querySelectorAll('template[data-novo]')).find(
        (t) => t.dataset.novo === tipo
      )
      if (!modelo) return
      const linha = modelo.content.firstElementChild.cloneNode(true)
      this.$refs.lista.appendChild(linha)
      this.atualizar()
      const posicao = this.linhas().length
      // o Alpine inicializa a linha nova no próximo tick; o foco vai para o primeiro campo
      this.$nextTick(() => {
        const alvo = linha.querySelector('select, textarea, input:not([type="hidden"])')
        ;(alvo || linha.querySelector('[data-acao="remover"]')).focus()
      })
      this.anunciar(
        `${linha.dataset.rotulo} ${this.flexao(linha, 'adicionad')} na posição ${posicao}`
      )
    },
    /** Renumera nomes, ids e posições; liga/desliga ▲ ▼ e as opções de "Adicionar". */
    atualizar() {
      const linhas = this.linhas()
      const contagem = {}
      linhas.forEach((linha, i) => {
        contagem[linha.dataset.tipo] = (contagem[linha.dataset.tipo] || 0) + 1
        linha.querySelectorAll('[data-campo]').forEach((campo) => {
          campo.name = `modulos[${i}][${campo.dataset.campo}]`
          if (campo.type !== 'hidden') campo.id = `modulo-${i}-${campo.dataset.campo}`
          if (campo.hasAttribute('aria-describedby')) {
            campo.setAttribute('aria-describedby', `modulo-${i}-${campo.dataset.campo}-erro`)
          }
        })
        linha.querySelectorAll('label[data-para]').forEach((rotulo) => {
          rotulo.htmlFor = `modulo-${i}-${rotulo.dataset.para}`
        })
        linha.querySelectorAll('[data-erro]').forEach((erro) => {
          if (erro.id) erro.id = `modulo-${i}-${erro.dataset.erro}-erro`
        })
        linha.querySelector('[data-posicao]').textContent = `${i + 1}.`
        linha
          .querySelector('[data-acao="subir"]')
          .setAttribute('aria-disabled', i === 0 ? 'true' : 'false')
        linha
          .querySelector('[data-acao="descer"]')
          .setAttribute('aria-disabled', i === linhas.length - 1 ? 'true' : 'false')
      })

      const maximo = Number(this.raiz.dataset.maximo) || 8
      this.raiz.querySelectorAll('[data-adicionar]').forEach((opcao) => {
        const usados = contagem[opcao.dataset.adicionar] || 0
        opcao.hidden = usados >= Number(opcao.dataset.maximo) || linhas.length >= maximo
      })
      this.$refs.vazio.hidden = linhas.length > 0
      this.$refs.cheio.hidden = linhas.length < maximo
      const algumDisponivel = Array.from(this.raiz.querySelectorAll('[data-adicionar]')).some(
        (opcao) => !opcao.hidden
      )
      this.$refs.todos.hidden = algumDisponivel || linhas.length >= maximo
    },
    /** Limpa antes de escrever, para o leitor de tela repetir avisos iguais. */
    anunciar(texto) {
      this.anuncio = ''
      setTimeout(() => {
        this.anuncio = texto
      }, 50)
    },
  }
})

Alpine.start()

// T36: a watch party só carrega o seu JS (player, SSE, chat) na tela da sala
const raizSala = document.querySelector('[data-sala]')
if (raizSala) {
  import('./sala.js')
    .then(({ iniciarSala }) => iniciarSala(raizSala))
    .catch((erro) => console.error('Falha ao carregar a sala', erro))
}
