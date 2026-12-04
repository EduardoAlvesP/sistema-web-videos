import db from '@adonisjs/lucid/services/db'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import { DateTime } from 'luxon'

/** A vitrine do perfil tem no máximo 5 fitas (o banco também garante: check 1..5). */
export const LIMITE_FAVORITOS = 5

export type ResultadoAlternar = 'adicionado' | 'removido' | 'cheio'

/**
 * Regras da vitrine de favoritos (T14). As posições ficam sempre 1..N, sem buraco.
 * Tudo roda em transação com o usuário travado (FOR UPDATE), para dois cliques
 * simultâneos não disputarem a mesma posição (unique user_id + posicao).
 */
export default class FavoritoService {
  /**
   * Favorita ou desfavorita um vídeo. Já era favorito -> remove e reordena as
   * restantes. Não era -> entra na primeira posição livre; com 5, recusa ('cheio').
   */
  async alternar(userId: number, videoId: number): Promise<ResultadoAlternar> {
    return db.transaction(async (trx) => {
      const atuais = await this.travarVitrine(trx, userId)

      if (atuais.some((f) => f.video_id === videoId)) {
        await trx.from('favoritos').where({ user_id: userId, video_id: videoId }).delete()
        await this.compactar(
          trx,
          userId,
          atuais.filter((f) => f.video_id !== videoId)
        )
        return 'removido'
      }

      if (atuais.length >= LIMITE_FAVORITOS) return 'cheio'

      const ocupadas = new Set(atuais.map((f) => f.posicao))
      let posicao = 1
      while (ocupadas.has(posicao)) posicao++
      await trx.table('favoritos').insert(this.linha(userId, videoId, posicao))
      return 'adicionado'
    })
  }

  /**
   * Substitui a vitrine inteira pela lista recebida, na ordem (posição 1..N).
   * Vazios (null/undefined) e repetidos são ignorados; passa de 5 -> corta.
   */
  async substituir(userId: number, videoIds: Array<number | null | undefined>) {
    const ids = [...new Set(videoIds.filter((id): id is number => typeof id === 'number'))].slice(
      0,
      LIMITE_FAVORITOS
    )

    await db.transaction(async (trx) => {
      await this.travarVitrine(trx, userId)
      await trx.from('favoritos').where('user_id', userId).delete()
      if (ids.length) {
        await trx
          .table('favoritos')
          .multiInsert(ids.map((videoId, i) => this.linha(userId, videoId, i + 1)))
      }
    })
    return ids
  }

  /** Trava a linha do usuário e devolve a vitrine atual, por posição. */
  private async travarVitrine(trx: TransactionClientContract, userId: number) {
    await trx.from('users').where('id', userId).forUpdate().select('id')
    return (await trx
      .from('favoritos')
      .where('user_id', userId)
      .orderBy('posicao', 'asc')
      .select('video_id', 'posicao')) as Array<{ video_id: number; posicao: number }>
  }

  /**
   * Renumera 1..N. Em ordem crescente, a posição de destino sempre já está livre,
   * então o unique (user_id, posicao) nunca é violado no meio do caminho.
   */
  private async compactar(
    trx: TransactionClientContract,
    userId: number,
    restantes: Array<{ video_id: number; posicao: number }>
  ) {
    for (const [i, favorito] of restantes.entries()) {
      if (favorito.posicao === i + 1) continue
      await trx
        .from('favoritos')
        .where({ user_id: userId, video_id: favorito.video_id })
        .update({ posicao: i + 1, updated_at: DateTime.now().toSQL() })
    }
  }

  private linha(userId: number, videoId: number, posicao: number) {
    return {
      user_id: userId,
      video_id: videoId,
      posicao,
      created_at: DateTime.now().toSQL(),
      updated_at: null,
    }
  }
}
