import Canal from '#models/canal'
import Registro from '#models/registro'
import Review from '#models/review'
import User from '#models/user'
import Video from '#models/video'
import { podeRemover } from '#services/video_service'
import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import db from '@adonisjs/lucid/services/db'
import { DateTime } from 'luxon'

async function criarCenario() {
  const autor = await User.create({ nome: 'Ana', email: 'ana@teste.com', password: 'senha12345' })
  const outro = await User.create({ nome: 'Bia', email: 'bia@teste.com', password: 'senha12345' })
  const admin = await User.create({
    nome: 'Admin',
    email: 'admin@teste.com',
    password: 'senha12345',
    papel: 'admin',
  })
  const canal = await Canal.create({ youtubeId: '@CanalRemover', nome: 'Canal Remover' })
  const video = await Video.create({
    youtubeId: 'removerrem1',
    titulo: 'Vídeo para remover',
    canalId: canal.id,
    publicadoPor: autor.id,
  })
  return { autor, outro, admin, canal, video }
}

function registrar(user: User, video: Video) {
  return Registro.create({
    userId: user.id,
    videoId: video.id,
    dataAssistido: DateTime.now(),
    nota: 4,
  })
}

function remover(client: any, id: number, user?: User) {
  const req = client.delete(`/videos/${id}`).withCsrfToken().redirects(0)
  return user ? req.loginAs(user) : req
}

test.group('Remover vídeo do acervo (T34)', (group) => {
  group.setup(() => testUtils.httpServer().start())
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('visitante vai para o login', async ({ client, assert }) => {
    const { video } = await criarCenario()
    const resposta = await remover(client, video.id)
    resposta.assertHeader('location', '/login')
    assert.isNotNull(await Video.find(video.id))
  })

  test('id inexistente dá 404', async ({ client }) => {
    const { admin } = await criarCenario()
    const resposta = await remover(client, 999999, admin)
    resposta.assertStatus(404)
  })

  test('admin remove vídeo com registros de outros; os dependentes somem (cascade)', async ({
    client,
    assert,
  }) => {
    const { admin, outro, video } = await criarCenario()
    const registro = await registrar(outro, video)
    await Review.create({ registroId: registro.id, texto: 'Bom' })
    await outro.related('watchlist').attach([video.id])
    await db
      .table('favoritos')
      .insert({ user_id: outro.id, video_id: video.id, posicao: 1, created_at: new Date() })

    const resposta = await remover(client, video.id, admin)
    resposta.assertStatus(302)
    resposta.assertHeader('location', '/videos')
    resposta.assertFlashMessage('success', 'Vídeo removido do acervo.')

    assert.isNull(await Video.find(video.id))
    assert.isNull(await Registro.find(registro.id))
    assert.lengthOf(await Review.query().where('registro_id', registro.id), 0)
    assert.lengthOf(await db.from('watchlist').where('video_id', video.id), 0)
    assert.lengthOf(await db.from('favoritos').where('video_id', video.id), 0)
  })

  test('admin pelo BO (voltar=admin) volta para o BO', async ({ client }) => {
    const { admin, video } = await criarCenario()
    const resposta = await client
      .post(`/videos/${video.id}?_method=DELETE`)
      .form({ voltar: 'admin' })
      .withCsrfToken()
      .loginAs(admin)
      .redirects(0)
    // method spoofing do form do navegador; o _method não segue no redirect
    resposta.assertHeader('location', '/admin/videos')
  })

  test('autor remove vídeo sem registro de ninguém', async ({ client, assert }) => {
    const { autor, video } = await criarCenario()
    const resposta = await remover(client, video.id, autor)
    resposta.assertHeader('location', '/videos')
    assert.isNull(await Video.find(video.id))
  })

  test('autor remove vídeo com registro (e review) só dele', async ({ client, assert }) => {
    const { autor, video } = await criarCenario()
    const registro = await registrar(autor, video)
    await Review.create({ registroId: registro.id, texto: 'Meu' })
    const resposta = await remover(client, video.id, autor)
    resposta.assertHeader('location', '/videos')
    assert.isNull(await Video.find(video.id))
  })

  test('autor não remove se outra pessoa registrou: 403 e o vídeo fica', async ({
    client,
    assert,
  }) => {
    const { autor, outro, video } = await criarCenario()
    await registrar(autor, video)
    await registrar(outro, video)
    const resposta = await remover(client, video.id, autor)
    resposta.assertStatus(403)
    assert.isNotNull(await Video.find(video.id))
    assert.lengthOf(await Registro.query().where('video_id', video.id), 2)
  })

  test('usuário comum que não publicou: 403', async ({ client, assert }) => {
    const { outro, video } = await criarCenario()
    const resposta = await remover(client, video.id, outro)
    resposta.assertStatus(403)
    assert.isNotNull(await Video.find(video.id))
  })

  test('podeRemover devolve o motivo (sem HTTP)', async ({ assert }) => {
    const { autor, outro, admin, video } = await criarCenario()
    assert.isNull(await podeRemover(video, admin))
    assert.isNull(await podeRemover(video, autor))
    const deOutro = await podeRemover(video, outro)
    assert.equal(deOutro?.codigo, 'sem_permissao')
    await registrar(outro, video)
    const doAutor = await podeRemover(video, autor)
    assert.equal(doAutor?.codigo, 'atividade_de_outros')
    assert.isNull(await podeRemover(video, admin))
  })

  test('tela: autor vê a tecla; depois que outro registra, vê a explicação', async ({
    client,
    assert,
  }) => {
    const { autor, outro, video } = await criarCenario()
    const antes = await client.get(`/videos/${video.id}`).loginAs(autor)
    antes.assertTextIncludes('Remover do acervo')
    antes.assertTextIncludes(`action="/videos/${video.id}?_method=DELETE"`)
    antes.assertTextIncludes('Nenhum registro ou review será apagado junto.')

    await registrar(outro, video)
    const depois = await client.get(`/videos/${video.id}`).loginAs(autor)
    assert.notInclude(depois.text(), 'Remover do acervo')
    depois.assertTextIncludes('Outras pessoas já registraram este vídeo')

    const deOutro = await client.get(`/videos/${video.id}`).loginAs(outro)
    assert.notInclude(deOutro.text(), 'Remover do acervo')
    assert.notInclude(deOutro.text(), 'Outras pessoas já registraram')
  })

  test('tela do admin mostra quanto some junto', async ({ client }) => {
    const { admin, outro, video } = await criarCenario()
    const registro = await registrar(outro, video)
    await Review.create({ registroId: registro.id, texto: 'Bom' })
    const tela = await client.get(`/videos/${video.id}`).loginAs(admin)
    tela.assertTextIncludes('Isso apaga junto 1 registro e 1 review.')
    const bo = await client.get('/admin/videos').loginAs(admin)
    bo.assertTextIncludes('Isso apaga junto 1 registro e 1 review.')
  })
})
