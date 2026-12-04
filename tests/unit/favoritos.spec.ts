import Canal from '#models/canal'
import User from '#models/user'
import Video from '#models/video'
import FavoritoService from '#services/favorito_service'
import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import db from '@adonisjs/lucid/services/db'

async function criarVideos(n: number) {
  const user = await User.create({ nome: 'Ana', email: 'ana@teste.com', password: 'senha12345' })
  const canal = await Canal.create({ youtubeId: '@CanalFav', nome: 'Canal Fav' })
  const videos: Video[] = []
  for (let i = 1; i <= n; i++) {
    videos.push(
      await Video.create({
        youtubeId: `favorito${String(i).padStart(3, '0')}`,
        titulo: `Fita ${i}`,
        canalId: canal.id,
        publicadoPor: user.id,
      })
    )
  }
  return { user, videos }
}

/** Vitrine como [videoId, posicao][], em ordem de posição. */
async function vitrine(userId: number) {
  const linhas = await db
    .from('favoritos')
    .where('user_id', userId)
    .orderBy('posicao')
    .select('video_id', 'posicao')
  return linhas.map((l) => [l.video_id, l.posicao])
}

test.group('FavoritoService (T14, sem HTTP)', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  const service = new FavoritoService()

  test('favoritar adiciona na próxima posição; de novo remove', async ({ assert }) => {
    const { user, videos } = await criarVideos(2)
    assert.equal(await service.alternar(user.id, videos[0].id), 'adicionado')
    assert.equal(await service.alternar(user.id, videos[1].id), 'adicionado')
    assert.deepEqual(await vitrine(user.id), [
      [videos[0].id, 1],
      [videos[1].id, 2],
    ])
    assert.equal(await service.alternar(user.id, videos[1].id), 'removido')
    assert.deepEqual(await vitrine(user.id), [[videos[0].id, 1]])
  })

  test('remover do meio reordena para 1..N sem buraco', async ({ assert }) => {
    const { user, videos } = await criarVideos(5)
    for (const v of videos) await service.alternar(user.id, v.id)
    await service.alternar(user.id, videos[1].id) // sai a posição 2
    await service.alternar(user.id, videos[3].id) // sai a (agora) posição 3
    assert.deepEqual(await vitrine(user.id), [
      [videos[0].id, 1],
      [videos[2].id, 2],
      [videos[4].id, 3],
    ])
  })

  test('o sexto favorito é recusado', async ({ assert }) => {
    const { user, videos } = await criarVideos(6)
    for (const v of videos.slice(0, 5)) await service.alternar(user.id, v.id)
    assert.equal(await service.alternar(user.id, videos[5].id), 'cheio')
    assert.lengthOf(await vitrine(user.id), 5)
  })

  test('substituir grava a ordem recebida, ignora vazios e repetidos', async ({ assert }) => {
    const { user, videos } = await criarVideos(4)
    await service.alternar(user.id, videos[0].id)
    await service.substituir(user.id, [null, videos[2].id, videos[1].id, videos[2].id, undefined])
    assert.deepEqual(await vitrine(user.id), [
      [videos[2].id, 1],
      [videos[1].id, 2],
    ])
  })
})

test.group('Favoritos via HTTP (T14)', (group) => {
  group.setup(() => testUtils.httpServer().start())
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('visitante vai para o login', async ({ client }) => {
    const { videos } = await criarVideos(1)
    const toggle = await client
      .post(`/videos/${videos[0].id}/favorito`)
      .withCsrfToken()
      .redirects(0)
    toggle.assertHeader('location', '/login')
    const sync = await client.put('/perfil/favoritos').withCsrfToken().redirects(0)
    sync.assertHeader('location', '/login')
  })

  test('toggle pela página do vídeo: adiciona, a tela mostra, e remove', async ({
    client,
    assert,
  }) => {
    const { user, videos } = await criarVideos(1)
    const url = `/videos/${videos[0].id}/favorito`
    const add = await client.post(url).withCsrfToken().loginAs(user).redirects(0)
    add.assertHeader('location', `/videos/${videos[0].id}`)
    add.assertFlashMessage('success', 'Adicionado aos favoritos.')
    const tela = await client.get(`/videos/${videos[0].id}`).loginAs(user)
    tela.assertTextIncludes('Remover dos favoritos')

    const rem = await client.post(url).withCsrfToken().loginAs(user).redirects(0)
    rem.assertFlashMessage('success', 'Removido dos favoritos.')
    assert.lengthOf(await vitrine(user.id), 0)
  })

  test('o sexto favorito é recusado com a mensagem de limite', async ({ client, assert }) => {
    const { user, videos } = await criarVideos(6)
    const service = new FavoritoService()
    for (const v of videos.slice(0, 5)) await service.alternar(user.id, v.id)
    const resposta = await client
      .post(`/videos/${videos[5].id}/favorito`)
      .withCsrfToken()
      .loginAs(user)
      .redirects(0)
    resposta.assertHeader('location', `/videos/${videos[5].id}`)
    resposta.assertFlashMessage('error', 'Sua vitrine já tem 5 fitas. Troque uma no seu perfil.')
    assert.lengthOf(await vitrine(user.id), 5)
  })

  test('toggle em vídeo inexistente dá 404', async ({ client }) => {
    const { user } = await criarVideos(1)
    const resposta = await client.post('/videos/999999/favorito').withCsrfToken().loginAs(user)
    resposta.assertStatus(404)
  })

  test('sync substitui a vitrine na ordem recebida; posição vazia é ignorada', async ({
    client,
    assert,
  }) => {
    const { user, videos } = await criarVideos(3)
    await new FavoritoService().alternar(user.id, videos[0].id)
    const resposta = await client
      .put('/perfil/favoritos')
      .form({ videos: ['', String(videos[2].id), '', String(videos[1].id), ''] })
      .withCsrfToken()
      .loginAs(user)
      .redirects(0)
    resposta.assertHeader('location', `/u/${user.id}`)
    resposta.assertFlashMessage('success', 'Vitrine atualizada.')
    assert.deepEqual(await vitrine(user.id), [
      [videos[2].id, 1],
      [videos[1].id, 2],
    ])
  })

  test('sync com id inexistente vira erro de validação, não 500', async ({ client, assert }) => {
    const { user, videos } = await criarVideos(1)
    await new FavoritoService().alternar(user.id, videos[0].id)
    const resposta = await client
      .put('/perfil/favoritos')
      .form({ videos: [String(videos[0].id), '999999'] })
      .header('referer', '/perfil/editar')
      .withCsrfToken()
      .loginAs(user)
      .redirects(0)
    resposta.assertStatus(302)
    resposta.assertHeader('location', '/perfil/editar')
    resposta.assertFlashMessage('inputErrorsBag', {
      'videos.1': ['Esse vídeo não existe mais. Escolha outro.'],
    })
    assert.deepEqual(await vitrine(user.id), [[videos[0].id, 1]])
  })

  test('sync com mais de 5 fitas dá erro de validação', async ({ client }) => {
    const { user, videos } = await criarVideos(6)
    const resposta = await client
      .put('/perfil/favoritos')
      .form({ videos: videos.map((v) => String(v.id)) })
      .header('referer', '/perfil/editar')
      .withCsrfToken()
      .loginAs(user)
      .redirects(0)
    resposta.assertFlashMessage('inputErrorsBag', { videos: ['A vitrine tem no máximo 5 fitas'] })
  })
})
