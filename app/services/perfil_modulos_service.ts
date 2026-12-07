import type User from '#models/user'
import { nomeCategoria } from '#services/categorias_youtube'
import { linha, type ResultadoLinha } from '#services/grafico_service'
import db from '@adonisjs/lucid/services/db'
import { DateTime } from 'luxon'

/**
 * Perfil modular: o dono do perfil escolhe e ordena módulos; quem visita vê os módulos dele.
 *
 * FORMATO de `users.perfil_config` (JSONB; NULL = usar o padrão):
 *
 *   { "versao": 1,
 *     "modulos": [ { "tipo": "atividade" },
 *                  { "tipo": "citacao", "texto": "...", "fonte": "..." },
 *                  { "tipo": "gif", "url": "https://...", "alt": "..." },
 *                  { "tipo": "review_destaque", "criterio": "curtidas" },
 *                  { "tipo": "review_destaque", "criterio": "manual", "reviewId": 12 }, ... ] }
 *
 * Cada módulo é `{ tipo, ...campos do tipo }`. Os tipos, o rótulo, a largura na grade
 * ('cheia' ocupa as duas colunas no desktop, 'meia' uma), o máximo de ocorrências e os
 * campos permitidos ficam no registry MODULOS abaixo: é o único lugar a mexer para
 * criar um tipo novo (mais o componente Edge em components/perfil/modulos/<tipo>.edge).
 * No máximo MAX_MODULOS módulos no total.
 *
 * - `normalizar()` valida o que veio da tela de edição (tipo conhecido, ocorrências,
 *   total, campos do tipo, trim, comprimentos). Campo fora da lista do tipo é descartado:
 *   nenhuma chave extra chega ao JSON. É síncrono e não consulta o banco.
 * - `normalizarDoUsuario()` é o que a tela de salvar usa: `normalizar()` + a posse das
 *   reviews escolhidas no modo manual do review_destaque (review -> registro -> user_id
 *   tem que ser o dono). O id que veio do formulário nunca é aceito sem essa consulta.
 * - `configDoUsuario()` lê o que está salvo REVALIDANDO cada módulo: tipo desconhecido
 *   (versão futura, dado antigo) ou módulo inválido (JSON editado à mão) é ignorado, nunca
 *   quebra a página. Nada válido sobrou -> padrão.
 * - `carregar()` faz as consultas só dos módulos presentes, uma ou poucas por módulo,
 *   nenhuma dentro de loop.
 *
 * REVIEW EM DESTAQUE: `criterio` 'curtidas' | 'comentarios' (automático) ou 'manual' com
 * `reviewId` (inteiro positivo, só guardado no modo manual; nos outros é descartado).
 * Config antiga sem reviewId continua valendo. Na leitura a posse é conferida de novo:
 * review excluída ou que deixou de ser do dono -> o módulo cai no automático por curtidas,
 * sem erro na página.
 *
 * FUSO: `registros.data_assistido` é DATE (dia civil, sem hora nem fuso); a tela de registro
 * grava o dia escolhido ou `DateTime.now()` do processo, que roda em TZ do .env (UTC no
 * .env.example e no CI). "Hoje" aqui é o mesmo `DateTime.now()`, por isso agrupar por dia e
 * por mês direto na coluna DATE bate com o que foi gravado. Os métodos que dependem de
 * "hoje" recebem a data por parâmetro (injetável nos testes).
 */

export const VERSAO_PERFIL_CONFIG = 1
export const MAX_MODULOS = 8

export type Largura = 'cheia' | 'meia'
export type Valores = Record<string, string>
/** Campos de um módulo já validado: texto, ou número (reviewId). */
export type CamposModulo = Record<string, string | number>
export type ResultadoCampos = { ok: true; valores: CamposModulo } | { ok: false; erros: Valores }

export interface DefinicaoModulo {
  rotulo: string
  /** Concordância do aviso da tela de edição: "Atividade movida", "Mais visto movido". */
  genero: 'o' | 'a' | 'os' | 'as'
  /** Uma linha para o bloco "Adicionar módulo". */
  descricao: string
  largura: Largura
  maximo: number
  campos: readonly string[]
  /** Valores de um módulo recém-adicionado na tela de edição. */
  inicial?: Valores
  /** Valida e normaliza os campos permitidos (só eles chegam aqui). */
  validar?: (campos: Record<string, unknown>) => ResultadoCampos
}

export interface Modulo {
  tipo: string
  [campo: string]: string | number
}

export interface ErroModulo {
  /** null = erro da lista inteira (ex.: mais de 8 módulos). */
  posicao: number | null
  campo: string | null
  mensagem: string
}

export type ResultadoNormalizar =
  { ok: true; modulos: Modulo[] } | { ok: false; erros: ErroModulo[] }

const texto = (valor: unknown) => (typeof valor === 'string' ? valor.trim() : '')

export const CRITERIOS_DESTAQUE = ['curtidas', 'comentarios', 'manual'] as const
export type CriterioDestaque = (typeof CRITERIOS_DESTAQUE)[number]
export const ERRO_REVIEW_ESCOLHIDA = 'Escolha uma das suas reviews.'
/** Maior id que cabe na coluna (integer do Postgres). */
const MAIOR_ID = 2147483647

/** Id vindo do formulário (texto) ou do JSON salvo (número): inteiro positivo ou null. */
export function idPositivo(valor: unknown): number | null {
  const bruto = typeof valor === 'string' ? valor.trim() : valor
  const n =
    typeof bruto === 'number'
      ? bruto
      : typeof bruto === 'string' && /^\d+$/.test(bruto)
        ? Number(bruto)
        : Number.NaN
  return Number.isSafeInteger(n) && n >= 1 && n <= MAIOR_ID ? n : null
}

export const MODULOS: Record<string, DefinicaoModulo> = {
  atividade: {
    rotulo: 'Atividade',
    genero: 'a',
    descricao: 'Grade com os dias em que você registrou vídeos nos últimos 12 meses.',
    largura: 'cheia',
    maximo: 1,
    campos: [],
  },
  grafico_videos: {
    rotulo: 'Vídeos por mês',
    genero: 'o',
    descricao: 'Gráfico de linha com os vídeos registrados em cada mês.',
    largura: 'cheia',
    maximo: 1,
    campos: [],
  },
  grafico_nota: {
    rotulo: 'Nota média por mês',
    genero: 'a',
    descricao: 'Gráfico de linha com a média das suas notas em cada mês.',
    largura: 'cheia',
    maximo: 1,
    campos: [],
  },
  estatisticas: {
    rotulo: 'Estatísticas',
    genero: 'as',
    descricao: 'Números do arquivo: vídeos, horas, notas, canal, sequência e mais.',
    largura: 'meia',
    maximo: 1,
    campos: [],
  },
  mais_visto: {
    rotulo: 'Mais visto',
    genero: 'o',
    descricao: 'O vídeo que você mais assistiu.',
    largura: 'meia',
    maximo: 1,
    campos: [],
  },
  review_destaque: {
    rotulo: 'Review em destaque',
    genero: 'a',
    descricao: 'A sua review mais curtida, a mais comentada ou uma que você escolher.',
    largura: 'meia',
    maximo: 1,
    campos: ['criterio', 'reviewId'],
    inicial: { criterio: 'curtidas' },
    validar(campos): ResultadoCampos {
      const criterio = texto(campos.criterio) || 'curtidas'
      if (!(CRITERIOS_DESTAQUE as readonly string[]).includes(criterio)) {
        return { ok: false, erros: { criterio: 'Escolha curtidas ou comentários.' } }
      }
      // reviewId só existe no modo manual; nos outros é descartado
      if (criterio !== 'manual') return { ok: true, valores: { criterio } }
      const reviewId = idPositivo(campos.reviewId)
      if (reviewId === null) return { ok: false, erros: { reviewId: ERRO_REVIEW_ESCOLHIDA } }
      return { ok: true, valores: { criterio, reviewId } }
    },
  },
  citacao: {
    rotulo: 'Citação',
    genero: 'a',
    descricao:
      'Um trecho que você goste, com a fonte se quiser. Só texto, numa linha inteira do perfil.',
    largura: 'cheia',
    maximo: 2,
    campos: ['texto', 'fonte'],
    inicial: { texto: '', fonte: '' },
    validar(campos) {
      const erros: Valores = {}
      const citacao = texto(campos.texto)
      const fonte = texto(campos.fonte)
      if (!citacao) erros.texto = 'Escreva a citação.'
      else if (citacao.length > LIMITES.citacao) {
        erros.texto = `A citação pode ter no máximo ${LIMITES.citacao} caracteres.`
      }
      if (fonte.length > LIMITES.fonte) {
        erros.fonte = `A fonte pode ter no máximo ${LIMITES.fonte} caracteres.`
      }
      if (Object.keys(erros).length) return { ok: false, erros }
      const valores: Valores = { texto: citacao }
      if (fonte) valores.fonte = fonte
      return { ok: true, valores }
    },
  },
  gif: {
    rotulo: 'GIF',
    genero: 'o',
    descricao: 'Uma imagem ou GIF por link (Giphy, Tenor, Imgur ou .gif/.png/.jpg/.webp).',
    largura: 'meia',
    maximo: 2,
    campos: ['url', 'alt'],
    inicial: { url: '', alt: '' },
    validar(campos) {
      const erros: Valores = {}
      const url = validarUrlImagem(campos.url)
      const alt = texto(campos.alt)
      if (!url.ok) erros.url = url.erro
      if (alt.length > LIMITES.alt) {
        erros.alt = `A descrição pode ter no máximo ${LIMITES.alt} caracteres.`
      }
      if (!url.ok || Object.keys(erros).length) return { ok: false, erros }
      const valores: Valores = { url: url.url }
      if (alt) valores.alt = alt
      return { ok: true, valores }
    },
  },
}

/** Limites dos campos livres (a tela de edição usa os mesmos em maxlength). */
export const LIMITES = { citacao: 200, fonte: 60, url: 500, alt: 80 }

/**
 * Hosts de imagem aceitos mesmo sem extensão no caminho (links do Giphy, Tenor e Imgur).
 * Texto = host exato; RegExp = família de hosts (media0.giphy.com, media1.tenor.com...).
 */
export const HOSTS_IMAGEM_PERMITIDOS: ReadonlyArray<string | RegExp> = [
  'giphy.com',
  /^media\d*\.giphy\.com$/,
  'tenor.com',
  /^media\d*\.tenor\.com$/,
  'c.tenor.com',
  'i.imgur.com',
]

const EXTENSOES_IMAGEM = /\.(gif|webp|png|jpe?g)$/
/** Recusadas mesmo num host permitido: SVG pode carregar script; HTML não é imagem. */
const EXTENSOES_RECUSADAS = /\.(svgz?|html?|xhtml|js)$/

/**
 * Regras do link do módulo GIF (função PURA). A imagem nunca é baixada nem passa por proxy
 * no servidor: só a URL é gravada, e o navegador de quem visita carrega direto do host
 * (com referrerpolicy="no-referrer"). Por isso o link precisa ser https, sem usuário:senha,
 * sem porta, e não pode apontar para IP ou rede local (evita usar o perfil para sondar a
 * rede de quem visita). Passa se o caminho termina em extensão de imagem OU o host está em
 * HOSTS_IMAGEM_PERMITIDOS. A leitura da config salva chama esta mesma função.
 */
export function validarUrlImagem(
  valor: unknown
): { ok: true; url: string } | { ok: false; erro: string } {
  const url = texto(valor)
  if (!url) return { ok: false, erro: 'Cole o link da imagem.' }
  if (url.length > LIMITES.url) {
    return { ok: false, erro: `O link pode ter no máximo ${LIMITES.url} caracteres.` }
  }
  if (/\s/.test(url) || !/^https:\/\//i.test(url)) {
    return { ok: false, erro: 'Use um link que comece com https://' }
  }

  let partes: URL
  try {
    partes = new URL(url)
  } catch {
    return { ok: false, erro: 'Esse link não é válido. Copie o endereço da imagem de novo.' }
  }
  if (partes.protocol !== 'https:') {
    return { ok: false, erro: 'Use um link que comece com https://' }
  }
  if (partes.username || partes.password) {
    return { ok: false, erro: 'Tire o usuário e a senha do link.' }
  }
  if (partes.port && partes.port !== '443') {
    return { ok: false, erro: 'Use um link sem número de porta.' }
  }

  const host = partes.hostname.toLowerCase().replace(/\.$/, '')
  const ehIp = /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.startsWith('[')
  const local =
    !host.includes('.') ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  if (ehIp || local) {
    return {
      ok: false,
      erro: 'Use o endereço de um site, não um IP nem um endereço local.',
    }
  }

  const caminho = partes.pathname.toLowerCase()
  const hostPermitido = HOSTS_IMAGEM_PERMITIDOS.some((h) =>
    typeof h === 'string' ? h === host : h.test(host)
  )
  if (EXTENSOES_RECUSADAS.test(caminho) || !(EXTENSOES_IMAGEM.test(caminho) || hostPermitido)) {
    return {
      ok: false,
      erro: 'Use um link https que termine em .gif, .webp, .png, .jpg ou .jpeg, ou que venha do Giphy, Tenor ou Imgur.',
    }
  }
  return { ok: true, url }
}

/** Perfil sem config (NULL) mostra estes, nesta ordem. */
export const PADRAO: readonly string[] = [
  'atividade',
  'estatisticas',
  'mais_visto',
  'review_destaque',
]

function vezes(n: number) {
  return n === 1 ? '1 vez' : `${n} vezes`
}

/** Valida um módulo isolado (sem as regras de contagem). */
function validarModulo(bruto: unknown, posicao: number): { modulo?: Modulo; erros: ErroModulo[] } {
  const tipo = bruto && typeof bruto === 'object' ? (bruto as Record<string, unknown>).tipo : null
  const definicao = typeof tipo === 'string' && Object.hasOwn(MODULOS, tipo) ? MODULOS[tipo] : null
  if (!definicao) {
    return { erros: [{ posicao, campo: 'tipo', mensagem: 'Tipo de módulo desconhecido.' }] }
  }

  // Só os campos da lista do tipo seguem adiante
  const permitidos: Record<string, unknown> = {}
  for (const campo of definicao.campos)
    permitidos[campo] = (bruto as Record<string, unknown>)[campo]

  let valores: CamposModulo = {}
  if (definicao.validar) {
    const resultado = definicao.validar(permitidos)
    if (!resultado.ok) {
      return {
        erros: Object.entries(resultado.erros).map(([campo, mensagem]) => ({
          posicao,
          campo,
          mensagem,
        })),
      }
    }
    valores = resultado.valores
  }
  return { modulo: { ...valores, tipo: tipo as string }, erros: [] }
}

/** Ids de tipo, na ordem do registry (para a tela de edição). */
export function tiposDisponiveis() {
  return Object.entries(MODULOS).map(([tipo, definicao]) => ({ tipo, ...definicao }))
}

export default class PerfilModulosService {
  /**
   * Valida a lista vinda da tela de edição. Devolve os módulos limpos, na ordem
   * recebida, ou os erros com a posição (índice na lista enviada) e o campo.
   */
  normalizar(entrada: unknown): ResultadoNormalizar {
    const { erros, itens } = this.analisar(entrada)
    return erros.length ? { ok: false, erros } : { ok: true, modulos: itens.map((i) => i.modulo) }
  }

  /**
   * `normalizar()` + posse: cada review escolhida no modo manual precisa ser de `userId`
   * (review -> registro -> user_id). Review de outra pessoa e id inexistente dão o MESMO
   * erro, na posição do módulo, sem dizer se a review existe. 1 consulta (só se houver
   * módulo manual), junto com os outros erros da lista.
   */
  async normalizarDoUsuario(userId: number, entrada: unknown): Promise<ResultadoNormalizar> {
    const { erros, itens } = this.analisar(entrada)
    const manuais = itens.filter(
      (i) => i.modulo.tipo === 'review_destaque' && i.modulo.criterio === 'manual'
    )
    if (manuais.length) {
      const minhas = await this.reviewsDoDono(
        userId,
        manuais.map((i) => i.modulo.reviewId as number)
      )
      for (const item of manuais) {
        if (!minhas.has(item.modulo.reviewId as number)) {
          erros.push({ posicao: item.posicao, campo: 'reviewId', mensagem: ERRO_REVIEW_ESCOLHIDA })
        }
      }
      // erros na ordem da lista (os da lista inteira primeiro)
      erros.sort((a, b) => (a.posicao ?? -1) - (b.posicao ?? -1))
    }
    return erros.length ? { ok: false, erros } : { ok: true, modulos: itens.map((i) => i.modulo) }
  }

  /** Dos ids recebidos, os que são reviews de `userId`. 1 consulta. */
  private async reviewsDoDono(userId: number, ids: number[]): Promise<Set<number>> {
    const rows = await db
      .from('reviews')
      .join('registros', 'registros.id', 'reviews.registro_id')
      .where('registros.user_id', userId)
      .whereIn('reviews.id', ids)
      .select('reviews.id')
    return new Set(rows.map((r: { id: number }) => r.id))
  }

  /** Validação da lista com a posição de cada módulo aceito. */
  private analisar(entrada: unknown): {
    erros: ErroModulo[]
    itens: Array<{ posicao: number; modulo: Modulo }>
  } {
    if (!Array.isArray(entrada)) {
      return {
        erros: [{ posicao: null, campo: null, mensagem: 'Lista de módulos inválida.' }],
        itens: [],
      }
    }

    const erros: ErroModulo[] = []
    if (entrada.length > MAX_MODULOS) {
      erros.push({
        posicao: null,
        campo: null,
        mensagem: `O perfil tem no máximo ${MAX_MODULOS} módulos. Remova ${entrada.length - MAX_MODULOS}.`,
      })
    }

    const itens: Array<{ posicao: number; modulo: Modulo }> = []
    const contagem = new Map<string, number>()
    entrada.forEach((bruto, posicao) => {
      const { modulo, erros: errosDoModulo } = validarModulo(bruto, posicao)
      if (!modulo) {
        erros.push(...errosDoModulo)
        return
      }
      const definicao = MODULOS[modulo.tipo]
      const n = (contagem.get(modulo.tipo) ?? 0) + 1
      contagem.set(modulo.tipo, n)
      if (n > definicao.maximo) {
        erros.push({
          posicao,
          campo: 'tipo',
          mensagem: `${definicao.rotulo} pode aparecer no máximo ${vezes(definicao.maximo)}.`,
        })
        return
      }
      itens.push({ posicao, modulo })
    })

    return { erros, itens }
  }

  /**
   * Lê o JSON salvo, revalidando: o que não passa é ignorado (sem erro), excedentes por
   * tipo e acima do total são cortados. NULL, formato estranho ou nada válido -> padrão.
   */
  lerConfig(salvo: unknown): Modulo[] {
    const lista =
      salvo && typeof salvo === 'object' ? (salvo as Record<string, unknown>).modulos : undefined
    const modulos: Modulo[] = []
    if (Array.isArray(lista)) {
      const contagem = new Map<string, number>()
      lista.forEach((bruto, posicao) => {
        if (modulos.length >= MAX_MODULOS) return
        const { modulo } = validarModulo(bruto, posicao)
        if (!modulo) return
        const n = (contagem.get(modulo.tipo) ?? 0) + 1
        contagem.set(modulo.tipo, n)
        if (n <= MODULOS[modulo.tipo].maximo) modulos.push(modulo)
      })
    }
    return modulos.length ? modulos : this.padrao()
  }

  configDoUsuario(user: Pick<User, 'perfilConfig'>): Modulo[] {
    return this.lerConfig(user.perfilConfig)
  }

  padrao(): Modulo[] {
    return PADRAO.map((tipo) => ({ ...MODULOS[tipo].inicial, tipo }))
  }

  /** O que vai para a coluna: sempre com a versão do formato. */
  paraSalvar(modulos: Modulo[]) {
    return { versao: VERSAO_PERFIL_CONFIG, modulos }
  }

  /**
   * Linhas da tela de edição a partir do que voltou do formulário com erro (old input):
   * só tipos conhecidos, só campos do tipo, sempre texto. `indice` é a posição enviada,
   * que é a chave dos erros (modulos.<indice>.<campo>).
   */
  linhasDoFormulario(bruto: unknown): Array<{ tipo: string; valores: Valores; indice: number }> {
    if (!Array.isArray(bruto)) return []
    const linhas: Array<{ tipo: string; valores: Valores; indice: number }> = []
    bruto.forEach((item, indice) => {
      const tipo = item && typeof item === 'object' ? (item as Record<string, unknown>).tipo : null
      if (typeof tipo !== 'string' || !Object.hasOwn(MODULOS, tipo)) return
      const valores: Valores = {}
      for (const campo of MODULOS[tipo].campos) {
        const valor = (item as Record<string, unknown>)[campo]
        valores[campo] = typeof valor === 'string' ? valor : ''
      }
      linhas.push({ tipo, valores, indice })
    })
    return linhas
  }

  /**
   * Dados de cada módulo presente, na ordem da config. Módulo ausente não consulta nada;
   * os dois gráficos dividem a mesma consulta por mês.
   */
  async carregar(user: Pick<User, 'id'>, modulos: Modulo[], hoje: DateTime = DateTime.now()) {
    const tipos = new Set(modulos.map((m) => m.tipo))
    const dados: Record<string, unknown> = {}

    if (tipos.has('atividade')) dados.atividade = await this.atividade(user.id, hoje)
    if (tipos.has('grafico_videos') || tipos.has('grafico_nota')) {
      const meses = await this.porMes(user.id, hoje)
      if (tipos.has('grafico_videos')) dados.grafico_videos = graficoVideos(meses)
      if (tipos.has('grafico_nota')) dados.grafico_nota = graficoNota(meses)
    }
    if (tipos.has('estatisticas')) dados.estatisticas = await this.estatisticas(user.id, hoje)
    if (tipos.has('mais_visto')) dados.mais_visto = await this.maisVisto(user.id)
    const destaque = modulos.find((m) => m.tipo === 'review_destaque')
    if (destaque) {
      // Modo manual: a posse é conferida de novo; review excluída (ou de outra pessoa)
      // -> cai no automático por curtidas, sem erro.
      const escolhida =
        destaque.criterio === 'manual' && typeof destaque.reviewId === 'number'
          ? await this.reviewEscolhida(user.id, destaque.reviewId)
          : null
      dados.review_destaque =
        escolhida ??
        (await this.reviewDestaque(
          user.id,
          destaque.criterio === 'comentarios' ? 'comentarios' : 'curtidas'
        ))
    }

    return modulos.map((modulo) => ({
      ...modulo,
      rotulo: MODULOS[modulo.tipo].rotulo,
      largura: MODULOS[modulo.tipo].largura,
      dados: dados[modulo.tipo] ?? null,
    }))
  }

  /**
   * Reviews do dono para o select do modo manual (tela de edição): mais recentes primeiro,
   * até 100. 1 consulta. `rotulo` = "Título, dd/MM/yyyy, início do texto…" (texto puro;
   * o Edge escapa).
   */
  async reviewsParaEscolha(userId: number) {
    const rows = await db
      .from('reviews as rv')
      .join('registros as g', 'g.id', 'rv.registro_id')
      .join('videos as v', 'v.id', 'g.video_id')
      .where('g.user_id', userId)
      .orderBy('rv.created_at', 'desc')
      .orderBy('rv.id', 'desc')
      .limit(100)
      .select('rv.id', 'rv.texto', 'rv.created_at', 'v.titulo')
    return rows.map((r: { id: number; texto: string; created_at: Date; titulo: string }) => ({
      id: r.id,
      rotulo: rotuloReview(r.titulo, DateTime.fromJSDate(new Date(r.created_at)), r.texto),
    }))
  }

  // ---- Consultas (uma ou poucas por módulo) ---------------------------------

  /** Registros por dia dentro da janela da grade. 1 consulta. */
  async atividade(userId: number, hoje: DateTime) {
    const janela = janelaAtividade(hoje)
    const { rows } = await db.rawQuery(
      `select to_char(data_assistido, 'YYYY-MM-DD') as dia, count(*)::int as qtd
         from registros
        where user_id = ? and data_assistido between ? and ?
        group by data_assistido`,
      [userId, janela.inicio.toISODate(), janela.fim.toISODate()]
    )
    const contagens = new Map<string, number>(
      rows.map((r: { dia: string; qtd: number }) => [r.dia, r.qtd])
    )
    return gradeAtividade(contagens, hoje)
  }

  /**
   * Contagem e nota média de cada um dos últimos 12 meses (incluindo o atual). 1 consulta:
   * generate_series cria os 12 meses, então mês sem registro vem com 0 (e média null).
   */
  async porMes(userId: number, hoje: DateTime): Promise<Mes[]> {
    const atual = hoje.startOf('month')
    const { rows } = await db.rawQuery(
      `select to_char(m.mes, 'YYYY-MM') as mes, count(r.id)::int as qtd, avg(r.nota)::float as media
         from generate_series(?::date, ?::date, interval '1 month') as m(mes)
         left join registros r
           on r.user_id = ?
          and r.data_assistido >= m.mes
          and r.data_assistido < m.mes + interval '1 month'
        group by m.mes
        order by m.mes`,
      [atual.minus({ months: 11 }).toISODate(), atual.toISODate(), userId]
    )
    return rows.map((r: { mes: string; qtd: number; media: number | null }) => ({
      mes: r.mes,
      qtd: r.qtd,
      media: r.media === null ? null : Number(r.media),
    }))
  }

  /**
   * Estatísticas: 2 consultas. A primeira agrega números, duração e distribuição das
   * notas; a segunda (CTE) traz canal, categorias, dia da semana e os dias distintos.
   *
   * Tempo total = soma de videos.duracao_segundos POR REGISTRO (rewatch conta de novo).
   * É a duração dos vídeos registrados, não o tempo realmente visto. Vídeo sem duração
   * (o oEmbed não informa; hoje é o caso de todos os vídeos enviados) conta 0, e o módulo
   * diz quantos registros ficaram assim.
   */
  async estatisticas(userId: number, hoje: DateTime) {
    const {
      rows: [a],
    } = await db.rawQuery(
      `select count(*)::int as registros,
              count(distinct r.video_id)::int as videos,
              coalesce(sum(v.duracao_segundos), 0)::bigint as segundos,
              count(*) filter (where v.duracao_segundos is null)::int as sem_duracao,
              avg(r.nota)::float as media,
              count(*) filter (where r.nota = 1)::int as n1,
              count(*) filter (where r.nota = 2)::int as n2,
              count(*) filter (where r.nota = 3)::int as n3,
              count(*) filter (where r.nota = 4)::int as n4,
              count(*) filter (where r.nota = 5)::int as n5
         from registros r
         join videos v on v.id = r.video_id
        where r.user_id = ?`,
      [userId]
    )
    if (!a.registros) return null

    const {
      rows: [b],
    } = await db.rawQuery(
      `with r as (
         select g.data_assistido, v.canal_id, v.categoria_youtube
           from registros g
           join videos v on v.id = g.video_id
          where g.user_id = ?
       )
       select
         (select json_build_object('nome', c.nome, 'qtd', x.qtd)
            from (select canal_id, count(*)::int as qtd, max(data_assistido) as ultimo
                    from r where canal_id is not null
                   group by canal_id
                   order by qtd desc, ultimo desc, canal_id
                   limit 1) x
            join canais c on c.id = x.canal_id) as canal,
         (select coalesce(json_agg(json_build_object('categoria', categoria_youtube, 'qtd', qtd)), '[]')
            from (select categoria_youtube, count(*)::int as qtd
                    from r group by categoria_youtube) y) as categorias,
         (select json_build_object('dia', dia, 'qtd', qtd)
            from (select extract(isodow from data_assistido)::int as dia, count(*)::int as qtd
                    from r group by 1 order by 2 desc, 1 limit 1) z) as dia_semana,
         (select json_agg(distinct to_char(data_assistido, 'YYYY-MM-DD'))
            from r) as dias`,
      [userId]
    )

    const notas = [5, 4, 3, 2, 1].map((nota) => ({ nota, qtd: Number(a[`n${nota}`]) }))
    const maiorNota = Math.max(...notas.map((n) => n.qtd))

    // Categorias: o nome sai do mapa em JS (dois ids podem virar "Outras"), depois o top 3
    const somaCategorias = new Map<string, number>()
    for (const c of b.categorias as Array<{ categoria: string | null; qtd: number }>) {
      const nome = nomeCategoria(c.categoria)
      somaCategorias.set(nome, (somaCategorias.get(nome) ?? 0) + c.qtd)
    }
    const categorias = [...somaCategorias]
      .map(([nome, qtd]) => ({ nome, qtd }))
      .sort((x, y) => y.qtd - x.qtd || x.nome.localeCompare(y.nome, 'pt-BR'))
      .slice(0, 3)

    const segundos = Number(a.segundos)
    return {
      registros: a.registros as number,
      videos: a.videos as number,
      segundos,
      tempo: formatarTempoTotal(segundos),
      semDuracao: a.sem_duracao as number,
      media: a.media === null ? null : Number(a.media),
      notas: notas.map((n) => ({
        ...n,
        porcento: maiorNota ? Math.round((n.qtd / maiorNota) * 100) : 0,
      })),
      // canal só conta com 2 ou mais registros
      canal: b.canal && b.canal.qtd >= 2 ? (b.canal as { nome: string; qtd: number }) : null,
      categorias,
      sequencia: sequencias((b.dias as string[] | null) ?? [], hoje),
      diaSemana: b.dia_semana
        ? { nome: DIAS_SEMANA[b.dia_semana.dia - 1], qtd: b.dia_semana.qtd as number }
        : null,
    }
  }

  /** Vídeo com mais registros; desempate pelo registro mais recente. 1 consulta. */
  async maisVisto(userId: number) {
    const {
      rows: [v],
    } = await db.rawQuery(
      `select v.id, v.titulo, v.youtube_id, v.duracao_segundos, c.nome as canal,
              count(*)::int as vezes,
              to_char(min(r.data_assistido), 'YYYY-MM-DD') as primeira,
              to_char(max(r.data_assistido), 'YYYY-MM-DD') as ultima
         from registros r
         join videos v on v.id = r.video_id
         left join canais c on c.id = v.canal_id
        where r.user_id = ?
        group by v.id, c.nome
        order by vezes desc, max(r.data_assistido) desc, max(r.id) desc
        limit 1`,
      [userId]
    )
    if (!v) return null
    return {
      id: v.id as number,
      titulo: v.titulo as string,
      capa: capa(v.youtube_id),
      canal: (v.canal as string | null) ?? null,
      duracao: v.duracao_segundos === null ? null : formatarDuracaoVideo(v.duracao_segundos),
      vezes: v.vezes as number,
      primeira: mesAno(v.primeira),
      ultima: mesAno(v.ultima),
    }
  }

  /**
   * Review do dono com mais curtidas (curtidas_review) ou mais comentários (comentarios).
   * Só entra review com contagem >= 1; desempate pela mais recente. 1 consulta, LIMIT 1.
   * A tabela sai de um mapa fixo (nunca do texto recebido).
   */
  async reviewDestaque(
    userId: number,
    criterio: 'curtidas' | 'comentarios'
  ): Promise<DadosReviewDestaque> {
    const tabela = criterio === 'comentarios' ? 'comentarios' : 'curtidas_review'
    const {
      rows: [r],
    } = await db.rawQuery(
      `select rv.id, rv.texto, g.nota, v.id as video_id, v.titulo, v.youtube_id, x.qtd
         from reviews rv
         join registros g on g.id = rv.registro_id
         join videos v on v.id = g.video_id
         cross join lateral (select count(*)::int as qtd from ${tabela} t
                              where t.review_id = rv.id) x
        where g.user_id = ? and x.qtd >= 1
        order by x.qtd desc, rv.created_at desc, rv.id desc
        limit 1`,
      [userId]
    )
    return {
      criterio,
      review: r
        ? {
            id: r.id as number,
            texto: r.texto as string,
            nota: r.nota as number | null,
            videoId: r.video_id as number,
            titulo: r.titulo as string,
            capa: capa(r.youtube_id),
            qtd: r.qtd as number,
          }
        : null,
    }
  }

  /**
   * Review escolhida no modo manual, com as duas contagens. A posse está no WHERE
   * (g.user_id): review excluída ou de outra pessoa -> null (o chamador cai no automático).
   * 1 consulta.
   */
  async reviewEscolhida(userId: number, reviewId: number): Promise<DadosReviewDestaque | null> {
    if (idPositivo(reviewId) === null) return null
    const {
      rows: [r],
    } = await db.rawQuery(
      `select rv.id, rv.texto, g.nota, v.id as video_id, v.titulo, v.youtube_id,
              (select count(*)::int from curtidas_review c where c.review_id = rv.id) as curtidas,
              (select count(*)::int from comentarios c where c.review_id = rv.id) as comentarios
         from reviews rv
         join registros g on g.id = rv.registro_id
         join videos v on v.id = g.video_id
        where rv.id = ? and g.user_id = ?`,
      [reviewId, userId]
    )
    if (!r) return null
    return {
      criterio: 'manual',
      review: {
        id: r.id as number,
        texto: r.texto as string,
        nota: r.nota as number | null,
        videoId: r.video_id as number,
        titulo: r.titulo as string,
        capa: capa(r.youtube_id),
        qtd: r.curtidas as number,
        curtidas: r.curtidas as number,
        comentarios: r.comentarios as number,
      },
    }
  }
}

export interface DadosReviewDestaque {
  criterio: CriterioDestaque
  review: {
    id: number
    texto: string
    nota: number | null
    videoId: number
    titulo: string
    capa: string
    qtd: number
    curtidas?: number
    comentarios?: number
  } | null
}

/** "Título, dd/MM/yyyy, início do texto…" (texto em uma linha, cortado em ~50). */
export function rotuloReview(titulo: string, data: DateTime, textoReview: string) {
  const letras = Array.from(textoReview.replace(/\s+/g, ' ').trim())
  const inicio = letras.length > 50 ? `${letras.slice(0, 50).join('').trimEnd()}…` : letras.join('')
  return `${titulo}, ${data.toFormat('dd/MM/yyyy')}, ${inicio}`
}

/** "3 curtidas · 1 comentário" */
export function contagemReview(curtidas: number, comentarios: number) {
  return `${curtidas} ${curtidas === 1 ? 'curtida' : 'curtidas'} · ${comentarios} ${
    comentarios === 1 ? 'comentário' : 'comentários'
  }`
}

// ---- Funções puras (testadas sem banco) --------------------------------------

export const MESES = [
  'jan',
  'fev',
  'mar',
  'abr',
  'mai',
  'jun',
  'jul',
  'ago',
  'set',
  'out',
  'nov',
  'dez',
]
export const DIAS_SEMANA = ['segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado', 'domingo']

export interface Mes {
  /** 'YYYY-MM' */
  mes: string
  qtd: number
  media: number | null
}

function capa(youtubeId: string) {
  return `https://i.ytimg.com/vi/${youtubeId}/hqdefault.jpg`
}

/** '2026-03-14' ou '2026-03' -> 'mar/2026' */
export function mesAno(iso: string) {
  const [ano, mes] = iso.split('-')
  return `${MESES[Number(mes) - 1]}/${ano}`
}

/** Nível de cor da grade de atividade: 0 | 1 | 2 | 3 a 4 | 5+ */
export function nivel(qtd: number): 0 | 1 | 2 | 3 | 4 {
  if (qtd <= 0) return 0
  if (qtd === 1) return 1
  if (qtd === 2) return 2
  if (qtd <= 4) return 3
  return 4
}

/**
 * Sequências de dias consecutivos com registro. `datas` são dias ISO distintos (qualquer
 * ordem). A atual só conta se o último dia com registro é hoje ou ontem.
 */
export function sequencias(datas: string[], hoje: DateTime): { atual: number; maior: number } {
  const dias = [...new Set(datas)].sort()
  if (!dias.length) return { atual: 0, maior: 0 }

  let maior = 1
  let corrente = 1
  for (let i = 1; i < dias.length; i++) {
    const diff = DateTime.fromISO(dias[i]).diff(DateTime.fromISO(dias[i - 1]), 'days').days
    corrente = Math.round(diff) === 1 ? corrente + 1 : 1
    maior = Math.max(maior, corrente)
  }

  const ultimo = dias[dias.length - 1]
  const hojeIso = hoje.toISODate()
  const ontemIso = hoje.minus({ days: 1 }).toISODate()
  return { atual: ultimo === hojeIso || ultimo === ontemIso ? corrente : 0, maior }
}

/**
 * Tempo total: menos de 1 h em minutos ("45 min"), até 72 h em horas ("38 h"),
 * acima disso em dias e horas ("9 d 4 h").
 */
export function formatarTempoTotal(segundos: number) {
  const minutos = Math.floor(segundos / 60)
  if (minutos < 60) return `${minutos} min`
  const horas = Math.floor(minutos / 60)
  if (horas < 72) return `${horas} h`
  const d = Math.floor(horas / 24)
  const h = horas % 24
  return h ? `${d} d ${h} h` : `${d} d`
}

/** Duração de um vídeo: "7:54" ou "1:02:03". */
export function formatarDuracaoVideo(segundos: number) {
  const h = Math.floor(segundos / 3600)
  const m = Math.floor((segundos % 3600) / 60)
  const s = segundos % 60
  const ss = String(s).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`
}

// ---- Grade de atividade ------------------------------------------------------

const CELULA = 12
const PASSO = 15 // célula 12 + gap 3
const SEMANAS = 53
const MARGEM_ESQUERDA = 30 // rótulos "seg", "qua", "sex"
const MARGEM_TOPO = 18 // rótulos dos meses

/**
 * Janela da grade: 53 colunas (semanas começando na segunda), a última com hoje.
 * Os dias anteriores a "12 meses atrás" não entram (nem na grade, nem nas contagens).
 */
export function janelaAtividade(hoje: DateTime) {
  const fim = hoje.startOf('day')
  const inicioGrade = fim.startOf('week').minus({ weeks: SEMANAS - 1 })
  const dozeMeses = fim.minus({ months: 12 }).plus({ days: 1 })
  const inicio = dozeMeses > inicioGrade ? dozeMeses : inicioGrade
  return { inicioGrade, inicio, fim }
}

export function gradeAtividade(contagens: Map<string, number>, hoje: DateTime) {
  const { inicioGrade, inicio, fim } = janelaAtividade(hoje)
  const celulas: Array<{ x: number; y: number; nivel: number; titulo: string }> = []
  const meses: Array<{ x: number; texto: string }> = []
  let total = 0
  let diaMaisAtivo: { data: string; qtd: number } | null = null

  for (let dia = inicio; dia <= fim; dia = dia.plus({ days: 1 })) {
    const iso = dia.toISODate()!
    const qtd = contagens.get(iso) ?? 0
    const coluna = Math.floor(dia.diff(inicioGrade, 'days').days / 7 + 1e-9)
    const linhaDia = dia.weekday - 1
    const x = MARGEM_ESQUERDA + coluna * PASSO
    const data = dia.toFormat('dd/MM/yyyy')

    celulas.push({
      x,
      y: MARGEM_TOPO + linhaDia * PASSO,
      nivel: nivel(qtd),
      titulo:
        qtd === 0
          ? `Nenhum vídeo em ${data}`
          : `${qtd} ${qtd === 1 ? 'vídeo' : 'vídeos'} em ${data}`,
    })

    // rótulo do mês na coluna do dia 1 (ou na primeira coluna da janela)
    if (dia.day === 1 || +dia === +inicio) {
      const anterior = meses[meses.length - 1]
      if (!anterior || x - anterior.x >= 30) meses.push({ x, texto: MESES[dia.month - 1] })
      else if (dia.day === 1) meses[meses.length - 1] = { x, texto: MESES[dia.month - 1] }
    }

    total += qtd
    // dia mais ativo: maior contagem; empate -> o mais recente
    if (qtd > 0 && (!diaMaisAtivo || qtd >= diaMaisAtivo.qtd)) diaMaisAtivo = { data, qtd }
  }

  return {
    largura: MARGEM_ESQUERDA + SEMANAS * PASSO - (PASSO - CELULA),
    altura: MARGEM_TOPO + 7 * PASSO - (PASSO - CELULA),
    celula: CELULA,
    celulas,
    meses,
    diasSemana: [
      { y: MARGEM_TOPO + 0 * PASSO + 10, texto: 'seg' },
      { y: MARGEM_TOPO + 2 * PASSO + 10, texto: 'qua' },
      { y: MARGEM_TOPO + 4 * PASSO + 10, texto: 'sex' },
    ],
    total,
    diaMaisAtivo,
    inicio: inicio.toFormat('dd/MM/yyyy'),
    fim: fim.toFormat('dd/MM/yyyy'),
  }
}

/** Cores dos níveis 0 a 4 (paleta do projeto). */
export const CORES_NIVEL = ['#EADFEC', '#E9A9C0', '#D6336C', '#9A2050', '#5A1535']

// ---- Gráficos ----------------------------------------------------------------

interface DadosGrafico {
  grafico: ResultadoLinha
  meses: Array<{ rotulo: string; completo: string; valor: number | null; texto: string }>
  vazio: boolean
  destaque: { texto: string; mes: string } | null
}

function montarGrafico(
  meses: Mes[],
  valor: (m: Mes) => number | null,
  formatar: (v: number) => string,
  opcoes: { yMin?: number; yMax?: number }
): DadosGrafico {
  const linhas = meses.map((m) => {
    const v = valor(m)
    return {
      rotulo: MESES[Number(m.mes.slice(5, 7)) - 1],
      completo: mesAno(m.mes),
      valor: v,
      texto: v === null ? 'sem nota' : formatar(v),
    }
  })
  const grafico = linha(
    linhas.map((l) => ({ rotulo: l.rotulo, valor: l.valor })),
    opcoes
  )
  // maior valor: o mês mais recente entre os empatados
  let destaque: DadosGrafico['destaque'] = null
  let maior = -Infinity
  for (const l of linhas) {
    if (l.valor !== null && l.valor >= maior) {
      maior = l.valor
      destaque = { texto: l.texto, mes: l.completo }
    }
  }
  return { grafico, meses: linhas, vazio: false, destaque }
}

export function graficoVideos(meses: Mes[]) {
  const dados = montarGrafico(meses, (m) => m.qtd, String, {})
  dados.vazio = meses.every((m) => m.qtd === 0)
  return dados
}

export function graficoNota(meses: Mes[]) {
  const dados = montarGrafico(
    meses,
    (m) => (m.media === null ? null : Math.round(m.media * 10) / 10),
    (v) => v.toFixed(1).replace('.', ','),
    { yMin: 1, yMax: 5 }
  )
  dados.vazio = meses.every((m) => m.media === null)
  return dados
}
