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
      setTimeout(() => {
        this.dismiss()
      }, 5000)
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
