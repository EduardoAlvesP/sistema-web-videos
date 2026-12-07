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

Alpine.start()

// T36: a watch party só carrega o seu JS (player, SSE, chat) na tela da sala
const raizSala = document.querySelector('[data-sala]')
if (raizSala) {
  import('./sala.js')
    .then(({ iniciarSala }) => iniciarSala(raizSala))
    .catch((erro) => console.error('Falha ao carregar a sala', erro))
}
