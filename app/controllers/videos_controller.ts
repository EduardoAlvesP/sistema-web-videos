import AcessoNegadoException from '#exceptions/acesso_negado_exception'
import Registro from '#models/registro'
import Review from '#models/review'
import Video from '#models/video'
import InteracaoReviewService from '#services/interacao_review_service'
import TagService, { podeEditarTags, TagsInvalidasError } from '#services/tag_service'
import { tagsValidator } from '#validators/tag'
import YoutubeClient, { VideoNaoEncontradoError } from '#services/youtube_client'
import { contarAtividade, enviarVideo, podeRemover } from '#services/video_service'
import { enviarVideoValidator } from '#validators/video'
import type { HttpContext } from '@adonisjs/core/http'
import db from '@adonisjs/lucid/services/db'
import type { ModelQueryBuilderContract } from '@adonisjs/lucid/types/model'
import { DateTime } from 'luxon'

/**
 * VideosController: enviar vídeo (T09).
 */
export default class VideosController {
  /**
   * Busca (T10) com filtro por tag e ordenação (T27), 20 por página.
   *  - ?q=     parte do título (ILIKE, curingas escapados);
   *  - ?tag=   slug de uma tag (filtro escolhido numa lista, não texto livre);
   *  - ?ordem= recentes (padrão) | antigos | melhores | piores | titulo. Inválido -> padrão.
   * Os três combinam e seguem juntos na paginação.
   */
  async index({ request, view }: HttpContext) {
    const q = String(request.input('q', '')).trim()
    const tagSlug = String(request.input('tag', '')).trim()
    const pedida = String(request.input('ordem', ''))
    const ordem: Ordem = pedida in ORDENS ? (pedida as Ordem) : ORDEM_PADRAO
    const page = Number(request.input('page', 1)) || 1

    const tagService = new TagService()
    const tagAtiva = tagSlug ? await tagService.buscarPorSlug(tagSlug) : null

    const query = Video.query().select('videos.*').preload('canal')
    if (q) {
      const termo = q.replace(/[\\%_]/g, (c) => `\\${c}`)
      query.whereRaw(`videos.titulo ILIKE ? ESCAPE '\\'`, [`%${termo}%`])
    }
    if (tagSlug) {
      // slug que não existe: nenhum vídeo (é filtro; não cai para "sem filtro")
      if (tagAtiva) query.whereHas('tags', (t) => t.where('tags.id', tagAtiva.id))
      else query.whereRaw('false')
    }
    ordenar(query, ordem)
    const videos = await query.paginate(page, 20)

    const filtros = { q, tag: tagAtiva ? tagAtiva.slug : tagSlug, ordem }
    videos.baseUrl('/videos').queryString(paraQueryString(filtros))

    // faixa de etiquetas: as 12 mais usadas (+ a ativa, se ela não estiver entre elas)
    const populares = await tagService.maisUsadas(12)
    if (tagAtiva && !populares.some((t) => t.id === tagAtiva.id)) populares.push(tagAtiva)
    const etiquetas = populares.map((t) => ({
      nome: t.nome,
      total: Number(t.$extras.videos_count ?? 0),
      ativa: t.id === tagAtiva?.id,
      // clicar na ativa tira o filtro; nas outras troca. Texto e ordem ficam.
      url: urlBusca({ ...filtros, tag: t.id === tagAtiva?.id ? '' : t.slug }),
    }))

    const temFiltro = Boolean(q || tagSlug || ordem !== ORDEM_PADRAO)
    return view.render('pages/videos/index', {
      videos,
      q,
      ordem,
      ordens: Object.entries(ORDENS).map(([valor, o]) => ({ valor, rotulo: o.rotulo })),
      tagSlug: filtros.tag,
      etiquetas,
      resumo: temFiltro ? resumoDaBusca(videos.total, q, tagAtiva?.nome ?? tagSlug, ordem) : null,
    })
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
        jaExistia ? 'Esse vídeo já estava no videoboxd' : 'Vídeo enviado com sucesso'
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
  async show({ params, request, view, auth }: HttpContext) {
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

    // T17: ?reviews=amigos filtra; ausente ou inválido -> todas
    const filtro: FiltroReviews = request.input('reviews') === 'amigos' ? 'amigos' : 'todas'

    /**
     * "Amigos" neste filtro = quem o usuário logado SEGUE (follow de mão única).
     * Diferente da etiqueta "Amigos" do perfil (T15), que exige follow mútuo.
     * A própria review nunca entra aqui: ninguém segue a si mesmo (check no banco).
     * Subconsulta (não lista em memória): o banco resolve tudo numa consulta só.
     */
    const seguidos = db.from('seguidores').select('seguido_id').where('seguidor_id', userId)

    // T13/T17: reviews do vídeo, mais recentes primeiro; autor via preload (sem N+1)
    const reviews = await Review.query()
      .whereHas('registro', (q) => {
        q.where('video_id', video.id)
        if (filtro === 'amigos') q.whereIn('user_id', seguidos)
      })
      .preload('registro', (q) => q.preload('user'))
      .orderBy('created_at', 'desc')
      .orderBy('id', 'desc')

    // T18/T28: curtidas, "eu curti" e comentários de todas as fichas em 3 consultas
    const interacoes = await new InteracaoReviewService().resumo(
      reviews.map((r) => r.id),
      userId
    )

    const media = await Registro.query()
      .where('video_id', video.id)
      .whereNotNull('nota')
      .avg('nota as media')
      .count('* as total')
      .firstOrFail()
    const totalNotas = Number(media.$extras.total)
    const notaMedia = totalNotas ? Number(media.$extras.media).toFixed(1).replace('.', ',') : null

    // T17: contagem das duas abas, média do círculo e se segue alguém, numa ida ao banco
    const {
      rows: [c],
    } = await db.rawQuery(
      `with seguidos as (select seguido_id from seguidores where seguidor_id = :user)
      select
        (select count(*) from reviews r join registros g on g.id = r.registro_id
          where g.video_id = :video) as reviews_todas,
        (select count(*) from reviews r join registros g on g.id = r.registro_id
          where g.video_id = :video and g.user_id in (select seguido_id from seguidos)) as reviews_amigos,
        (select avg(nota) from registros where video_id = :video and nota is not null
          and user_id in (select seguido_id from seguidos)) as media_circulo,
        (select count(nota) from registros where video_id = :video
          and user_id in (select seguido_id from seguidos)) as notas_circulo,
        exists (select 1 from seguidos) as segue_alguem`,
      { user: userId, video: video.id }
    )
    const circulo = {
      total: Number(c.notas_circulo),
      media: c.media_circulo === null ? null : Number(c.media_circulo),
    }
    const qs = request.qs()
    const abas = {
      filtro,
      segueAlguem: Boolean(c.segue_alguem),
      todas: { total: Number(c.reviews_todas), url: urlDaAba(video.id, qs, 'todas') },
      itens: [
        {
          chave: 'todas',
          rotulo: 'Todas',
          total: Number(c.reviews_todas),
          url: urlDaAba(video.id, qs, 'todas'),
        },
        {
          chave: 'amigos',
          rotulo: 'De quem eu sigo',
          total: Number(c.reviews_amigos),
          url: urlDaAba(video.id, qs, 'amigos'),
        },
      ],
    }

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
      interacoes,
      // T27: tags como etiquetas; "Editar tags" só para quem publicou e admin
      tags: {
        podeEditar: podeEditarTags(video, user),
        texto: video.tags.map((t) => t.nome).join(', '),
      },
      remocao,
      naLista,
      ehFavorito,
      meusRegistros,
      reviews,
      abas,
      notaMedia,
      totalNotas,
      circulo,
      hoje: DateTime.now().toISODate(),
    })
  }

  /**
   * Substitui as tags do vídeo (T27). Só quem publicou e o admin (podeEditarTags);
   * outro usuário -> 403, conferido antes de validar. Campo vazio tira todas.
   */
  async tags({ params, request, response, auth, session }: HttpContext) {
    const video = await Video.findOrFail(params.id)
    if (!podeEditarTags(video, auth.getUserOrFail())) {
      throw new AcessoNegadoException('Só quem publicou o vídeo ou um admin pode mudar as tags')
    }

    const { tags } = await request.validateUsing(tagsValidator)
    try {
      await new TagService().substituir(video, tags)
    } catch (error) {
      // o validator já barra; isto é só a rede de segurança do serviço
      if (!(error instanceof TagsInvalidasError)) throw error
      session.flashAll()
      session.flash('inputErrorsBag', { tags: [error.message] })
      return response.redirect().back()
    }

    session.flash('success', 'Tags salvas.')
    // PUT chega com ?_method=PUT: withQs(false) não leva isso no redirect
    return response.redirect().withQs(false).toPath(`/videos/${video.id}#tags`)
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
    if (bloqueio) throw new AcessoNegadoException(bloqueio.mensagem)

    session.flash('success', 'Vídeo removido do acervo.')
    // DELETE chega com ?_method=DELETE; withQs(false) não deixa isso seguir no redirect
    if (request.input('voltar') === 'admin' && user.papel === 'admin') {
      return response.redirect().withQs(false).toRoute('admin.videos.index')
    }
    return response.redirect().withQs(false).toRoute('videos.index')
  }
}

type FiltroReviews = 'todas' | 'amigos'

/**
 * URL de uma aba de reviews (T17): mantém os outros parâmetros da query string
 * e troca só `reviews` ("todas" é o padrão, então sai da URL). Âncora #reviews
 * para o navegador voltar direto às fichas.
 */
function urlDaAba(videoId: number, qs: Record<string, unknown>, aba: FiltroReviews) {
  const params = new URLSearchParams()
  for (const [chave, valor] of Object.entries(qs)) {
    if (chave === 'reviews' || valor === undefined || valor === null) continue
    for (const v of Array.isArray(valor) ? valor : [valor]) params.append(chave, String(v))
  }
  if (aba === 'amigos') params.set('reviews', 'amigos')
  const query = params.toString()
  return `/videos/${videoId}${query ? `?${query}` : ''}#reviews`
}

/**
 * Ordenações da busca (T27). "melhores"/"piores" usam a nota média, que vem de um
 * LEFT JOIN com os registros agregados por vídeo (uma consulta só, sem N+1). Vídeo sem
 * nenhuma nota tem média NULL e vai para o FIM nas duas (NULLS LAST explícito: no
 * Postgres o padrão do DESC seria NULLS FIRST).
 */
const ORDENS = {
  recentes: { rotulo: 'Mais recentes', resumo: 'dos mais recentes para os mais antigos' },
  antigos: { rotulo: 'Mais antigos', resumo: 'dos mais antigos para os mais recentes' },
  melhores: { rotulo: 'Melhor nota', resumo: 'dos melhores para os piores' },
  piores: { rotulo: 'Pior nota', resumo: 'dos piores para os melhores' },
  titulo: { rotulo: 'Título (A a Z)', resumo: 'em ordem alfabética' },
} as const
type Ordem = keyof typeof ORDENS
const ORDEM_PADRAO: Ordem = 'recentes'

function ordenar(query: ModelQueryBuilderContract<typeof Video>, ordem: Ordem) {
  if (ordem === 'melhores' || ordem === 'piores') {
    query
      .joinRaw(
        `left join (
          select video_id, avg(nota) as nota_media
          from registros
          where nota is not null
          group by video_id
        ) as medias on medias.video_id = videos.id`
      )
      .select('medias.nota_media')
      .orderByRaw(`medias.nota_media ${ordem === 'melhores' ? 'desc' : 'asc'} nulls last`)
  } else if (ordem === 'antigos') {
    query.orderBy('videos.created_at', 'asc').orderBy('videos.id', 'asc')
    return
  } else if (ordem === 'titulo') {
    query.orderByRaw('lower(videos.titulo) asc')
  }
  // desempate estável (e ordem padrão): mais recentes primeiro
  query.orderBy('videos.created_at', 'desc').orderBy('videos.id', 'desc')
}

type Filtros = { q: string; tag: string; ordem: Ordem }

/** Só os parâmetros com valor (ordem padrão fica fora da URL). */
function paraQueryString({ q, tag, ordem }: Filtros) {
  const qs: Record<string, string> = {}
  if (q) qs.q = q
  if (tag) qs.tag = tag
  if (ordem !== ORDEM_PADRAO) qs.ordem = ordem
  return qs
}

function urlBusca(filtros: Filtros) {
  const query = new URLSearchParams(paraQueryString(filtros)).toString()
  return `/videos${query ? `?${query}` : ''}`
}

/** "3 vídeos com "relógio" em relojoaria, dos melhores para os piores" */
function resumoDaBusca(total: number, q: string, tag: string, ordem: Ordem) {
  let texto = `${total} ${total === 1 ? 'vídeo' : 'vídeos'}`
  if (q) texto += ` com "${q}" no título`
  if (tag) texto += ` em ${tag}`
  return `${texto}, ${ORDENS[ordem].resumo}`
}
