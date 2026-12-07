import { CanalFactory } from '#database/factories/canal_factory'
import { RegistroFactory } from '#database/factories/registro_factory'
import { ReviewFactory } from '#database/factories/review_factory'
import { UserFactory } from '#database/factories/user_factory'
import { VideoFactory } from '#database/factories/video_factory'
import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'

/** Texto visível: sem script, estilo e tags */
const textoVisivel = (html: string) =>
  html
    .replace(/<(script|style)[\s\S]*?<\/\1>/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')

test.group('Páginas de erro', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('endereço inexistente: 404 estilizada, não é a página de debug', async ({
    client,
    assert,
  }) => {
    const resposta = await client.get('/isso-nao-existe')
    resposta.assertStatus(404)
    resposta.assertTextIncludes('Página não encontrada')
    resposta.assertTextIncludes('Voltar ao início')
    assert.notInclude(resposta.text(), 'Youch')
  })

  test('404 de rota existente sem sessão: a saída vai para o login', async ({ client }) => {
    const resposta = await client.get('/v/999999')
    resposta.assertStatus(404)
    resposta.assertTextIncludes('href="/login"')
  })

  test('404 logado: busca de vídeos e volta ao início', async ({ client }) => {
    const user = await UserFactory.create()
    const resposta = await client.get('/isso-nao-existe').loginAs(user)
    resposta.assertStatus(404)
    resposta.assertTextIncludes('Buscar vídeos')
    resposta.assertTextIncludes('Voltar ao início')
  })

  test('vídeo, perfil, tag e sala inexistentes caem na 404 estilizada', async ({ client }) => {
    const user = await UserFactory.create()
    for (const url of ['/videos/999999', '/u/999999', '/tags/nao-existe', '/sala/ABC123']) {
      const resposta = await client.get(url).loginAs(user)
      resposta.assertStatus(404)
      resposta.assertTextIncludes('Página não encontrada')
    }
  })

  test('ação proibida: 403 com o texto certo e a mensagem do motivo', async ({ client }) => {
    const dono = await UserFactory.create()
    const outro = await UserFactory.create()
    const video = await VideoFactory.merge({ publicadoPor: dono.id })
      .with('canal', 1, (c) => c.merge({ nome: 'Canal X' }))
      .create()
    const resposta = await client.get(`/videos/${video.id}`).loginAs(outro)
    resposta.assertStatus(200)

    const registro = await RegistroFactory.merge({ userId: dono.id, videoId: video.id }).create()
    const negado = await client.get(`/registros/${registro.id}/review`).loginAs(outro)
    negado.assertStatus(403)
    negado.assertTextIncludes('Você não tem acesso a esta página')
    negado.assertTextIncludes('Voltar ao início')
  })

  test('admin sem ser admin: 403', async ({ client }) => {
    const user = await UserFactory.create()
    const resposta = await client.get('/admin/videos').loginAs(user)
    resposta.assertStatus(403)
    resposta.assertTextIncludes('Você não tem acesso a esta página')
  })

  test('busca sem resultado mostra a saída', async ({ client }) => {
    const user = await UserFactory.create()
    const resposta = await client.get('/videos').qs({ q: 'zzzxyz' }).loginAs(user)
    resposta.assertStatus(200)
    resposta.assertTextIncludes('Nenhum vídeo encontrado para “zzzxyz”.')
    resposta.assertTextIncludes('Limpar filtros')
    resposta.assertTextIncludes('Enviar um vídeo')
  })

  test('erro 500 não vaza stack, caminho nem mensagem interna', async ({ client, assert }) => {
    const user = await UserFactory.create()
    // id que estoura o integer do Postgres: erro de banco, não 404
    const resposta = await client.get('/videos/99999999999999999').loginAs(user)
    assert.include([404, 500], resposta.status())
    assert.notMatch(resposta.text(), /node_modules|\.ts:\d+|select |invalid input|stack/i)
  })
})

test.group('Telas principais: sem inglês nem undefined/null', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('percorre as rotas logado (vazias e com dados)', async ({ client, assert }) => {
    const admin = await UserFactory.apply('admin').create()
    const outra = await UserFactory.create()

    const verificar = async (url: string, usuario = admin) => {
      const resposta = await client.get(url).loginAs(usuario)
      assert.equal(resposta.status(), 200, `${url} respondeu ${resposta.status()}`)
      const texto = textoVisivel(resposta.text())
      for (const proibido of ['No results', 'Not found', 'Something went wrong', 'Submit']) {
        assert.notInclude(texto, proibido, `${url} tem “${proibido}”`)
      }
      assert.notMatch(texto, /\b(undefined|null)\b/, `${url} tem undefined/null`)
    }

    const rotasFixas = [
      '/',
      '/feed',
      '/videos',
      '/videos?q=nada',
      '/videos/novo',
      '/lista',
      '/tags',
      '/perfil/editar',
      '/admin/videos',
      '/admin/usuarios',
      `/u/${admin.id}`,
      `/u/${admin.id}/seguidores`,
      `/u/${admin.id}/seguindo`,
    ]
    // 1) tudo vazio
    for (const url of rotasFixas) await verificar(url)

    // 2) com dados
    const canal = await CanalFactory.create()
    const video = await VideoFactory.merge({ canalId: canal.id, publicadoPor: outra.id }).create()
    const registro = await RegistroFactory.merge({ userId: outra.id, videoId: video.id }).create()
    await ReviewFactory.merge({ registroId: registro.id }).create()
    for (const url of [...rotasFixas, `/videos/${video.id}`, `/u/${outra.id}`, '/videos?tag=x']) {
      await verificar(url)
    }
    await verificar(`/u/${outra.id}`, outra)
  })
})
