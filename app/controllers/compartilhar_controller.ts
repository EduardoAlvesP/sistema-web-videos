import Video from '#models/video'
import type { HttpContext } from '@adonisjs/core/http'
import db from '@adonisjs/lucid/services/db'

/**
 * Link de compartilhamento (/v/:id). Rota pública: existe para o robô do WhatsApp (e afins),
 * que não tem sessão e só enxerga as meta tags. Expõe SÓ dados públicos do vídeo:
 * título, canal, thumbnail, nota média e contagem de registros. Nada de reviews,
 * e-mail ou nomes de usuários.
 */
export default class CompartilharController {
  async video({ params, response, view, auth }: HttpContext) {
    // quem já está logado vai direto para o app
    if (auth.user) return response.redirect().toRoute('videos.show', { id: params.id })

    const video = await Video.query().where('id', params.id).preload('canal').firstOrFail()

    const { rows } = await db.rawQuery(
      'select count(*) as total, avg(nota) as media from registros where video_id = ?',
      [video.id]
    )
    const total = Number(rows[0].total)
    const media = rows[0].media === null ? null : Number(rows[0].media)

    return view.render('pages/compartilhar/video', {
      video,
      total,
      media: media === null ? null : media.toFixed(1).replace('.', ','),
      og: {
        titulo: video.titulo,
        descricao: descricao(total, media),
        imagem: video.capa,
        url: `/v/${video.id}`,
        tipo: 'video.other',
      },
    })
  }
}

/** "Nota média 4,2 · 31 registros no videoboxd" | "Ainda sem registros no videoboxd" */
function descricao(total: number, media: number | null) {
  if (total === 0) return 'Ainda sem registros no videoboxd'
  const registros = `${total} ${total === 1 ? 'registro' : 'registros'} no videoboxd`
  return media === null
    ? registros
    : `Nota média ${media.toFixed(1).replace('.', ',')} · ${registros}`
}
