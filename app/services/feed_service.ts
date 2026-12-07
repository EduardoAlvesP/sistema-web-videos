import Registro from '#models/registro'
import User from '#models/user'
import Video from '#models/video'
import db from '@adonisjs/lucid/services/db'
import { DateTime } from 'luxon'

export const FEED_POR_PAGINA = 20

/** Colunas de usuário que o feed mostra (nunca a senha). */
const COLUNAS_USER = ['id', 'nome', 'email', 'foto']

export type ItemFeed =
  | { tipo: 'registro'; data: DateTime; registro: Registro }
  | { tipo: 'video'; data: DateTime; video: Video }

export type Feed =
  | { vazio: true; sugestoes: User[] }
  | {
      vazio: false
      itens: ItemFeed[]
      pagina: { atual: number; ultima: number; total: number }
    }

/**
 * Feed de atividade de quem eu sigo (T19), versão enxuta: só "Seguindo", cronológico.
 *
 * Dois tipos de item, ambos de pessoas que o usuário segue:
 *  - registro: "Fulano assistiu X", com a review embutida quando existir. Registro com
 *    review é UM item só. A data é a do registro (registros.created_at).
 *    LIMITAÇÃO CONHECIDA: review escrita dias depois aparece na data do registro, não
 *    na data em que foi escrita (não sobe para o topo do feed).
 *  - vídeo enviado: "Fulano arquivou X no acervo" (videos.publicado_por + videos.created_at).
 *
 * Como são duas tabelas, a paginação é feita sobre um UNION ALL que devolve só
 * (tipo, id, data, user_id): ordena e pagina ESSA subconsulta no banco e só depois
 * carrega os registros e vídeos da página (com preload, sem N+1). Juntar as duas listas
 * inteiras em memória não escala; paginar cada tabela separadamente dá páginas erradas.
 *
 * Ordem: data desc; desempate estável por tipo e id (desc), para a virada de página
 * não repetir nem perder item quando duas atividades têm o mesmo instante.
 */
export default class FeedService {
  async montar(userId: number, page = 1): Promise<Feed> {
    const segueAlguem = await db.from('seguidores').where('seguidor_id', userId).first()
    if (!segueAlguem) return { vazio: true, sugestoes: await this.sugestoes(userId) }

    // quem eu sigo fica no banco, como subconsulta (sem carregar a lista)
    const seguidos = db.from('seguidores').select('seguido_id').where('seguidor_id', userId)

    const registros = db
      .from('registros')
      .select(db.raw(`'registro' as tipo`), 'id', 'created_at as data', 'user_id')
      .whereIn('user_id', seguidos)
      .whereNot('user_id', userId)
    const videos = db
      .from('videos')
      .select(db.raw(`'video' as tipo`), 'id', 'created_at as data', 'publicado_por as user_id')
      .whereIn('publicado_por', seguidos)
      .whereNot('publicado_por', userId)

    const linhas = await db
      .from(registros.unionAll(videos).as('feed'))
      .select('tipo', 'id', 'data')
      .orderBy('data', 'desc')
      .orderBy('tipo', 'desc')
      .orderBy('id', 'desc')
      .paginate(page, FEED_POR_PAGINA)

    const itens = await this.hidratar(linhas.all())
    return {
      vazio: false,
      itens,
      pagina: { atual: linhas.currentPage, ultima: linhas.lastPage, total: linhas.total },
    }
  }

  /** Carrega os registros e vídeos da página (duas consultas + preloads) e mantém a ordem. */
  private async hidratar(linhas: Array<{ tipo: string; id: number; data: Date }>) {
    const ids = (tipo: string) => linhas.filter((l) => l.tipo === tipo).map((l) => l.id)
    const idsRegistro = ids('registro')
    const idsVideo = ids('video')

    const registros = idsRegistro.length
      ? await Registro.query()
          .whereIn('id', idsRegistro)
          .preload('user', (q) => q.select(COLUNAS_USER))
          .preload('video')
          .preload('review')
      : []
    const videos = idsVideo.length
      ? await Video.query()
          .whereIn('id', idsVideo)
          .preload('publicador', (q) => q.select(COLUNAS_USER))
          .preload('canal')
          .withAggregate('registros', (q) => q.avg('nota').as('nota_media'))
      : []

    const porRegistro = new Map(registros.map((r) => [r.id, r]))
    const porVideo = new Map(videos.map((v) => [v.id, v]))

    const itens: ItemFeed[] = []
    for (const linha of linhas) {
      const data = DateTime.fromJSDate(linha.data)
      if (linha.tipo === 'registro') {
        const registro = porRegistro.get(linha.id)
        if (registro) itens.push({ tipo: 'registro', data, registro })
      } else {
        const video = porVideo.get(linha.id)
        if (video) itens.push({ tipo: 'video', data, video })
      }
    }
    return itens
  }

  /** Estado vazio: os 5 usuários com mais registros (fora eu), para sugerir quem seguir. */
  private sugestoes(userId: number) {
    return User.query()
      .select(COLUNAS_USER)
      .whereNot('id', userId)
      .withCount('registros')
      .orderBy('registros_count', 'desc')
      .orderBy('id', 'asc')
      .limit(5)
  }
}
