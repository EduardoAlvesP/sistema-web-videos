import { VideoSchema } from '#database/schema'
import { belongsTo, hasMany, manyToMany } from '@adonisjs/lucid/orm'
import type { BelongsTo, HasMany, ManyToMany } from '@adonisjs/lucid/types/relations'
import Canal from '#models/canal'
import Registro from '#models/registro'
import Tag from '#models/tag'
import Lista from '#models/lista'
import User from '#models/user'
import Sala from '#models/sala'

export default class Video extends VideoSchema {
  /** Thumbnail do YouTube montada pelo youtube_id (não depende da coluna thumbnail). */
  get capa() {
    return `https://i.ytimg.com/vi/${this.youtubeId}/hqdefault.jpg`
  }

  @belongsTo(() => Canal)
  declare canal: BelongsTo<typeof Canal>

  /** Quem adicionou o vídeo na plataforma (relacionamento "Publica"). */
  @belongsTo(() => User, { foreignKey: 'publicadoPor' })
  declare publicador: BelongsTo<typeof User>

  @hasMany(() => Registro)
  declare registros: HasMany<typeof Registro>

  @manyToMany(() => Tag, { pivotTable: 'video_tag' })
  declare tags: ManyToMany<typeof Tag>

  /** Listas que contêm este vídeo; `ordem` é a posição dele na lista. */
  @manyToMany(() => Lista, {
    pivotTable: 'lista_video',
    pivotColumns: ['ordem'],
    pivotTimestamps: true,
  })
  declare listas: ManyToMany<typeof Lista>

  /** Watch parties deste vídeo (T36). */
  @hasMany(() => Sala)
  declare salas: HasMany<typeof Sala>
}
