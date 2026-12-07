import Comentario from '#models/comentario'
import Review from '#models/review'
import type User from '#models/user'
import db from '@adonisjs/lucid/services/db'

/**
 * Curtir (T18) e comentar (T28) reviews.
 *
 * CURTIR: qualquer usuário logado, em qualquer review MENOS a própria (CurtirPropriaError,
 * 403 no HTTP). Curtir de novo não duplica nem dá erro (insert com ON CONFLICT DO NOTHING;
 * a PK composta user_id+review_id é a rede de segurança). Descurtir remove; descurtir o
 * que não curtiu também é sucesso.
 *
 * COMENTAR: qualquer usuário logado, em qualquer review, inclusive a própria (para
 * responder quem comentou). Texto validado no app/validators/comentario.ts (1 a 500
 * depois do trim). Não há edição nem resposta encadeada nesta versão.
 *
 * EXCLUIR COMENTÁRIO: o autor do comentário, o autor da review ou um admin; outro ->
 * SemPermissaoError (403).
 *
 * Review ou vídeo removido: o ON DELETE CASCADE do banco limpa curtidas e comentários.
 */

export class CurtirPropriaError extends Error {
  constructor() {
    super('Você não pode curtir a sua própria review.')
  }
}

export class SemPermissaoError extends Error {
  constructor() {
    super('Você não pode excluir este comentário.')
  }
}

export type InteracoesDaReview = {
  curtidas: number
  curtiu: boolean
  comentarios: Comentario[]
}

export default class InteracaoReviewService {
  /** Curte a review. Própria -> CurtirPropriaError. Inexistente -> E_ROW_NOT_FOUND (404). */
  async curtir(user: User, reviewId: number) {
    const review = await this.reviewComAutor(reviewId)
    if (review.registro.userId === user.id) throw new CurtirPropriaError()
    await db
      .table('curtidas_review')
      .insert({ user_id: user.id, review_id: review.id, created_at: new Date() })
      .onConflict(['user_id', 'review_id'])
      .ignore()
    return review
  }

  /** Tira a curtida (se havia). */
  async descurtir(user: User, reviewId: number) {
    const review = await this.reviewComAutor(reviewId)
    await db.from('curtidas_review').where({ user_id: user.id, review_id: review.id }).delete()
    return review
  }

  /** Cria um comentário (texto já validado). */
  async comentar(user: User, reviewId: number, texto: string) {
    const review = await this.reviewComAutor(reviewId)
    await Comentario.create({ userId: user.id, reviewId: review.id, texto })
    return review
  }

  /** Exclui o comentário. Só o autor dele, o autor da review ou admin. Devolve a review. */
  async excluirComentario(user: User, comentarioId: number) {
    const comentario = await Comentario.findOrFail(comentarioId)
    const review = await this.reviewComAutor(comentario.reviewId)
    if (!this.podeExcluir(user, comentario, review.registro.userId)) throw new SemPermissaoError()
    await comentario.delete()
    return review
  }

  podeExcluir(user: User, comentario: Comentario, autorDaReviewId: number) {
    return user.papel === 'admin' || comentario.userId === user.id || autorDaReviewId === user.id
  }

  /**
   * Curtidas, "eu curti" e comentários de várias reviews de uma vez: três consultas no
   * total (contagem agrupada, minhas curtidas, comentários com autor), nunca uma por review.
   * `comComentarios: false` pula a terceira (o feed só mostra as contagens).
   */
  async resumo(
    reviewIds: number[],
    userId: number,
    { comComentarios = true } = {}
  ): Promise<Map<number, InteracoesDaReview & { totalComentarios: number }>> {
    const mapa = new Map<number, InteracoesDaReview & { totalComentarios: number }>()
    for (const id of reviewIds) {
      mapa.set(id, { curtidas: 0, curtiu: false, comentarios: [], totalComentarios: 0 })
    }
    if (!reviewIds.length) return mapa

    const contagens = await db
      .from('curtidas_review')
      .whereIn('review_id', reviewIds)
      .groupBy('review_id')
      .select('review_id')
      .count('* as total')
    for (const linha of contagens) mapa.get(linha.review_id)!.curtidas = Number(linha.total)

    const minhas = await db
      .from('curtidas_review')
      .whereIn('review_id', reviewIds)
      .where('user_id', userId)
      .select('review_id')
    for (const linha of minhas) mapa.get(linha.review_id)!.curtiu = true

    if (comComentarios) {
      const comentarios = await Comentario.query()
        .whereIn('review_id', reviewIds)
        .preload('user', (q) => q.select('id', 'nome', 'email', 'foto'))
        .orderBy('created_at', 'asc')
        .orderBy('id', 'asc')
      for (const c of comentarios) mapa.get(c.reviewId)!.comentarios.push(c)
      for (const item of mapa.values()) item.totalComentarios = item.comentarios.length
    } else {
      const totais = await db
        .from('comentarios')
        .whereIn('review_id', reviewIds)
        .groupBy('review_id')
        .select('review_id')
        .count('* as total')
      for (const linha of totais) {
        mapa.get(linha.review_id)!.totalComentarios = Number(linha.total)
      }
    }
    return mapa
  }

  private reviewComAutor(reviewId: number) {
    return Review.query()
      .where('id', reviewId)
      .preload('registro', (q) => q.select('id', 'user_id', 'video_id'))
      .firstOrFail()
  }
}
