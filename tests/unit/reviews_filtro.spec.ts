import Canal from '#models/canal'
import Registro from '#models/registro'
import Review from '#models/review'
import User from '#models/user'
import Video from '#models/video'
import SeguidorService from '#services/seguidor_service'
import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import db from '@adonisjs/lucid/services/db'
import { DateTime } from 'luxon'

const seguidores = new SeguidorService()

/**
 * Eu (Ana) sigo Bia e Caio; não sigo Duda. Todos têm review no vídeo.
 * Notas: Ana 1, Bia 4, Caio 5 (+ um registro só de nota 3, sem review), Duda 2.
 */
async function criarCenario() {
  const pessoa = (nome: string) =>
    User.create({ nome, email: `${nome.toLowerCase()}@teste.com`, password: 'senha12345' })
  const [ana, bia, caio, duda] = await Promise.all(['Ana', 'Bia', 'Caio', 'Duda'].map(pessoa))
  const canal = await Canal.create({ youtubeId: '@CanalFiltro', nome: 'Canal Filtro' })
  const video = await Video.create({
    youtubeId: 'filtrovid01',
    titulo: 'Vídeo do filtro',
    canalId: canal.id,
    publicadoPor: duda.id,
  })

  const registrar = async (user: User, nota: number | null, texto?: string) => {
    const registro = await Registro.create({
      userId: user.id,
      videoId: video.id,
      nota,
      dataAssistido: DateTime.now(),
    })
    if (texto) await Review.create({ registroId: registro.id, texto })
  }
  await registrar(ana, 1, 'Review da Ana')
  await registrar(bia, 4, 'Review da Bia')
  await registrar(caio, 5, 'Review do Caio')
  await registrar(caio, 3)
  await registrar(duda, 2, 'Review da Duda')

  await seguidores.seguir(ana.id, bia.id)
  await seguidores.seguir(ana.id, caio.id)
  // Duda segue Ana: não faz a Duda aparecer no filtro da Ana (o filtro olha quem EU sigo)
  await seguidores.seguir(duda.id, ana.id)

  return { ana, bia, caio, duda, video }
}

test.group('Reviews: filtro amigos/todos (T17)', (group) => {
  group.setup(() => testUtils.httpServer().start())
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('visitante vai para o login, com ou sem filtro', async ({ client, assert }) => {
    const { video } = await criarCenario()
    const semFiltro = await client.get(`/videos/${video.id}`).redirects(0)
    const comFiltro = await client.get(`/videos/${video.id}?reviews=amigos`).redirects(0)
    semFiltro.assertHeader('location', '/login')
    // forwardQueryString (config/app.ts) leva a query junto; o destino é o login
    comFiltro.assertStatus(302)
    assert.match(comFiltro.header('location') ?? '', /^\/login(\?|$)/)
  })

  test('sem filtro aparecem as reviews de todo mundo, com o total de cada aba', async ({
    client,
  }) => {
    const { ana, video } = await criarCenario()
    const resposta = await client.get(`/videos/${video.id}`).loginAs(ana)
    for (const texto of ['Review da Ana', 'Review da Bia', 'Review do Caio', 'Review da Duda']) {
      resposta.assertTextIncludes(texto)
    }
    resposta.assertTextIncludes('aria-current="page" class="aba"')
    resposta.assertTextIncludes('(4)') // Todas
    resposta.assertTextIncludes('(2)') // De quem eu sigo
    resposta.assertTextIncludes(`href="/videos/${video.id}?reviews=amigos#reviews"`)
  })

  test('?reviews=amigos mostra só quem eu sigo; nem a minha nem a de quem não sigo', async ({
    client,
    assert,
  }) => {
    const { ana, video } = await criarCenario()
    const resposta = await client.get(`/videos/${video.id}?reviews=amigos`).loginAs(ana)
    resposta.assertStatus(200)
    resposta.assertTextIncludes('Review da Bia')
    resposta.assertTextIncludes('Review do Caio')
    // Duda me segue, mas eu não sigo a Duda
    assert.notInclude(resposta.text(), 'Review da Duda')
    // Definição: a própria review não entra, porque ninguém segue a si mesmo
    assert.notInclude(resposta.text(), 'Review da Ana')
  })

  test('não dá para entrar no próprio filtro seguindo a si mesmo', async ({ assert }) => {
    const { ana } = await criarCenario()
    await assert.rejects(() => seguidores.seguir(ana.id, ana.id))
    // nem por fora do serviço: o check do banco barra
    await assert.rejects(() =>
      db.table('seguidores').insert({ seguidor_id: ana.id, seguido_id: ana.id })
    )
  })

  test('valor inválido em ?reviews= cai em todas, sem erro', async ({ client }) => {
    const { ana, video } = await criarCenario()
    for (const valor of ['xyz', '', 'AMIGOS']) {
      const resposta = await client.get(`/videos/${video.id}?reviews=${valor}`).loginAs(ana)
      resposta.assertStatus(200)
      resposta.assertTextIncludes('Review da Duda')
    }
    const repetido = await client
      .get(`/videos/${video.id}?reviews=amigos&reviews=todas`)
      .loginAs(ana)
    repetido.assertStatus(200)
    repetido.assertTextIncludes('Review da Duda')
  })

  test('links das abas preservam os outros parâmetros da URL', async ({ client }) => {
    const { ana, video } = await criarCenario()
    const resposta = await client.get(`/videos/${video.id}?t=42&reviews=amigos`).loginAs(ana)
    resposta.assertTextIncludes(`href="/videos/${video.id}?t=42#reviews"`)
    resposta.assertTextIncludes(`href="/videos/${video.id}?t=42&amp;reviews=amigos#reviews"`)
  })

  test('quem não segue ninguém vê a mensagem explicativa', async ({ client, assert }) => {
    const { video } = await criarCenario()
    const novato = await User.create({
      nome: 'Novato',
      email: 'novato@teste.com',
      password: 'senha12345',
    })
    const resposta = await client.get(`/videos/${video.id}?reviews=amigos`).loginAs(novato)
    resposta.assertTextIncludes('Você ainda não segue ninguém')
    resposta.assertTextIncludes('Veja quem escreveu na aba Todas')
    assert.notInclude(resposta.text(), 'Review da Bia')
    assert.notInclude(resposta.text(), 'Média do seu círculo')
  })

  test('segue alguém, mas ninguém do círculo escreveu: mensagem diferente', async ({ client }) => {
    const { video } = await criarCenario()
    const eva = await User.create({ nome: 'Eva', email: 'eva@t.com', password: 'x1234567' })
    const fe = await User.create({ nome: 'Fê', email: 'fe@t.com', password: 'x1234567' })
    // Fê assistiu, deu nota, mas não escreveu review
    await Registro.create({
      userId: fe.id,
      videoId: video.id,
      nota: 4,
      dataAssistido: DateTime.now(),
    })
    await seguidores.seguir(eva.id, fe.id)

    const resposta = await client.get(`/videos/${video.id}?reviews=amigos`).loginAs(eva)
    resposta.assertTextIncludes('Ninguém que você segue escreveu uma review deste vídeo ainda.')
    resposta.assertTextIncludes('4,0 em 1 avaliação') // a nota conta para a média do círculo
  })

  test('média do círculo bate com as notas de quem é seguido', async ({ client, assert }) => {
    const { ana, duda, video } = await criarCenario()
    // Ana segue Bia (4) e Caio (5 e 3): (4 + 5 + 3) / 3 = 4,0 em 3 avaliações
    const resposta = await client.get(`/videos/${video.id}`).loginAs(ana)
    resposta.assertTextIncludes('Média do seu círculo')
    resposta.assertTextIncludes('4,0 em 3 avaliações')
    // média do acervo continua com todo mundo: (1 + 4 + 5 + 3 + 2) / 5 = 3,0
    resposta.assertTextIncludes('3,0 em 5 avaliações')

    // Duda segue só a Ana (nota 1)
    const daDuda = await client.get(`/videos/${video.id}`).loginAs(duda)
    daDuda.assertTextIncludes('1,0 em 1 avaliação')

    // seguido sem nota nenhuma: a linha some
    const eva = await User.create({ nome: 'Eva', email: 'eva@t.com', password: 'x1234567' })
    const semNota = await User.create({ nome: 'Fê', email: 'fe@t.com', password: 'x1234567' })
    await Registro.create({
      userId: semNota.id,
      videoId: video.id,
      nota: null,
      dataAssistido: DateTime.now(),
    })
    await seguidores.seguir(eva.id, semNota.id)
    const daEva = await client.get(`/videos/${video.id}`).loginAs(eva)
    assert.notInclude(daEva.text(), 'Média do seu círculo')
  })
})
