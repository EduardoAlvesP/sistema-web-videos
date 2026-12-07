import Tag from '#models/tag'
import type User from '#models/user'
import type Video from '#models/video'
import db from '@adonisjs/lucid/services/db'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'

/**
 * Tags do vídeo (T27, versão enxuta).
 *
 * QUEM PODE MARCAR: só quem publicou o vídeo e o admin. A tag é do VÍDEO, não do
 * usuário: por isso `video_tag` não tem user_id e não existe "minhas tags". Quem marca
 * substitui a lista inteira (PUT), com no máximo 5 tags por vídeo.
 *
 * NORMALIZAÇÃO: minúsculas, sem espaços nas pontas e com os espaços internos colapsados
 * em um só; de 2 a 24 caracteres; só letras (com acento), números, espaço e hífen.
 *
 * SLUG: o banco guarda só o nome ("física quântica"); o slug ("fisica-quantica") é
 * calculado na hora, aqui e no SQL de buscarPorSlug, com a MESMA tabela de acentos
 * (ver ACENTOS), para os dois lados nunca discordarem. Como "relógio" e "relogio" teriam
 * o mesmo slug, a tag nova reaproveita a existente com o mesmo slug: assim um slug
 * aponta sempre para uma tag só.
 */

export const LIMITE_TAGS = 5
export const TAMANHO_MINIMO = 2
export const TAMANHO_MAXIMO = 24

const CARACTERES_VALIDOS = /^[\p{L}\p{N} -]+$/u

/**
 * Letras acentuadas (minúsculas: o nome já chega normalizado) -> letra sem acento.
 * Cobre português e as latinas mais comuns; o que ficar fora daqui fica igual no slug.
 */
const GRUPOS_ACENTO: Record<string, string> = {
  a: 'áàâãäåāăą',
  c: 'çćč',
  d: 'ď',
  e: 'éèêëēėęě',
  i: 'íìîïīį',
  l: 'ľĺł',
  n: 'ñńň',
  o: 'óòôõöøōő',
  r: 'ŕř',
  s: 'śšş',
  t: 'ť',
  u: 'úùûüūůűų',
  y: 'ýÿ',
  z: 'źżž',
}
const ACENTOS = {
  de: Object.values(GRUPOS_ACENTO).join(''),
  para: Object.entries(GRUPOS_ACENTO)
    .map(([letra, acentuadas]) => letra.repeat([...acentuadas].length))
    .join(''),
}
const SEM_ACENTO = new Map(
  [...ACENTOS.de].map((letra, i) => [letra, ACENTOS.para[i]] as [string, string])
)

/** "  Relojoaria   Suíça " -> "relojoaria suíça" */
export function normalizarTag(nome: string) {
  return nome.normalize('NFC').toLowerCase().trim().replace(/\s+/g, ' ')
}

/** "relojoaria suíça" -> "relojoaria-suica" (o mesmo cálculo do SQL de buscarPorSlug). */
export function slugDaTag(nome: string) {
  const semAcento = [...normalizarTag(nome)].map((c) => SEM_ACENTO.get(c) ?? c).join('')
  return semAcento.replaceAll(' ', '-')
}

/**
 * Texto do campo ("Relojoaria, relógios , suíça") -> nomes normalizados, sem vazios e
 * sem repetidos (repetido = mesmo slug: "relógio, relogio" vira uma tag só).
 */
export function separarTags(texto: string | null | undefined) {
  const vistos = new Set<string>()
  const nomes: string[] = []
  for (const pedaco of (texto ?? '').split(',')) {
    const nome = normalizarTag(pedaco)
    if (!nome || vistos.has(slugDaTag(nome))) continue
    vistos.add(slugDaTag(nome))
    nomes.push(nome)
  }
  return nomes
}

/** Primeiro problema da lista, ou null se está tudo certo. Recebe nomes já normalizados. */
export function problemaNasTags(nomes: string[]) {
  if (nomes.length > LIMITE_TAGS) return `Use no máximo ${LIMITE_TAGS} tags por vídeo`
  for (const nome of nomes) {
    const tamanho = [...nome].length
    if (tamanho < TAMANHO_MINIMO || tamanho > TAMANHO_MAXIMO) {
      return `A tag "${nome}" precisa ter de ${TAMANHO_MINIMO} a ${TAMANHO_MAXIMO} caracteres`
    }
    if (!CARACTERES_VALIDOS.test(nome)) {
      return `A tag "${nome}" só pode ter letras, números, espaço e hífen`
    }
  }
  return null
}

/** Ver o docblock do topo: autor do vídeo ou admin. */
export function podeEditarTags(video: Video, user: User) {
  return user.papel === 'admin' || video.publicadoPor === user.id
}

export class TagsInvalidasError extends Error {}

export default class TagService {
  /**
   * Troca as tags do vídeo pela lista (quem tirou uma tag, tirou mesmo). Tags que já
   * existem são reaproveitadas; as novas são criadas. Lista inválida -> TagsInvalidasError
   * e nada muda. Devolve as tags finais.
   */
  async substituir(video: Video, texto: string | string[] | null | undefined) {
    const nomes = Array.isArray(texto) ? separarTags(texto.join(',')) : separarTags(texto)
    const problema = problemaNasTags(nomes)
    if (problema) throw new TagsInvalidasError(problema)

    return db.transaction(async (trx) => {
      const tags: Tag[] = []
      for (const nome of nomes) tags.push(await this.obter(nome, trx))
      video.useTransaction(trx)
      await video.related('tags').sync(tags.map((t) => t.id))
      return tags
    })
  }

  /** Tag pelo slug da URL, aceitando acento no nome guardado. Não achou -> null. */
  buscarPorSlug(slug: string, client?: TransactionClientContract) {
    return this.porSlug(slug, client).first()
  }

  /**
   * Consulta pelo slug: tira os acentos do nome NO BANCO (translate, com a mesma tabela
   * do slugDaTag) e troca espaço por hífen. Sem coluna de slug: o nome é a única verdade.
   */
  porSlug(slug: string, client?: TransactionClientContract) {
    return Tag.query({ client })
      .whereRaw(`translate(replace(nome, ' ', '-'), ?, ?) = ?`, [
        ACENTOS.de,
        ACENTOS.para,
        slugDaTag(slug),
      ])
      .orderBy('id', 'asc')
  }

  /**
   * Tags com pelo menos um vídeo, das mais usadas para as menos (empate: A a Z).
   * `$extras.videos_count` traz a contagem. Tag sem vídeo (todos tiraram) não aparece:
   * levaria para uma página vazia.
   */
  maisUsadas(limite?: number) {
    const query = Tag.query()
      .withCount('videos')
      .whereHas('videos', () => {})
      .orderBy('videos_count', 'desc')
      .orderBy('nome', 'asc')
    if (limite) query.limit(limite)
    return query
  }

  /** Mesmo nome -> a mesma; mesmo slug -> a mesma; senão cria. */
  private async obter(nome: string, trx: TransactionClientContract) {
    const existente =
      (await Tag.query({ client: trx }).where('nome', nome).first()) ??
      (await this.buscarPorSlug(slugDaTag(nome), trx))
    if (existente) return existente

    // ON CONFLICT: duas pessoas criando a mesma tag ao mesmo tempo não quebram o unique
    await trx.table('tags').insert({ nome, created_at: new Date() }).onConflict('nome').ignore()
    return Tag.query({ client: trx }).where('nome', nome).firstOrFail()
  }
}
