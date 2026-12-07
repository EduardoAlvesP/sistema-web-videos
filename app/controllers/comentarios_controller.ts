import AcessoNegadoException from '#exceptions/acesso_negado_exception'
import InteracaoReviewService, { SemPermissaoError } from '#services/interacao_review_service'
import { comentarioValidator } from '#validators/comentario'
import { voltarParaReview } from '#controllers/curtidas_controller'
import Review from '#models/review'
import { errors } from '@vinejs/vine'
import type { HttpContext } from '@adonisjs/core/http'

/** ComentariosController: comentar e excluir comentário em review (T28). */
export default class ComentariosController {
  private service = new InteracaoReviewService()

  /**
   * Erro de validação: volta para a MESMA ficha (#review-<id>) com o texto digitado e a
   * mensagem; `comentario_review` diz à view qual formulário reabrir.
   */
  async store({ params, request, response, auth, session }: HttpContext) {
    let texto: string
    try {
      ;({ texto } = await request.validateUsing(comentarioValidator))
    } catch (error) {
      if (!(error instanceof errors.E_VALIDATION_ERROR)) throw error
      const review = await Review.query()
        .where('id', params.id)
        .preload('registro', (q) => q.select('id', 'video_id'))
        .firstOrFail()
      session.flashAll()
      session.flash('comentario_review', review.id)
      session.flash('inputErrorsBag', { texto: error.messages.map((m: any) => m.message) })
      return voltarParaReview(response, review.registro.videoId, review.id)
    }
    const review = await this.service.comentar(auth.getUserOrFail(), Number(params.id), texto)
    session.flash('success', 'Comentário publicado.')
    return voltarParaReview(response, review.registro.videoId, review.id)
  }

  async destroy({ params, response, auth, session }: HttpContext) {
    try {
      const review = await this.service.excluirComentario(auth.getUserOrFail(), Number(params.id))
      session.flash('success', 'Comentário excluído.')
      return voltarParaReview(response, review.registro.videoId, review.id)
    } catch (error) {
      if (error instanceof SemPermissaoError) throw new AcessoNegadoException(error.message)
      throw error
    }
  }
}
