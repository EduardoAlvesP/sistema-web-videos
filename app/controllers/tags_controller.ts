import Video from '#models/video'
import TagService from '#services/tag_service'
import type { HttpContext } from '@adonisjs/core/http'

export const TAGS_POR_PAGINA = 20

/**
 * TagsController: página de uma tag e nuvem com todas (T27).
 */
export default class TagsController {
  private service = new TagService()

  /** Todas as tags em uso, das mais usadas para as menos, com a contagem. */
  async index({ view }: HttpContext) {
    const tags = await this.service.maisUsadas()
    return view.render('pages/tags/index', { tags })
  }

  /** Vídeos da tag (pelo slug, com ou sem acento), 20 por página. Tag inexistente -> 404. */
  async show({ params, request, view }: HttpContext) {
    const tag = await this.service.porSlug(String(params.slug)).firstOrFail()

    const page = Number(request.input('page', 1)) || 1
    const videos = await Video.query()
      .whereHas('tags', (q) => q.where('tags.id', tag.id))
      .preload('canal')
      .orderBy('created_at', 'desc')
      .orderBy('id', 'desc')
      .paginate(page, TAGS_POR_PAGINA)
    videos.baseUrl(`/tags/${tag.slug}`)

    return view.render('pages/tags/show', { tag, videos })
  }
}
