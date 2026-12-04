import Video from '#models/video'
import type { HttpContext } from '@adonisjs/core/http'
import { DateTime } from 'luxon'

/**
 * WatchlistController: "Assistir depois" (T12). A lista é sempre a do usuário logado.
 */
export default class WatchlistController {
  /**
   * Página "Minha lista": vídeos da watchlist, mais recentes primeiro, com o canal.
   */
  async index({ view, auth }: HttpContext) {
    const videos = await auth
      .getUserOrFail()
      .related('watchlist')
      .query()
      .pivotColumns(['created_at'])
      .preload('canal')
      .orderBy('watchlist.created_at', 'desc')
      .orderBy('videos.id', 'desc')

    // created_at da pivot vem cru em $extras; vira DateTime para a view formatar
    const itens = videos.map((video) => ({
      video,
      adicionadoEm: DateTime.fromJSDate(video.$extras.pivot_created_at),
    }))
    return view.render('pages/watchlist/index', { itens })
  }

  /**
   * Adiciona o vídeo à lista. Vídeo inexistente -> 404.
   * Já estava na lista: sync sem detach não duplica (a PK composta quebraria) e conta como sucesso.
   */
  async store({ params, response, auth, session }: HttpContext) {
    const video = await Video.findOrFail(params.id)
    await auth.getUserOrFail().related('watchlist').sync([video.id], false)

    session.flash('success', 'Adicionado à sua lista.')
    return response.redirect().toRoute('videos.show', { id: video.id })
  }

  /**
   * Remove o vídeo da lista. Campo hidden "voltar" = "lista" -> volta para a lista;
   * qualquer outro valor -> volta para o vídeo.
   */
  async destroy({ params, request, response, auth, session }: HttpContext) {
    const video = await Video.findOrFail(params.id)
    await auth.getUserOrFail().related('watchlist').detach([video.id])

    session.flash('success', 'Removido da sua lista.')
    // DELETE chega com ?_method=DELETE; sem withQs(false) o forwardQueryString levaria isso adiante
    if (request.input('voltar') === 'lista') {
      return response.redirect().withQs(false).toRoute('watchlist.index')
    }
    return response.redirect().withQs(false).toRoute('videos.show', { id: video.id })
  }
}
