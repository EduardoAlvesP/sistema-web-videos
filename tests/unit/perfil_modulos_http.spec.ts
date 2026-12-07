import Canal from '#models/canal'
import Registro from '#models/registro'
import Review from '#models/review'
import User from '#models/user'
import Video from '#models/video'
import PerfilModulosService from '#services/perfil_modulos_service'
import { test } from '@japa/runner'
import type { ApiClient } from '@japa/api-client'
import testUtils from '@adonisjs/core/services/test_utils'
import db from '@adonisjs/lucid/services/db'
import emitter from '@adonisjs/core/services/emitter'
import { DateTime } from 'luxon'

async function criarCenario() {
  const dono = await User.create({
    nome: 'Ana Módulos',
    email: 'ana@m.com',
    password: 'senha12345',
  })
  const visita = await User.create({ nome: 'Bia', email: 'bia@m.com', password: 'senha12345' })
  const canal = await Canal.create({ youtubeId: '@CanalMod', nome: 'Canal Mod' })
  const v1 = await Video.create({
    youtubeId: 'modulos0001',
    titulo: 'Vídeo Longo',
    canalId: canal.id,
    publicadoPor: dono.id,
    duracaoSegundos: 30 * 3600,
    categoriaYoutube: 'Educação',
  })
  const v2 = await Video.create({
    youtubeId: 'modulos0002',
    titulo: 'Vídeo Curto',
    canalId: canal.id,
    publicadoPor: dono.id,
    duracaoSegundos: 20 * 3600,
  })
  return { dono, visita, canal, v1, v2 }
}

function registrar(userId: number, videoId: number, diasAtras: number, nota: number | null) {
  return Registro.create({
    userId,
    videoId,
    nota,
    dataAssistido: DateTime.now().minus({ days: diasAtras }).startOf('day'),
  })
}

/** HTML de um módulo do perfil (da <section data-modulo-tipo> até o fim dela). */
function secao(html: string, tipo: string) {
  const inicio = html.indexOf(`data-modulo-tipo="${tipo}"`)
  if (inicio === -1) return null
  return html.slice(inicio, html.indexOf('</section>', inicio))
}

function tiposNaPagina(html: string) {
  return [...html.matchAll(/data-modulo-tipo="([a-z_]+)"/g)].map((m) => m[1])
}

/** Corpo do formulário como o navegador envia: modulos[0][tipo]=..., modulos[0][criterio]=... */
function corpo(modulos: Array<Record<string, string>>, extra: Record<string, unknown> = {}) {
  const campos: Record<string, unknown> = { ...extra }
  modulos.forEach((modulo, i) => {
    for (const [campo, valor] of Object.entries(modulo)) campos[`modulos[${i}][${campo}]`] = valor
  })
  return campos
}

/** HTML do perfil `id` visto por `quem`. */
async function paginaDoPerfil(client: ApiClient, id: number, quem: User) {
  const resposta = await client.get(`/u/${id}`).loginAs(quem)
  return resposta.text()
}

async function salvarConfig(user: User, modulos: Array<Record<string, string>>) {
  user.perfilConfig = { versao: 1, modulos }
  await user.save()
}

const TODOS_DE_DADOS: Array<Record<string, string>> = [
  { tipo: 'atividade' },
  { tipo: 'grafico_videos' },
  { tipo: 'grafico_nota' },
  { tipo: 'estatisticas' },
  { tipo: 'mais_visto' },
  { tipo: 'review_destaque', criterio: 'curtidas' },
]

test.group('Perfil modular: perfil', (group) => {
  group.setup(() => testUtils.httpServer().start())
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('sem config mostra o padrão, na ordem', async ({ client, assert }) => {
    const { dono } = await criarCenario()
    const resposta = await client.get(`/u/${dono.id}`).loginAs(dono)
    resposta.assertStatus(200)
    assert.deepEqual(tiposNaPagina(resposta.text()), [
      'atividade',
      'estatisticas',
      'mais_visto',
      'review_destaque',
    ])
  })

  test('com config mostra os módulos escolhidos, na ordem da config', async ({
    client,
    assert,
  }) => {
    const { dono, visita } = await criarCenario()
    await salvarConfig(dono, [
      { tipo: 'grafico_nota' },
      { tipo: 'mais_visto' },
      { tipo: 'grafico_videos' },
    ])
    const resposta = await client.get(`/u/${dono.id}`).loginAs(visita)
    assert.deepEqual(tiposNaPagina(resposta.text()), [
      'grafico_nota',
      'mais_visto',
      'grafico_videos',
    ])
    // largura: gráfico ocupa as duas colunas; mais visto, uma
    assert.match(resposta.text(), /data-modulo-tipo="grafico_nota"\s+class="[^"]*lg:col-span-2/)
    assert.notMatch(resposta.text(), /data-modulo-tipo="mais_visto"\s+class="[^"]*lg:col-span-2/)
  })

  test('o dono vê "Editar módulos"; quem visita, não', async ({ client, assert }) => {
    const { dono, visita } = await criarCenario()
    const meu = await client.get(`/u/${dono.id}`).loginAs(dono)
    meu.assertTextIncludes('Editar módulos')
    const outro = await client.get(`/u/${dono.id}`).loginAs(visita)
    assert.notInclude(outro.text(), 'Editar módulos')
  })

  test('módulos vazios: texto e saída para o dono; só o texto para quem visita', async ({
    client,
    assert,
  }) => {
    const { dono, visita } = await criarCenario()
    await salvarConfig(dono, TODOS_DE_DADOS)
    const textos: Record<string, string> = {
      atividade: 'Nenhum vídeo registrado nos últimos 12 meses.',
      grafico_videos: 'Nenhum vídeo registrado nos últimos 12 meses.',
      grafico_nota: 'Nenhuma nota dada nos últimos 12 meses.',
      estatisticas: 'Sem registros ainda.',
      mais_visto: 'Nenhum vídeo assistido ainda.',
      review_destaque: 'Nenhuma review curtida ainda.',
    }
    const meu = await paginaDoPerfil(client, dono.id, dono)
    const deOutro = await paginaDoPerfil(client, dono.id, visita)
    for (const [tipo, texto] of Object.entries(textos)) {
      assert.include(secao(meu, tipo), texto, tipo)
      assert.include(secao(meu, tipo), 'Buscar vídeos', tipo)
      assert.include(secao(deOutro, tipo), texto, tipo)
      assert.notInclude(secao(deOutro, tipo), 'Buscar vídeos', tipo)
    }
  })

  test('módulos com dados', async ({ client, assert }) => {
    const { dono, visita, v1, v2 } = await criarCenario()
    await salvarConfig(dono, TODOS_DE_DADOS)
    await registrar(dono.id, v1.id, 0, 4)
    await registrar(dono.id, v1.id, 1, null)
    const comReview = await registrar(dono.id, v2.id, 40, 5)
    const review = await Review.create({ registroId: comReview.id, texto: 'Linha 1\n<b>forte</b>' })
    await db.table('curtidas_review').insert({ review_id: review.id, user_id: visita.id })

    const html = await paginaDoPerfil(client, dono.id, visita)

    const atividade = secao(html, 'atividade')!
    assert.include(atividade, '3 vídeos registrados nos últimos 12 meses.')
    assert.include(atividade, 'role="img"')
    assert.include(atividade, `1 vídeo em ${DateTime.now().toFormat('dd/MM/yyyy')}`)

    const videos = secao(html, 'grafico_videos')!
    assert.include(videos, '<svg')
    assert.include(videos, 'class="sr-only"')
    assert.include(videos, 'Maior valor: 2 em')

    const nota = secao(html, 'grafico_nota')!
    assert.include(nota, 'escala de 1 a 5')

    const estatisticas = secao(html, 'estatisticas')!
    // 30 h + 30 h (rewatch conta) + 20 h = 80 h -> 3 d 8 h
    assert.include(estatisticas, '3 d 8 h')
    // média de 4 e 5 (o registro sem nota fica de fora)
    assert.include(estatisticas, '4,5')
    assert.include(estatisticas, 'Canal Mod (3 registros)')
    assert.include(estatisticas, 'Educação (2), Sem categoria (1)')

    const maisVisto = secao(html, 'mais_visto')!
    assert.include(maisVisto, 'Vídeo Longo')
    assert.include(maisVisto, 'ASSISTIDO 2×')

    const destaque = secao(html, 'review_destaque')!
    assert.include(destaque, 'Vídeo Curto')
    assert.include(destaque, '1 curtida')
    // texto da review sempre escapado
    assert.include(destaque, '&lt;b&gt;forte&lt;/b&gt;')
    assert.notInclude(destaque, '<b>forte</b>')
  })

  test('mais_visto com N = 1: carimbo "ASSISTIDO" sem número', async ({ client, assert }) => {
    const { dono, v1 } = await criarCenario()
    await registrar(dono.id, v1.id, 10, null)
    await salvarConfig(dono, [{ tipo: 'mais_visto' }])
    const html = secao(await paginaDoPerfil(client, dono.id, dono), 'mais_visto')!
    assert.match(html, />\s*ASSISTIDO\s*</)
    assert.notInclude(html, '1×')
    assert.include(html, 'assistido em')
  })

  test('nenhuma consulta dentro de loop: teto de queries no perfil com todos os módulos', async ({
    client,
    assert,
  }) => {
    const { dono, v1, v2 } = await criarCenario()
    await salvarConfig(dono, [
      ...TODOS_DE_DADOS,
      { tipo: 'citacao', texto: 'Uma frase.' },
      { tipo: 'gif', url: 'https://exemplo.com/gato.gif' },
    ])
    for (let i = 0; i < 40; i++) await registrar(dono.id, i % 2 ? v1.id : v2.id, i * 7, (i % 5) + 1)

    // conta as queries pelo evento db:query do Lucid, ligando o debug da transação global
    // do teste (é por ela que todas as consultas passam aqui)
    const transacao = db.connectionGlobalTransactions.get(db.primaryConnectionName)!
    let consultas = 0
    const contar = () => {
      consultas++
    }
    transacao.debug = true
    emitter.on('db:query', contar)
    try {
      const resposta = await client.get(`/u/${dono.id}`).loginAs(dono)
      resposta.assertStatus(200)
    } finally {
      emitter.off('db:query', contar)
      transacao.debug = false
    }
    assert.isAbove(consultas, 0)
    console.log(`perfil com 8 módulos: ${consultas} consultas`)
    assert.isAtMost(consultas, 25)
  })
})

test.group('Perfil modular: dados dos módulos (service)', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  const service = new PerfilModulosService()

  test('tempo total soma por registro (rewatch conta); vídeo sem duração conta 0', async ({
    assert,
  }) => {
    const { dono, v1, v2 } = await criarCenario()
    const semDuracao = await Video.create({ youtubeId: 'modulos0003', titulo: 'Sem duração' })
    await registrar(dono.id, v1.id, 3, 2)
    await registrar(dono.id, v1.id, 2, null)
    await registrar(dono.id, v2.id, 1, null)
    await registrar(dono.id, semDuracao.id, 0, 5)
    const dados = await service.estatisticas(dono.id, DateTime.now())
    assert.equal(dados!.segundos, 80 * 3600)
    assert.equal(dados!.semDuracao, 1)
    assert.equal(dados!.registros, 4)
    assert.equal(dados!.videos, 3)
    // nota média ignora registro sem nota: (2 + 5) / 2
    assert.equal(dados!.media, 3.5)
    assert.deepEqual(dados!.sequencia, { atual: 4, maior: 4 })
  })

  test('canal mais assistido só aparece com 2 ou mais registros', async ({ assert }) => {
    const { dono, v1 } = await criarCenario()
    await registrar(dono.id, v1.id, 0, null)
    assert.isNull((await service.estatisticas(dono.id, DateTime.now()))!.canal)
  })

  test('mais_visto: empate resolvido pelo registro mais recente', async ({ assert }) => {
    const { dono, v1, v2 } = await criarCenario()
    await registrar(dono.id, v1.id, 10, null)
    await registrar(dono.id, v2.id, 2, null)
    const dados = await service.maisVisto(dono.id)
    assert.equal(dados!.id, v2.id)
    assert.equal(dados!.vezes, 1)
  })

  test('review_destaque: curtidas x comentários; sem contagem fica vazio', async ({ assert }) => {
    const { dono, visita, v1, v2 } = await criarCenario()
    const g1 = await registrar(dono.id, v1.id, 5, 4)
    const g2 = await registrar(dono.id, v2.id, 3, 3)
    const r1 = await Review.create({
      registroId: g1.id,
      texto: 'Muito curtida',
    })
    const r2 = await Review.create({
      registroId: g2.id,
      texto: 'Muito comentada',
    })
    const outro = await User.create({ nome: 'Caio', email: 'caio@m.com', password: 'senha12345' })

    const semCurtida = await service.reviewDestaque(dono.id, 'curtidas')
    const semComentario = await service.reviewDestaque(dono.id, 'comentarios')
    assert.isNull(semCurtida.review)
    assert.isNull(semComentario.review)

    await db.table('curtidas_review').multiInsert([
      { review_id: r1.id, user_id: visita.id },
      { review_id: r1.id, user_id: outro.id },
      { review_id: r2.id, user_id: visita.id },
    ])
    const agora = DateTime.now().toSQL()
    await db.table('comentarios').multiInsert([
      { review_id: r2.id, user_id: visita.id, texto: 'a', created_at: agora, updated_at: agora },
      { review_id: r2.id, user_id: outro.id, texto: 'b', created_at: agora, updated_at: agora },
      { review_id: r1.id, user_id: outro.id, texto: 'c', created_at: agora, updated_at: agora },
    ])

    const curtidas = await service.reviewDestaque(dono.id, 'curtidas')
    assert.equal(curtidas.review!.id, r1.id)
    assert.equal(curtidas.review!.qtd, 2)
    const comentarios = await service.reviewDestaque(dono.id, 'comentarios')
    assert.equal(comentarios.review!.id, r2.id)
    assert.equal(comentarios.review!.qtd, 2)
  })

  test('módulo ausente não consulta; gráficos com lacuna', async ({ assert }) => {
    const { dono, v1 } = await criarCenario()
    await registrar(dono.id, v1.id, 0, 4)
    const carregados = await service.carregar(dono, [{ tipo: 'grafico_nota' }])
    assert.lengthOf(carregados, 1)
    const nota = carregados[0].dados as any
    assert.lengthOf(nota.meses, 12)
    assert.equal(nota.meses.filter((m: any) => m.valor === null).length, 11)
    assert.lengthOf(nota.grafico.pontos, 1)
    assert.isFalse(nota.vazio)
  })
})

test.group('Perfil modular: tela de edição', (group) => {
  group.setup(() => testUtils.httpServer().start())
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('sem login redireciona para o login', async ({ client }) => {
    const get = await client.get('/perfil/modulos').redirects(0)
    get.assertHeader('location', '/login')
    const put = await client.put('/perfil/modulos').withCsrfToken().redirects(0)
    put.assertHeader('location', '/login')
    const del = await client.delete('/perfil/modulos').withCsrfToken().redirects(0)
    del.assertHeader('location', '/login')
  })

  test('mostra a lista atual com as teclas e o bloco de adicionar', async ({ client, assert }) => {
    const { dono } = await criarCenario()
    const resposta = await client.get('/perfil/modulos').loginAs(dono)
    resposta.assertStatus(200)
    const html = resposta.text()
    assert.include(html, 'Editar módulos')
    assert.include(html, 'name="modulos[0][tipo]" value="atividade"')
    assert.include(html, 'name="modulos[3][tipo]" value="review_destaque"')
    assert.include(html, 'aria-label="Mover Atividade para cima"')
    assert.include(html, 'aria-live="polite"')
    assert.include(html, 'Adicionar módulo')
    assert.include(html, 'aria-label="Adicionar Vídeos por mês"')
  })

  test('PUT válido salva (sem campo extra) e redireciona ao perfil', async ({ client, assert }) => {
    const { dono } = await criarCenario()
    const resposta = await client
      .put('/perfil/modulos')
      .form(
        corpo([
          { tipo: 'grafico_videos' },
          { tipo: 'review_destaque', criterio: 'comentarios', extra: 'x' },
        ])
      )
      .withCsrfToken()
      .loginAs(dono)
      .redirects(0)
    resposta.assertHeader('location', `/u/${dono.id}`)
    resposta.assertFlashMessage('success', 'Módulos do perfil salvos.')
    await dono.refresh()
    assert.deepEqual(dono.perfilConfig, {
      versao: 1,
      modulos: [{ tipo: 'grafico_videos' }, { tipo: 'review_destaque', criterio: 'comentarios' }],
    })
  })

  test('PUT inválido volta com erro por posição e não salva', async ({ client, assert }) => {
    const { dono } = await criarCenario()
    const resposta = await client
      .put('/perfil/modulos')
      .form(
        corpo([
          { tipo: 'atividade' },
          { tipo: 'review_destaque', criterio: 'views' },
          { tipo: 'atividade' },
        ])
      )
      .withCsrfToken()
      .loginAs(dono)
      .redirects(0)
    resposta.assertHeader('location', '/perfil/modulos')
    resposta.assertFlashMessage('inputErrorsBag', {
      'modulos.1.criterio': ['Escolha curtidas ou comentários.'],
      'modulos.2.tipo': ['Atividade pode aparecer no máximo 1 vez.'],
    })
    await dono.refresh()
    assert.isNull(dono.perfilConfig)
  })

  test('voltando com erro, a tela mostra os erros e preserva os valores enviados', async ({
    client,
    assert,
  }) => {
    const { dono } = await criarCenario()
    const resposta = await client
      .get('/perfil/modulos')
      .withFlashMessages({
        modulos: [{ tipo: 'mais_visto' }, { tipo: 'review_destaque', criterio: 'comentarios' }],
        inputErrorsBag: { 'modulos.1.criterio': ['Escolha curtidas ou comentários.'] },
      })
      .loginAs(dono)
    const html = resposta.text()
    // a lista é a enviada (não a salva), na ordem enviada
    assert.include(html, 'name="modulos[0][tipo]" value="mais_visto"')
    assert.include(html, 'name="modulos[1][tipo]" value="review_destaque"')
    assert.notInclude(html, 'name="modulos[2][tipo]"')
    assert.match(html, /<option value="comentarios"\s+selected>/)
    assert.include(html, 'Escolha curtidas ou comentários.')
    assert.include(html, 'aria-describedby="modulo-1-criterio-erro"')
  })

  test('lista vazia volta ao padrão (NULL)', async ({ client, assert }) => {
    const { dono } = await criarCenario()
    await salvarConfig(dono, [{ tipo: 'mais_visto' }])
    await client.put('/perfil/modulos').form({}).withCsrfToken().loginAs(dono).redirects(0)
    await dono.refresh()
    assert.isNull(dono.perfilConfig)
  })

  test('DELETE restaura o padrão (config volta a NULL)', async ({ client, assert }) => {
    const { dono } = await criarCenario()
    await salvarConfig(dono, [{ tipo: 'mais_visto' }])
    const resposta = await client
      .delete('/perfil/modulos')
      .withCsrfToken()
      .loginAs(dono)
      .redirects(0)
    resposta.assertHeader('location', `/u/${dono.id}`)
    resposta.assertFlashMessage('success', 'Módulos restaurados para o padrão.')
    await dono.refresh()
    assert.isNull(dono.perfilConfig)
  })

  test('A nunca altera a config de B (a rota não aceita id)', async ({ client, assert }) => {
    const { dono, visita } = await criarCenario()
    await salvarConfig(visita, [{ tipo: 'mais_visto' }])
    await client
      .put(`/perfil/modulos?id=${visita.id}`)
      .form(corpo([{ tipo: 'atividade' }], { id: visita.id, userId: visita.id }))
      .withCsrfToken()
      .loginAs(dono)
    await client
      .delete(`/perfil/modulos?id=${visita.id}`)
      .form({ id: visita.id })
      .withCsrfToken()
      .loginAs(dono)
    await visita.refresh()
    assert.deepEqual(visita.perfilConfig, { versao: 1, modulos: [{ tipo: 'mais_visto' }] })
    const outra = await client.put(`/perfil/modulos/${visita.id}`).withCsrfToken().loginAs(dono)
    outra.assertStatus(404)
  })
})

test.group('Perfil modular: citação e GIF', (group) => {
  group.setup(() => testUtils.httpServer().start())
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('citação aparece escapada, com quebra de linha e fonte', async ({ client, assert }) => {
    const { dono, visita } = await criarCenario()
    await salvarConfig(dono, [
      { tipo: 'citacao', texto: '<script>alert(1)</script>\nsegunda linha', fonte: 'Ana & cia' },
    ])
    const html = secao(await paginaDoPerfil(client, dono.id, visita), 'citacao')!
    assert.include(html, '&lt;script&gt;alert(1)&lt;/script&gt;')
    assert.notInclude(html, '<script>alert(1)')
    assert.include(html, 'whitespace-pre-line')
    assert.include(html, 'Ana &amp; cia')
  })

  test('GIF: img com referrerpolicy, lazy e alt (informado ou padrão)', async ({
    client,
    assert,
  }) => {
    const { dono, visita } = await criarCenario()
    await salvarConfig(dono, [
      { tipo: 'gif', url: 'https://exemplo.com/gato.gif', alt: 'Gato pulando' },
      { tipo: 'gif', url: 'https://media.giphy.com/media/abc/giphy' },
    ])
    const html = await paginaDoPerfil(client, dono.id, visita)
    const imgs = [
      ...html.matchAll(/<img\s[^>]*src="https:\/\/(?:exemplo|media\.giphy)[^>]*>/g),
    ].map((m) => m[0])
    assert.lengthOf(imgs, 2)
    for (const img of imgs) {
      assert.include(img, 'referrerpolicy="no-referrer"')
      assert.include(img, 'loading="lazy"')
      assert.include(img, 'decoding="async"')
    }
    assert.include(imgs[0], 'alt="Gato pulando"')
    assert.include(imgs[1], 'alt="Imagem escolhida por Ana Módulos"')
    assert.include(html, 'Imagem indisponível')
    assert.notInclude(html, 'onerror=')
  })

  test('URL maliciosa editada à mão no banco é descartada, não renderizada', async ({
    client,
    assert,
  }) => {
    const { dono, visita } = await criarCenario()
    await salvarConfig(dono, [
      { tipo: 'gif', url: 'javascript:alert(1)' },
      { tipo: 'gif', url: 'https://192.168.0.1/roteador.gif' },
      { tipo: 'mais_visto' },
    ])
    const html = await paginaDoPerfil(client, dono.id, visita)
    assert.deepEqual(tiposNaPagina(html), ['mais_visto'])
    assert.notInclude(html, 'javascript:alert')
    assert.notInclude(html, '192.168.0.1')
  })

  test('PUT com citação e GIF salva; erros voltam por posição', async ({ client, assert }) => {
    const { dono } = await criarCenario()
    const valido = await client
      .put('/perfil/modulos')
      .form(
        corpo([
          { tipo: 'citacao', texto: '  Oi  ', fonte: '' },
          { tipo: 'gif', url: 'https://i.imgur.com/abc', alt: 'Meu gif' },
        ])
      )
      .withCsrfToken()
      .loginAs(dono)
      .redirects(0)
    valido.assertHeader('location', `/u/${dono.id}`)
    await dono.refresh()
    assert.deepEqual(dono.perfilConfig.modulos, [
      { tipo: 'citacao', texto: 'Oi' },
      { tipo: 'gif', url: 'https://i.imgur.com/abc', alt: 'Meu gif' },
    ])

    const invalido = await client
      .put('/perfil/modulos')
      .form(
        corpo([
          { tipo: 'gif', url: 'http://exemplo.com/a.gif' },
          { tipo: 'citacao', texto: 'a'.repeat(201) },
        ])
      )
      .withCsrfToken()
      .loginAs(dono)
      .redirects(0)
    invalido.assertHeader('location', '/perfil/modulos')
    invalido.assertFlashMessage('inputErrorsBag', {
      'modulos.0.url': ['Use um link que comece com https://'],
      'modulos.1.texto': ['A citação pode ter no máximo 200 caracteres.'],
    })
  })

  test('tela de edição preserva os valores de citação e GIF ao voltar com erro', async ({
    client,
    assert,
  }) => {
    const { dono } = await criarCenario()
    const resposta = await client
      .get('/perfil/modulos')
      .withFlashMessages({
        modulos: [
          { tipo: 'citacao', texto: 'Minha <frase>', fonte: 'eu' },
          { tipo: 'gif', url: 'http://errado.com/a.gif', alt: 'x' },
        ],
        inputErrorsBag: { 'modulos.1.url': ['Use um link que comece com https://'] },
      })
      .loginAs(dono)
    const html = resposta.text()
    assert.match(html, /name="modulos\[0\]\[texto\]"[^>]*>\s*Minha &lt;frase&gt;<\/textarea>/)
    assert.include(html, 'value="http://errado.com/a.gif"')
    assert.include(html, 'aria-describedby="modulo-1-url-erro"')
    assert.include(html, 'Use um link que comece com https://')
  })
})
