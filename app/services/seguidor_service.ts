import db from '@adonisjs/lucid/services/db'

/** Seguir a si mesmo não é permitido (o banco também barra: check seguidor_id <> seguido_id). */
export class SeguirASiMesmoError extends Error {
  constructor() {
    super('Você não pode seguir a si mesmo.')
  }
}

export type Relacao = { sigo: boolean; meSegue: boolean; amigos: boolean }

/**
 * Regras de seguir (T15). Amizade = follow mútuo: é regra de negócio, não tabela.
 * Quem chama garante que os dois usuários existem (o controller responde 404 antes).
 */
export default class SeguidorService {
  /**
   * Seguir é idempotente: já seguia -> não duplica nem dá erro.
   * ON CONFLICT DO NOTHING (e não "checar e inserir") para dois cliques
   * simultâneos não baterem na PK composta.
   */
  async seguir(seguidorId: number, seguidoId: number) {
    if (seguidorId === seguidoId) throw new SeguirASiMesmoError()
    await db
      .table('seguidores')
      .insert({ seguidor_id: seguidorId, seguido_id: seguidoId })
      .onConflict(['seguidor_id', 'seguido_id'])
      .ignore()
  }

  /** Deixar de seguir também é idempotente: se não seguia, nada muda. */
  async deixarDeSeguir(seguidorId: number, seguidoId: number) {
    await db.from('seguidores').where({ seguidor_id: seguidorId, seguido_id: seguidoId }).delete()
  }

  /** Como eu e a outra pessoa nos relacionamos, numa consulta só. */
  async relacao(euId: number, outroId: number): Promise<Relacao> {
    const linhas = await db
      .from('seguidores')
      .select('seguidor_id')
      .where((q) => q.where({ seguidor_id: euId, seguido_id: outroId }))
      .orWhere((q) => q.where({ seguidor_id: outroId, seguido_id: euId }))
    const sigo = linhas.some((l) => l.seguidor_id === euId)
    const meSegue = linhas.some((l) => l.seguidor_id === outroId)
    return { sigo, meSegue, amigos: sigo && meSegue }
  }

  /** Dentre `ids`, quais eu sigo (para as teclas das listas). */
  async quaisSigo(euId: number, ids: number[]): Promise<Set<number>> {
    if (!ids.length) return new Set()
    const linhas = await db
      .from('seguidores')
      .select('seguido_id')
      .where('seguidor_id', euId)
      .whereIn('seguido_id', ids)
    return new Set(linhas.map((l) => l.seguido_id))
  }
}
