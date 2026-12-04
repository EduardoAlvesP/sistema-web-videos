import Video from '#models/video'
import FavoritoService from '#services/favorito_service'
import { favoritosValidator } from '#validators/perfil'
import { inject } from '@adonisjs/core'
import type { HttpContext } from '@adonisjs/core/http'

/**
 * FavoritosController: vitrine de até 5 fitas no perfil (T14).
 * As regras (limite, reordenação, troca da vitrine) ficam no FavoritoService.
 */
@inject()
export default class FavoritosController {
  constructor(protected favoritos: FavoritoService) {}

  /**
   * Página do vídeo: favorita ou desfavorita. Inexistente -> 404.
   * Vitrine cheia -> não adiciona e avisa.
   */
  async toggle({ params, response, auth, session }: HttpContext) {
    const video = await Video.findOrFail(params.id)
    const resultado = await this.favoritos.alternar(auth.getUserOrFail().id, video.id)

    if (resultado === 'cheio') {
      session.flash('error', 'Sua vitrine já tem 5 fitas. Troque uma no seu perfil.')
    } else {
      session.flash(
        'success',
        resultado === 'adicionado' ? 'Adicionado aos favoritos.' : 'Removido dos favoritos.'
      )
    }
    return response.redirect().withQs(false).toRoute('videos.show', { id: video.id })
  }

  /**
   * Tela de editar perfil: substitui a vitrine inteira, na ordem dos selects.
   */
  async sync({ request, response, auth, session }: HttpContext) {
    const user = auth.getUserOrFail()
    const { videos } = await request.validateUsing(favoritosValidator)
    await this.favoritos.substituir(user.id, videos ?? [])

    session.flash('success', 'Vitrine atualizada.')
    return response.redirect().withQs(false).toRoute('perfis.show', { id: user.id })
  }
}
