import { linha, maximoBonito } from '#services/grafico_service'
import PerfilModulosService, {
  formatarTempoTotal,
  gradeAtividade,
  janelaAtividade,
  MODULOS,
  nivel,
  PADRAO,
  rotuloReview,
  sequencias,
  validarUrlImagem,
} from '#services/perfil_modulos_service'
import { nomeCategoria } from '#services/categorias_youtube'
import { test } from '@japa/runner'
import { DateTime } from 'luxon'

const service = new PerfilModulosService()
const HOJE = DateTime.fromISO('2026-12-07') // uma segunda-feira

test.group('Perfil modular: normalizar (sem HTTP)', () => {
  test('lista válida passa e a ordem é preservada', ({ assert }) => {
    const resultado = service.normalizar([
      { tipo: 'mais_visto' },
      { tipo: 'atividade' },
      { tipo: 'review_destaque', criterio: 'comentarios' },
      { tipo: 'grafico_nota' },
    ])
    assert.deepEqual(resultado, {
      ok: true,
      modulos: [
        { tipo: 'mais_visto' },
        { tipo: 'atividade' },
        { tipo: 'review_destaque', criterio: 'comentarios' },
        { tipo: 'grafico_nota' },
      ],
    })
  })

  test('tipo desconhecido é erro na posição dele', ({ assert }) => {
    const resultado = service.normalizar([{ tipo: 'atividade' }, { tipo: 'jogo_da_velha' }])
    assert.isFalse(resultado.ok)
    if (resultado.ok) return
    assert.deepEqual(resultado.erros, [
      { posicao: 1, campo: 'tipo', mensagem: 'Tipo de módulo desconhecido.' },
    ])
  })

  test('máximo por tipo: o segundo do mesmo tipo é erro', ({ assert }) => {
    const resultado = service.normalizar([
      { tipo: 'atividade' },
      { tipo: 'estatisticas' },
      { tipo: 'atividade' },
    ])
    assert.isFalse(resultado.ok)
    if (resultado.ok) return
    assert.deepEqual(resultado.erros, [
      { posicao: 2, campo: 'tipo', mensagem: 'Atividade pode aparecer no máximo 1 vez.' },
    ])
  })

  test('máximo total de 8 módulos', ({ assert }) => {
    const nove = Array.from({ length: 9 }, () => ({ tipo: 'atividade' }))
    const resultado = service.normalizar(nove)
    assert.isFalse(resultado.ok)
    if (resultado.ok) return
    assert.deepInclude(resultado.erros, {
      posicao: null,
      campo: null,
      mensagem: 'O perfil tem no máximo 8 módulos. Remova 1.',
    })
  })

  test('campo fora da lista do tipo é descartado', ({ assert }) => {
    const resultado = service.normalizar([
      { tipo: 'atividade', criterio: 'curtidas', __proto__x: 1, html: '<b>' },
      { tipo: 'review_destaque', criterio: ' curtidas ', extra: 'x' },
    ])
    assert.deepEqual(resultado, {
      ok: true,
      modulos: [{ tipo: 'atividade' }, { tipo: 'review_destaque', criterio: 'curtidas' }],
    })
  })

  test('critério: ausente vira curtidas; inválido é erro no campo', ({ assert }) => {
    assert.deepEqual(service.normalizar([{ tipo: 'review_destaque' }]), {
      ok: true,
      modulos: [{ tipo: 'review_destaque', criterio: 'curtidas' }],
    })
    const resultado = service.normalizar([{ tipo: 'review_destaque', criterio: 'views' }])
    assert.isFalse(resultado.ok)
    if (resultado.ok) return
    assert.deepEqual(resultado.erros, [
      { posicao: 0, campo: 'criterio', mensagem: 'Escolha curtidas ou comentários.' },
    ])
  })

  test('não lista e lista vazia', ({ assert }) => {
    assert.isFalse(service.normalizar('atividade').ok)
    assert.deepEqual(service.normalizar([]), { ok: true, modulos: [] })
  })
})

test.group('Perfil modular: configDoUsuario (leitura)', () => {
  test('NULL devolve o padrão', ({ assert }) => {
    const modulos = service.configDoUsuario({ perfilConfig: null })
    assert.deepEqual(
      modulos.map((m) => m.tipo),
      [...PADRAO]
    )
    assert.equal(modulos.find((m) => m.tipo === 'review_destaque')!.criterio, 'curtidas')
  })

  test('tipo desconhecido salvo (versão futura) é ignorado sem quebrar', ({ assert }) => {
    const modulos = service.configDoUsuario({
      perfilConfig: {
        versao: 2,
        modulos: [{ tipo: 'enquete', pergunta: '?' }, { tipo: 'mais_visto' }, 'lixo', null],
      },
    })
    assert.deepEqual(modulos, [{ tipo: 'mais_visto' }])
  })

  test('formato estranho ou nada válido -> padrão; excedentes são cortados', ({ assert }) => {
    assert.deepEqual(
      service.configDoUsuario({ perfilConfig: { modulos: [{ tipo: 'x' }] } }).map((m) => m.tipo),
      [...PADRAO]
    )
    assert.deepEqual(
      service.configDoUsuario({ perfilConfig: 'texto' }).map((m) => m.tipo),
      [...PADRAO]
    )
    assert.deepEqual(
      service.configDoUsuario({
        perfilConfig: { versao: 1, modulos: [{ tipo: 'atividade' }, { tipo: 'atividade' }] },
      }),
      [{ tipo: 'atividade' }]
    )
  })
})

test.group('Perfil modular: funções puras', () => {
  test('nivel() nos limites', ({ assert }) => {
    assert.deepEqual(
      [0, 1, 2, 3, 4, 5, 6].map((n) => nivel(n)),
      [0, 1, 2, 3, 3, 4, 4]
    )
  })

  test('sequencias(): atual conta ontem', ({ assert }) => {
    assert.deepEqual(sequencias(['2026-12-04', '2026-12-05', '2026-12-06'], HOJE), {
      atual: 3,
      maior: 3,
    })
  })

  test('sequencias(): atual não conta anteontem', ({ assert }) => {
    assert.deepEqual(sequencias(['2026-12-04', '2026-12-05'], HOJE), { atual: 0, maior: 2 })
  })

  test('sequencias(): maior sequência no meio do histórico, fora de ordem', ({ assert }) => {
    const datas = [
      '2026-12-07',
      '2026-03-02',
      '2026-03-01',
      '2026-03-03',
      '2026-03-04',
      '2026-06-10',
    ]
    assert.deepEqual(sequencias(datas, HOJE), { atual: 1, maior: 4 })
  })

  test('sequencias(): sem datas', ({ assert }) => {
    assert.deepEqual(sequencias([], HOJE), { atual: 0, maior: 0 })
  })

  test('linha(): null quebra a linha (lacuna), não vira zero', ({ assert }) => {
    const g = linha([
      { rotulo: 'jan', valor: 2 },
      { rotulo: 'fev', valor: 4 },
      { rotulo: 'mar', valor: null },
      { rotulo: 'abr', valor: 3 },
      { rotulo: 'mai', valor: 1 },
    ])
    assert.lengthOf(g.pontos, 4)
    assert.lengthOf(g.segmentos, 2)
    assert.match(g.segmentos[0], /^M[\d.]+ [\d.]+ L[\d.]+ [\d.]+$/)
    assert.notInclude(
      g.pontos.map((p) => p.rotulo),
      'mar'
    )
    assert.lengthOf(g.rotulosX, 5)
  })

  test('linha(): eixo y bonito e ticks', ({ assert }) => {
    assert.deepEqual(
      [0, 3, 5, 6, 10, 11, 21, 51, 101, 499].map(maximoBonito),
      [5, 5, 5, 10, 10, 20, 50, 100, 200, 500]
    )
    const g = linha([
      { rotulo: 'jan', valor: 7 },
      { rotulo: 'fev', valor: 3 },
    ])
    assert.equal(g.yMax, 10)
    assert.deepEqual(
      g.ticksY.map((t) => t.valor),
      [0, 2, 4, 6, 8, 10]
    )
    assert.equal(g.maior, 7)
    // o ponto de valor máximo do eixo fica no topo da área
    const topo = linha([
      { rotulo: 'x', valor: 10 },
      { rotulo: 'y', valor: 0 },
    ])
    assert.equal(topo.pontos[0].y, topo.area.y0)
    assert.equal(topo.pontos[1].y, topo.area.y1)
  })

  test('linha(): eixo fixo de 1 a 5 (nota)', ({ assert }) => {
    const g = linha([{ rotulo: 'jan', valor: 5 }], { yMin: 1, yMax: 5 })
    assert.deepEqual(
      g.ticksY.map((t) => t.valor),
      [1, 2, 3, 4, 5]
    )
    assert.equal(g.pontos[0].y, g.area.y0)
  })

  test('linha(): um ponto só fica no meio e não gera path', ({ assert }) => {
    const g = linha([{ rotulo: 'jan', valor: 3 }])
    assert.lengthOf(g.pontos, 1)
    assert.lengthOf(g.segmentos, 0)
    assert.equal(g.pontos[0].x, (g.area.x0 + g.area.x1) / 2)
  })

  test('linha(): todos zero fica na base, eixo até 5', ({ assert }) => {
    const g = linha(Array.from({ length: 12 }, (_, i) => ({ rotulo: String(i), valor: 0 })))
    assert.equal(g.yMax, 5)
    assert.isTrue(g.pontos.every((p) => p.y === g.area.y1))
    assert.lengthOf(g.segmentos, 1)
  })

  test('formatarTempoTotal()', ({ assert }) => {
    assert.equal(formatarTempoTotal(0), '0 min')
    assert.equal(formatarTempoTotal(45 * 60), '45 min')
    assert.equal(formatarTempoTotal(38 * 3600 + 59 * 60), '38 h')
    assert.equal(formatarTempoTotal(220 * 3600), '9 d 4 h')
    assert.equal(formatarTempoTotal(72 * 3600), '3 d')
  })

  test('nomeCategoria(): texto, id do YouTube, id desconhecido e vazio', ({ assert }) => {
    assert.equal(nomeCategoria('Educação'), 'Educação')
    assert.equal(nomeCategoria('27'), 'Educação')
    assert.equal(nomeCategoria('9999'), 'Outras')
    assert.equal(nomeCategoria(null), 'Sem categoria')
  })

  test('grade de atividade: 53 semanas começando na segunda, até hoje', ({ assert }) => {
    const janela = janelaAtividade(HOJE)
    assert.equal(janela.inicioGrade.weekday, 1)
    assert.equal(janela.fim.toISODate(), '2026-12-07')
    // janela cortada em 12 meses: começa em 08/12/2025
    assert.equal(janela.inicio.toISODate(), '2025-12-08')

    const grade = gradeAtividade(
      new Map([
        ['2026-12-07', 3],
        ['2026-03-14', 6],
        ['2025-01-01', 9], // fora da janela: não conta
      ]),
      HOJE
    )
    assert.equal(grade.total, 9)
    assert.deepEqual(grade.diaMaisAtivo, { data: '14/03/2026', qtd: 6 })
    const ultima = grade.celulas[grade.celulas.length - 1]
    assert.equal(ultima.titulo, '3 vídeos em 07/12/2026')
    assert.equal(ultima.nivel, 3)
    // última célula na última coluna (53ª), linha da segunda-feira
    assert.equal(ultima.x, 30 + 52 * 15)
    assert.equal(ultima.y, 18)
    assert.include(
      grade.celulas.map((c) => c.titulo),
      'Nenhum vídeo em 01/01/2026'
    )
  })
})

test.group('Perfil modular: citação e GIF (sem HTTP)', () => {
  test('citação: vazia e 201 caracteres rejeitam, 200 passa (após trim)', ({ assert }) => {
    for (const texto of ['', '   ', 'a'.repeat(201)]) {
      assert.isFalse(service.normalizar([{ tipo: 'citacao', texto }]).ok, `"${texto.length}"`)
    }
    assert.deepEqual(service.normalizar([{ tipo: 'citacao', texto: `  ${'a'.repeat(200)}  ` }]), {
      ok: true,
      modulos: [{ tipo: 'citacao', texto: 'a'.repeat(200) }],
    })
    const fonteLonga = service.normalizar([{ tipo: 'citacao', texto: 'oi', fonte: 'f'.repeat(61) }])
    assert.isFalse(fonteLonga.ok)
    assert.deepEqual(service.normalizar([{ tipo: 'citacao', texto: 'oi', fonte: ' Ana ' }]), {
      ok: true,
      modulos: [{ tipo: 'citacao', texto: 'oi', fonte: 'Ana' }],
    })
  })

  test('citação e GIF: no máximo 2 de cada', ({ assert }) => {
    const tres = service.normalizar([
      { tipo: 'citacao', texto: 'a' },
      { tipo: 'citacao', texto: 'b' },
      { tipo: 'citacao', texto: 'c' },
    ])
    assert.isFalse(tres.ok)
    if (tres.ok) return
    assert.deepEqual(tres.erros, [
      { posicao: 2, campo: 'tipo', mensagem: 'Citação pode aparecer no máximo 2 vezes.' },
    ])
  })

  test('validarUrlImagem: aceita imagens em https e Giphy/Tenor/Imgur sem extensão', ({
    assert,
  }) => {
    const aceitas = [
      'https://exemplo.com/gato.gif',
      'https://exemplo.com.br/a/b/foto.WEBP',
      'https://cdn.exemplo.com/x.png?v=2',
      'https://exemplo.com/foto.jpg',
      'https://exemplo.com/foto.jpeg',
      'https://exemplo.com:443/foto.jpeg',
      'https://giphy.com/gifs/gato-pulando-abc123',
      'https://media.giphy.com/media/abc123/giphy',
      'https://media2.giphy.com/media/abc123/giphy',
      'https://tenor.com/view/gato-123',
      'https://media1.tenor.com/m/abc/gato',
      'https://c.tenor.com/abc/gato',
      'https://i.imgur.com/abc123',
    ]
    for (const url of aceitas) assert.isTrue(validarUrlImagem(url).ok, url)
  })

  test('validarUrlImagem: rejeita o que não é seguro ou não é imagem', ({ assert }) => {
    const recusadas: Array<[string, string]> = [
      ['http://exemplo.com/gato.gif', 'https://'],
      ['javascript:alert(1)//x.gif', 'https://'],
      ['data:image/gif;base64,R0lGODlhAQABAAAAACw=', 'https://'],
      ['https://127.0.0.1/gato.gif', 'IP'],
      ['https://[::1]/gato.gif', 'IP'],
      ['https://localhost/gato.gif', 'IP'],
      ['https://impressora.local/gato.gif', 'IP'],
      ['https://servico.internal/gato.gif', 'IP'],
      ['https://ana:segredo@exemplo.com/gato.gif', 'usuário e a senha'],
      ['https://exemplo.com:8080/gato.gif', 'porta'],
      [`https://exemplo.com/${'a'.repeat(477)}.gif`, '500 caracteres'],
      ['https://exemplo.com/desenho.svg', 'Giphy, Tenor ou Imgur'],
      ['https://exemplo.com/pagina.html', 'Giphy, Tenor ou Imgur'],
      ['https://giphy.com/truque.svg', 'Giphy, Tenor ou Imgur'],
      ['https://exemplo.com/gato', 'Giphy, Tenor ou Imgur'],
      ['', 'Cole o link'],
    ]
    for (const [url, trecho] of recusadas) {
      const resultado = validarUrlImagem(url)
      assert.isFalse(resultado.ok, url)
      if (!resultado.ok) assert.include(resultado.erro, trecho, url)
    }
    // 501 caracteres exatos (o de cima)
    assert.lengthOf(`https://exemplo.com/${'a'.repeat(477)}.gif`, 501)
  })

  test('GIF malicioso salvo à mão no banco é descartado na leitura', ({ assert }) => {
    const modulos = service.configDoUsuario({
      perfilConfig: {
        versao: 1,
        modulos: [
          { tipo: 'gif', url: 'javascript:alert(1)' },
          { tipo: 'gif', url: 'https://10.0.0.1/x.gif' },
          { tipo: 'gif', url: 'https://exemplo.com/ok.gif', alt: 'ok', onerror: 'x' },
        ],
      },
    })
    assert.deepEqual(modulos, [{ tipo: 'gif', url: 'https://exemplo.com/ok.gif', alt: 'ok' }])
  })
})

test.group('Perfil modular: citação em linha própria e destaque manual (sem HTTP)', () => {
  test('citação é largura cheia no registry e continua com no máximo 2', ({ assert }) => {
    assert.equal(MODULOS.citacao.largura, 'cheia')
    assert.equal(MODULOS.citacao.maximo, 2)
  })

  test('review_destaque manual: reviewId inteiro positivo é obrigatório', ({ assert }) => {
    assert.deepEqual(
      service.normalizar([{ tipo: 'review_destaque', criterio: 'manual', reviewId: ' 12 ' }]),
      { ok: true, modulos: [{ tipo: 'review_destaque', criterio: 'manual', reviewId: 12 }] }
    )
    for (const reviewId of [undefined, '', '0', '-3', '1.5', 'abc', '99999999999', 0, 2.5]) {
      const resultado = service.normalizar([
        { tipo: 'atividade' },
        { tipo: 'review_destaque', criterio: 'manual', reviewId },
      ])
      assert.deepEqual(
        resultado,
        {
          ok: false,
          erros: [{ posicao: 1, campo: 'reviewId', mensagem: 'Escolha uma das suas reviews.' }],
        },
        String(reviewId)
      )
    }
  })

  test('reviewId junto com curtidas ou comentários é descartado', ({ assert }) => {
    assert.deepEqual(
      service.normalizar([{ tipo: 'review_destaque', criterio: 'curtidas', reviewId: '7' }]),
      { ok: true, modulos: [{ tipo: 'review_destaque', criterio: 'curtidas' }] }
    )
    assert.deepEqual(
      service.normalizar([{ tipo: 'review_destaque', criterio: 'comentarios', reviewId: 7 }]),
      { ok: true, modulos: [{ tipo: 'review_destaque', criterio: 'comentarios' }] }
    )
  })

  test('leitura: formato antigo sem reviewId continua; manual sem id é ignorado', ({ assert }) => {
    assert.deepEqual(
      service.lerConfig({
        versao: 1,
        modulos: [{ tipo: 'review_destaque', criterio: 'comentarios' }, { tipo: 'atividade' }],
      }),
      [{ tipo: 'review_destaque', criterio: 'comentarios' }, { tipo: 'atividade' }]
    )
    assert.deepEqual(
      service.lerConfig({
        versao: 1,
        modulos: [
          { tipo: 'review_destaque', criterio: 'manual', reviewId: 5 },
          { tipo: 'mais_visto' },
        ],
      }),
      [{ tipo: 'review_destaque', criterio: 'manual', reviewId: 5 }, { tipo: 'mais_visto' }]
    )
    assert.deepEqual(
      service.lerConfig({
        versao: 1,
        modulos: [{ tipo: 'review_destaque', criterio: 'manual' }, { tipo: 'mais_visto' }],
      }),
      [{ tipo: 'mais_visto' }]
    )
  })

  test('rotuloReview: título, data e começo do texto em ~50 caracteres', ({ assert }) => {
    const data = DateTime.fromISO('2026-03-04')
    assert.equal(rotuloReview('Vídeo', data, 'Curta.'), 'Vídeo, 04/03/2026, Curta.')
    assert.equal(
      rotuloReview('Vídeo', data, `${'a'.repeat(30)}\n\n${'b'.repeat(40)}`),
      `Vídeo, 04/03/2026, ${'a'.repeat(30)} ${'b'.repeat(19)}…`
    )
  })
})
