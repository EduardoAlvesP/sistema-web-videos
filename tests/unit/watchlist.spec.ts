import Canal from '#models/canal'
import User from '#models/user'
import Video from '#models/video'
import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import db from '@adonisjs/lucid/services/db'

async function criarVideo() {
  const user = await User.create({ nome: 'Ana', email: 'ana@teste.com', password: 'senha12345' })
  const canal = await Canal.create({ youtubeId: '@CanalLista', nome: 'Canal Lista' })
  const video = await Video.create({
    youtubeId: 'listalistal',
    titulo: 'Vídeo Lista',
    canalId: canal.id,
    publicadoPor: user.id,
  })
  return { user, canal, video }
}

function linhasDaLista(userId: number) {
  return db.from('watchlist').where('user_id', userId)
}

test.group('Watchlist (T12)', (group) => {
  group.setup(() => testUtils.httpServer().start())
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('não logado vai para o login nas três rotas', async ({ client }) => {
    const { video } = await criarVideo()
    const lista = await client.get('/lista').redirects(0)
    lista.assertHeader('location', '/login')
    const adicionar = await client.post(`/videos/${video.id}/lista`).withCsrfToken().redirects(0)
    adicionar.assertHeader('location', '/login')
    const remover = await client
      .delete(`/videos/${video.id}/lista/remover`)
      .withCsrfToken()
      .redirects(0)
    remover.assertHeader('location', '/login')
  })

  test('adiciona à lista e volta para o vídeo', async ({ client, assert }) => {
    const { user, video } = await criarVideo()
    const resposta = await client
      .post(`/videos/${video.id}/lista`)
      .withCsrfToken()
      .loginAs(user)
      .redirects(0)
    resposta.assertStatus(302)
    resposta.assertHeader('location', `/videos/${video.id}`)
    assert.lengthOf(await linhasDaLista(user.id), 1)

    const detalhe = await client.get(`/videos/${video.id}`).loginAs(user)
    detalhe.assertTextIncludes('Remover da lista')
    // DELETE via method spoofing: o form continua POST, com _method na action
    detalhe.assertTextIncludes(`action="/videos/${video.id}/lista/remover?_method=DELETE"`)
  })

  test('adicionar duas vezes não duplica nem dá erro', async ({ client, assert }) => {
    const { user, video } = await criarVideo()
    for (let i = 0; i < 2; i++) {
      const resposta = await client
        .post(`/videos/${video.id}/lista`)
        .withCsrfToken()
        .loginAs(user)
        .redirects(0)
      resposta.assertStatus(302)
    }
    assert.lengthOf(await linhasDaLista(user.id), 1)
  })

  test('vídeo inexistente dá 404', async ({ client }) => {
    const { user } = await criarVideo()
    const resposta = await client.post('/videos/999999/lista').withCsrfToken().loginAs(user)
    resposta.assertStatus(404)
  })

  test('remove da lista; voltar=lista volta para a lista', async ({ client, assert }) => {
    const { user, video } = await criarVideo()
    await user.related('watchlist').attach([video.id])

    const doVideo = await client
      .delete(`/videos/${video.id}/lista/remover`)
      .withCsrfToken()
      .loginAs(user)
      .redirects(0)
    doVideo.assertHeader('location', `/videos/${video.id}`)
    assert.lengthOf(await linhasDaLista(user.id), 0)

    await user.related('watchlist').attach([video.id])
    const daLista = await client
      .delete(`/videos/${video.id}/lista/remover`)
      .form({ voltar: 'lista' })
      .withCsrfToken()
      .loginAs(user)
      .redirects(0)
    daLista.assertHeader('location', '/lista')
    assert.lengthOf(await linhasDaLista(user.id), 0)
  })

  test('form do navegador (POST ?_method=DELETE) remove e não repassa _method', async ({
    client,
    assert,
  }) => {
    const { user, video } = await criarVideo()
    await user.related('watchlist').attach([video.id])
    const resposta = await client
      .post(`/videos/${video.id}/lista/remover?_method=DELETE`)
      .form({ voltar: 'lista' })
      .withCsrfToken()
      .loginAs(user)
      .redirects(0)
    resposta.assertHeader('location', '/lista')
    assert.lengthOf(await linhasDaLista(user.id), 0)
  })

  test('a lista só mostra os vídeos do próprio usuário', async ({ client, assert }) => {
    const { user, canal, video } = await criarVideo()
    const outro = await User.create({ nome: 'Bia', email: 'bia@teste.com', password: 'senha12345' })
    const doOutro = await Video.create({
      youtubeId: 'outrooutroo',
      titulo: 'Vídeo da Bia',
      canalId: canal.id,
      publicadoPor: outro.id,
    })
    await user.related('watchlist').attach([video.id])
    await outro.related('watchlist').attach([doOutro.id])

    const resposta = await client.get('/lista').loginAs(user)
    resposta.assertStatus(200)
    resposta.assertTextIncludes('Vídeo Lista')
    resposta.assertTextIncludes('Canal Lista')
    resposta.assertTextIncludes('na lista desde')
    assert.notInclude(resposta.text(), 'Vídeo da Bia')
  })

  test('lista vazia mostra mensagem com link para Vídeos', async ({ client }) => {
    const { user } = await criarVideo()
    const resposta = await client.get('/lista').loginAs(user)
    resposta.assertTextIncludes('Sua lista está vazia')
  })

  test('marcar como assistido tira da lista', async ({ client, assert }) => {
    const { user, video } = await criarVideo()
    await user.related('watchlist').attach([video.id])
    await client
      .post(`/videos/${video.id}/registros`)
      .form({ data_assistido: '2026-01-10' })
      .withCsrfToken()
      .loginAs(user)
    assert.lengthOf(await linhasDaLista(user.id), 0)
  })
})
