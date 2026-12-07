import { appUrl } from '#config/app'

/** Transforma um caminho ("/v/1") em URL absoluta com o APP_URL (o WhatsApp ignora caminho relativo). */
export function urlAbsoluta(caminho: string): string {
  if (/^https?:\/\//i.test(caminho)) return caminho
  return `${appUrl.replace(/\/+$/, '')}/${caminho.replace(/^\/+/, '')}`
}

/** Uma linha só (sem quebras), com no máximo `max` caracteres; corta com reticências. */
export function resumir(texto: string, max = 160): string {
  const limpo = texto.replace(/\s+/g, ' ').trim()
  return limpo.length <= max ? limpo : `${limpo.slice(0, max - 1).trimEnd()}…`
}

export interface Og {
  titulo?: string
  descricao?: string
  imagem?: string
  url?: string
  tipo?: string
}

export const OG_PADRAO = {
  titulo: 'videoboxd',
  descricao: 'Registre, avalie e comente os vídeos que você assiste.',
  imagem: '/og-padrao.png',
  tipo: 'website',
} as const

/** Junta o og recebido com o padrão do site; url e imagem sempre absolutas. */
export function resolverOg(og: Og | undefined, caminhoAtual: string) {
  const titulo = og?.titulo || OG_PADRAO.titulo
  const descricao = resumir(og?.descricao || OG_PADRAO.descricao)
  return {
    titulo,
    descricao,
    imagem: urlAbsoluta(og?.imagem || OG_PADRAO.imagem),
    url: urlAbsoluta(og?.url || caminhoAtual),
    tipo: og?.tipo || OG_PADRAO.tipo,
  }
}
