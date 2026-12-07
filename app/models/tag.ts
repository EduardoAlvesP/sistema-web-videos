import { TagSchema } from '#database/schema'
import { manyToMany } from '@adonisjs/lucid/orm'
import type { ManyToMany } from '@adonisjs/lucid/types/relations'
import Video from '#models/video'
import { slugDaTag } from '#services/tag_service'

/** Tag do vídeo (T27). Regras e normalização em app/services/tag_service.ts. */
export default class Tag extends TagSchema {
  /** Pedaço da URL (/tags/:slug): calculado do nome, não fica no banco. */
  get slug() {
    return slugDaTag(this.nome)
  }

  @manyToMany(() => Video, { pivotTable: 'video_tag' })
  declare videos: ManyToMany<typeof Video>
}
