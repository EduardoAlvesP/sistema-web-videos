import AcessoNegadoException from '#exceptions/acesso_negado_exception'
import InteracaoReviewService, { CurtirPropriaError } from '#services/interacao_review_service'
import type { HttpContext } from '@adonisjs/core/http'

/** CurtidasController: curtir e descurtir review (T18). Regras no InteracaoReviewService. */
export default class CurtidasController {
  private service = new InteracaoReviewService()

  async store({ params, response, auth }: HttpContext) {
    try {
      const review = await this.service.curtir(auth.getUserOrFail(), Number(params.id))
      return voltarParaReview(response, review.registro.videoId, review.id)
    } catch (error) {
      if (error instanceof CurtirPropriaError) throw new AcessoNegadoException(error.message)
      throw error
    }
  }

  async destroy({ params, response, auth }: HttpContext) {
    const review = await this.service.descurtir(auth.getUserOrFail(), Number(params.id))
    return voltarParaReview(response, review.registro.videoId, review.id)
  }
}

/**
 * PRG: volta ao detalhe do vídeo na ficha da review (#review-<id>). withQs(false): o
 * DELETE chega com ?_method=DELETE e isso não deve seguir no redirect.
 */
export function voltarParaReview(
  response: HttpContext['response'],
  videoId: number,
  reviewId: number
) {
  return response.redirect().withQs(false).toPath(`/videos/${videoId}#review-${reviewId}`)
}
