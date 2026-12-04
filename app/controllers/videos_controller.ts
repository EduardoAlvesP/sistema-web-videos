import Registro from '#models/registro'
import Review from '#models/review'
import Video from '#models/video'
import YoutubeClient, { VideoNaoEncontradoError } from '#services/youtube_client'
import { contarAtividade, enviarVideo, podeRemover } from '#services/video_service'
import { enviarVideoValidator } from '#validators/video'
import type { HttpContext } from '@adonisjs/core/http'
import db from '@adonisjs/lucid/services/db'
import { DateTime } from 'luxon'

/**
 * VideosController: enviar vídeo (T09).
 */
export default class VideosController {
  /**
   * Busca local por título (T10): ILIKE com curingas escapados, 20 por página
   */
  async index({ request, view }: HttpContext) {
    const q = String(request.input('q', '')).trim()
    const page = Number(request.input('page', 1)) || 1

    const query = Video.query().preload('canal')
    if (q) {
      const termo = q.replace(/[\\%_]/g, (c) => `\\${c}`)
      query.whereRaw(`titulo ILIKE ? ESCAPE '\\'`, [`%${termo}%`])
    }
    const videos = await query
      .orderBy('created_at', 'desc')
      .orderBy('id', 'desc')
      .paginate(page, 20)

    videos.baseUrl('/videos').queryString(q ? { q } : {})
    return view.render('pages/videos/index', { videos, q })
  }

  /**
   * Tela com o campo de URL ou ID
   */
  async create({ view }: HttpContext) {
    return view.render('pages/videos/create')
  }

  /**
   * Busca os dados no YouTube e salva; se já existir, só redireciona para ele
   */
  async store({ request, response, auth, session }: HttpContext) {
    const { url } = await request.validateUsing(enviarVideoValidator)
    const youtube = new YoutubeClient()

    const youtubeId = youtube.extrairId(url)
    if (!youtubeId) {
      session.flashAll()
      session.flash('inputErrorsBag', { url: ['URL ou ID do YouTube inválido'] })
      return response.redirect().back()
    }

    try {
      const { video, jaExistia } = await enviarVideo(youtube, youtubeId, auth.getUserOrFail())
      session.flash(
        'success',
        jaExistia ? 'Esse vídeo já estava no ytboxd' : 'Vídeo enviado com sucesso'
      )
      return response.redirect().toRoute('videos.show', { id: video.id })
    } catch (error) {
      if (!(error instanceof VideoNaoEncontradoError)) throw error
      session.flashAll()
      session.flash('inputErrorsBag', {
        url: ['Vídeo não encontrado, privado ou sem permissão de embed'],
      })
      return response.redirect().back()
    }
  }

  /**
   * Detalhe do vídeo (T08): player embed + metadados. Inexistente -> 404.
   */
  async show({ params, view, auth }: HttpContext) {
    const video = await Video.query()
      .where('id', params.id)
      .preload('canal')
      .preload('publicador')
      .preload('tags', (q) => q.orderBy('nome'))
      .firstOrFail()

    const userId = auth.getUserOrFail().id

    // T11: registros do usuário logado (mais recente primeiro) e nota média do vídeo
    const meusRegistros = await Registro.query()
      .where('video_id', video.id)
      .where('user_id', userId)
      .orderBy('data_assistido', 'desc')
      .orderBy('id', 'desc')
      .preload('review')

    // T13: reviews de todos os usuários do vídeo, mais recentes primeiro
    // (filtro amigos/todos fica para a T17)
    const reviews = await Review.query()
      .whereHas('registro', (q) => q.where('video_id', video.id))
      .preload('registro', (q) => q.preload('user'))
      .orderBy('created_at', 'desc')
      .orderBy('id', 'desc')

    const media = await Registro.query()
      .where('video_id', video.id)
      .whereNotNull('nota')
      .avg('nota as media')
      .count('* as total')
      .firstOrFail()
    const totalNotas = Number(media.$extras.total)
    const notaMedia = totalNotas ? Number(media.$extras.media).toFixed(1).replace('.', ',') : null

    // T12: o vídeo está na watchlist do usuário? (uma consulta só, pela PK)
    const naLista = !!(await db
      .from('watchlist')
      .where('user_id', userId)
      .where('video_id', video.id)
      .first())

    // T14: o vídeo está na vitrine do usuário? (consulta pelo unique user+vídeo)
    const ehFavorito = !!(await db
      .from('favoritos')
      .where('user_id', userId)
      .where('video_id', video.id)
      .first())

    // T34: pode remover? (motivo explica na tela quando o autor já não pode)
    const user = auth.getUserOrFail()
    const bloqueio = await podeRemover(video, user)
    const remocao = {
      pode: bloqueio === null,
      ehAutor: video.publicadoPor === user.id,
      motivo: bloqueio,
      ...(bloqueio === null ? await contarAtividade(video.id) : { registros: 0, reviews: 0 }),
    }

    return view.render('pages/videos/show', {
      video,
      remocao,
      naLista,
      ehFavorito,
      meusRegistros,
      reviews,
      notaMedia,
      totalNotas,
      hoje: DateTime.now().toISODate(),
    })
  }

  /**
   * Remove o vídeo do acervo (T34). Inexistente -> 404; sem permissão -> 403
   * (regra em podeRemover). Os dependentes saem por ON DELETE CASCADE.
   * A linha do vídeo fica travada (FOR UPDATE) entre a checagem e o delete:
   * um registro novo de outra pessoa nesse meio tempo espera e não fura a regra.
   */
  async destroy({ params, request, response, auth, session }: HttpContext) {
    const user = auth.getUserOrFail()

    const bloqueio = await db.transaction(async (trx) => {
      const video = await Video.query({ client: trx })
        .where('id', params.id)
        .forUpdate()
        .firstOrFail()
      const motivo = await podeRemover(video, user, trx)
      if (!motivo) await video.delete()
      return motivo
    })
    if (bloqueio) return response.forbidden(bloqueio.mensagem)

    session.flash('success', 'Vídeo removido do acervo.')
    // DELETE chega com ?_method=DELETE; withQs(false) não deixa isso seguir no redirect
    if (request.input('voltar') === 'admin' && user.papel === 'admin') {
      return response.redirect().withQs(false).toRoute('admin.videos.index')
    }
    return response.redirect().withQs(false).toRoute('videos.index')
  }
}
