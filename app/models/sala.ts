import { SalaSchema } from '#database/schema'
import { belongsTo, hasMany, manyToMany } from '@adonisjs/lucid/orm'
import type { BelongsTo, HasMany, ManyToMany } from '@adonisjs/lucid/types/relations'
import MensagemSala from '#models/mensagem_sala'
import User from '#models/user'
import Video from '#models/video'

export type EstadoSala = 'tocando' | 'pausado'

/**
 * Watch party (T36): pessoas assistindo o mesmo vídeo junto, seguindo o host.
 * Regras em app/services/sala_service.ts.
 */
export default class Sala extends SalaSchema {
  declare estado: EstadoSala

  get encerrada() {
    return this.encerradaEm !== null
  }

  /** Canal do transmit (SSE) por onde a sala recebe estado, chat e lista de presentes. */
  get canal() {
    return `sala/${this.codigo}`
  }

  @belongsTo(() => Video)
  declare video: BelongsTo<typeof Video>

  /** Quem comanda o player agora (muda quando o host sai). */
  @belongsTo(() => User, { foreignKey: 'hostId' })
  declare host: BelongsTo<typeof User>

  /** Todos que já entraram; presente = `saiu_em` nulo no pivot. */
  @manyToMany(() => User, {
    pivotTable: 'sala_participantes',
    pivotColumns: ['entrou_em', 'saiu_em'],
  })
  declare participantes: ManyToMany<typeof User>

  @hasMany(() => MensagemSala)
  declare mensagens: HasMany<typeof MensagemSala>
}
