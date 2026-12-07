import { MensagensSalaSchema } from '#database/schema'
import { belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import Sala from '#models/sala'
import User from '#models/user'

/** Mensagem do chat de uma sala (T36). */
export default class MensagemSala extends MensagensSalaSchema {
  static table = 'mensagens_sala'

  @belongsTo(() => Sala)
  declare sala: BelongsTo<typeof Sala>

  @belongsTo(() => User)
  declare user: BelongsTo<typeof User>
}
