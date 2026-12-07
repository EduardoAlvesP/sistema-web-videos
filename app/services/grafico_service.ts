/**
 * Gráfico de linha em SVG gerado no servidor (perfil modular). Sem biblioteca: `linha()` é
 * uma função PURA que devolve tudo que o template precisa (coordenadas, segmentos do path,
 * ticks do eixo y e rótulos do eixo x); o template só desenha.
 *
 * Ponto com valor `null` QUEBRA a linha (lacuna): o segmento termina antes dele e outro
 * começa depois. Nunca vira zero.
 */

export interface PontoEntrada {
  /** Rótulo do eixo x ("jan", "fev"...) */
  rotulo: string
  valor: number | null
}

export interface OpcoesLinha {
  largura?: number
  altura?: number
  margem?: { topo: number; direita: number; baixo: number; esquerda: number }
  /** Eixo y fixo (ex.: nota de 1 a 5). Sem isso: de 0 até o máximo "bonito". */
  yMin?: number
  yMax?: number
  /** Passo dos ticks quando o eixo é fixo (padrão 1). */
  passo?: number
}

export interface PontoSvg {
  x: number
  y: number
  valor: number
  rotulo: string
}

export interface ResultadoLinha {
  largura: number
  altura: number
  /** Área útil do gráfico (para a grade). */
  area: { x0: number; x1: number; y0: number; y1: number }
  /** Só os pontos com valor (os null não têm coordenada). */
  pontos: PontoSvg[]
  /** Um `d` de <path> por trecho contínuo. Trecho de um ponto só não gera path. */
  segmentos: string[]
  ticksY: Array<{ valor: number; y: number; rotulo: string }>
  rotulosX: Array<{ x: number; texto: string }>
  /** Maior valor dos dados (null se todos forem null). */
  maior: number | null
  yMin: number
  yMax: number
}

const ESCALA = [1, 2, 5]

/**
 * Máximo "bonito" do eixo y: o menor de 5, 10, 20, 50, 100, 200, 500... que seja >= valor.
 * Zero, negativo ou nada -> 5.
 */
export function maximoBonito(valor: number): number {
  if (!(valor > 5)) return 5
  for (let potencia = 10; ; potencia *= 10) {
    for (const base of ESCALA) {
      if (base * potencia >= valor) return base * potencia
    }
  }
}

/** Número com no máximo 1 casa, vírgula decimal (pt-BR). */
function formatarTick(valor: number) {
  return Number.isInteger(valor) ? String(valor) : valor.toFixed(1).replace('.', ',')
}

export function linha(entrada: PontoEntrada[], opcoes: OpcoesLinha = {}): ResultadoLinha {
  const largura = opcoes.largura ?? 640
  const altura = opcoes.altura ?? 220
  const margem = opcoes.margem ?? { topo: 14, direita: 16, baixo: 30, esquerda: 40 }
  const area = {
    x0: margem.esquerda,
    x1: largura - margem.direita,
    y0: margem.topo,
    y1: altura - margem.baixo,
  }

  const valores = entrada.map((p) => p.valor).filter((v): v is number => v !== null)
  const maior = valores.length ? Math.max(...valores) : null

  const fixo = opcoes.yMin !== undefined && opcoes.yMax !== undefined
  const yMin = fixo ? opcoes.yMin! : 0
  const yMax = fixo ? opcoes.yMax! : maximoBonito(maior ?? 0)
  const passo = fixo ? (opcoes.passo ?? 1) : yMax / 5

  const xDe = (i: number) =>
    entrada.length <= 1
      ? (area.x0 + area.x1) / 2
      : area.x0 + (i * (area.x1 - area.x0)) / (entrada.length - 1)
  const yDe = (v: number) => area.y1 - ((v - yMin) * (area.y1 - area.y0)) / (yMax - yMin)
  const arredondar = (n: number) => Math.round(n * 10) / 10

  const pontos: PontoSvg[] = []
  const segmentos: string[] = []
  let trecho: PontoSvg[] = []
  const fecharTrecho = () => {
    if (trecho.length >= 2) {
      segmentos.push(trecho.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x} ${p.y}`).join(' '))
    }
    trecho = []
  }

  entrada.forEach((p, i) => {
    if (p.valor === null) {
      fecharTrecho()
      return
    }
    const ponto = {
      x: arredondar(xDe(i)),
      y: arredondar(yDe(p.valor)),
      valor: p.valor,
      rotulo: p.rotulo,
    }
    pontos.push(ponto)
    trecho.push(ponto)
  })
  fecharTrecho()

  const ticksY: ResultadoLinha['ticksY'] = []
  for (let v = yMin; v <= yMax + 1e-9; v += passo) {
    const valor = Math.round(v * 1000) / 1000
    ticksY.push({ valor, y: arredondar(yDe(valor)), rotulo: formatarTick(valor) })
  }

  const rotulosX = entrada.map((p, i) => ({ x: arredondar(xDe(i)), texto: p.rotulo }))

  return { largura, altura, area, pontos, segmentos, ticksY, rotulosX, maior, yMin, yMax }
}
