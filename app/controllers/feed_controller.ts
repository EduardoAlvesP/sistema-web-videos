import FeedService from '#services/feed_service'
import InteracaoReviewService from '#services/interacao_review_service'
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
    const userId = auth.getUserOrFail().id
    const feed = await this.service.montar(userId, page)

    // T18/T28: "N curtidas · M comentários" das reviews da página, em 2 consultas agregadas
    const reviewIds = feed.vazio
      ? []
      : feed.itens.flatMap((i) =>
          i.tipo === 'registro' && i.registro.review ? [i.registro.review.id] : []
        )
    const interacoes = await new InteracaoReviewService().resumo(reviewIds, userId, {
      comComentarios: false,
    })
    return view.render('pages/feed/index', { feed, interacoes })
  }
}
