import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * T23 (performance): índices medidos com EXPLAIN (ANALYZE) em ~300 mil registros.
 * Só entraram os que o planner de fato usou. Fora de propósito: (publicado_por, created_at)
 * em videos, (video_id, created_at) e (video_id, nota) em registros: o plano não mudou.
 * Índice não altera database/schema.ts.
 */
export default class extends BaseSchema {
  async up() {
    // Feed (FeedService, parte "assistiu") e registros por usuário: o índice cobre
    // user_id + created_at + id, então o UNION lê só o índice (sem tocar na tabela).
    this.schema.raw(
      'create index idx_registros_user_created on registros (user_id, created_at desc, id desc)'
    )
    // Busca/listagem de vídeos na ordem padrão e "antigos" (created_at, id) do VideosController.
    this.schema.raw('create index idx_videos_created on videos (created_at desc, id desc)')
  }

  async down() {
    this.schema.raw('drop index if exists idx_videos_created')
    this.schema.raw('drop index if exists idx_registros_user_created')
  }
}
