import FeedService from '#services/feed_service'
import type { HttpContext } from '@adonisjs/core/http'

/**
 * FeedController: feed de atividade de quem eu sigo (T19).
 * A montagem (UNION, paginação e hidratação) fica no FeedService.
 */
export default class FeedController {
  private service = new FeedService()

  /** Aba "Seguindo", 20 itens por página. Sem seguir ninguém: estado vazio com sugestões. */
  async index({ request, view, auth }: HttpContext) {
    const page = Math.max(1, Number(request.input('page', 1)) || 1)
    const feed = await this.service.montar(auth.getUserOrFail().id, page)
    return view.render('pages/feed/index', { feed })
  }
}
