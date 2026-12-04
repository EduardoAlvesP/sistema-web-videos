import Video from '#models/video'
import type { HttpContext } from '@adonisjs/core/http'
import db from '@adonisjs/lucid/services/db'

/**
 * Admin VideosController: listagem de vídeos no painel admin (T07).
 */
export default class VideosController {
  /**
   * Lista paginada, mais recentes primeiro, com canal e quem publicou
   * (e quanto some junto se o vídeo for removido)
   */
  async index({ request, view }: HttpContext) {
    const page = Number(request.input('page', 1)) || 1
    // T34: contagens para a confirmação de remover (uma subconsulta por coluna, sem N+1)
    const videos = await Video.query()
      .select('videos.*')
      .select(
        db.raw(
          '(select count(*) from reviews r join registros g on g.id = r.registro_id where g.video_id = videos.id) as reviews_count'
        )
      )
      .withCount('registros')
      .preload('canal')
      .preload('publicador')
      .orderBy('created_at', 'desc')
      .orderBy('id', 'desc')
      .paginate(page, 20)

    videos.baseUrl('/admin/videos')
    return view.render('pages/admin/videos/index', { videos })
  }
}
