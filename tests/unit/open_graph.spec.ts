import Canal from '#models/canal'
import Registro from '#models/registro'
import Review from '#models/review'
import User from '#models/user'
import Video from '#models/video'
import { appUrl } from '#config/app'
import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import router from '@adonisjs/core/services/router'

async function criar(titulo = 'Vídeo Compartilhado') {
  const user = await User.create({
    nome: 'Fulana Secreta',
    email: 'secreta@teste.com',
    password: 'senha12345',
  })
  const canal = await Canal.create({ youtubeId: '@CanalOG', nome: 'Canal OG' })
  const video = await Video.create({
    youtubeId: 'abcdefghijk',
    titulo,
    canalId: canal.id,
    publicadoPor: user.id,
  })
  return { user, video }
}

const LAYOUTS = ['app', 'auth', 'marketing', 'settings']

// Rota só dos testes (registrada antes do servidor subir): renderiza cada layout com título
router.get('/__teste/layout/:nome', ({ view, params }) =>
  view.renderRaw(`@layouts.${params.nome}({ title: 'Minha lista' })\n@end`)
)

function meta(html: string, chave: string) {
  const m = html.match(new RegExp(`<meta (?:property|name)="${chave}" content="([^"]*)"`))
  return m ? m[1] : null
}

test.group('Título por página', (group) => {
  group.setup(() => testUtils.httpServer().start())

  for (const layout of LAYOUTS) {
    test(`layout ${layout} renderiza "Título · videoboxd"`, async ({ client, assert }) => {
      const r = await client.get(`/__teste/layout/${layout}`)
      r.assertStatus(200)
      assert.include(r.text(), '<title>Minha lista · videoboxd</title>')
      assert.include(r.text(), '<meta property="og:title" content="videoboxd"')
    })
  }

  test('home: só "videoboxd", indexável, com og padrão absoluto', async ({ client, assert }) => {
    const r = await client.get('/')
    r.assertStatus(200)
    assert.include(r.text(), '<title>videoboxd</title>')
    assert.notInclude(r.text(), 'content="noindex"')
    assert.equal(meta(r.text(), 'og:image'), `${appUrl.replace(/\/+$/, '')}/og-padrao.png`)
    assert.equal(meta(r.text(), 'og:site_name'), 'videoboxd')
    assert.equal(meta(r.text(), 'twitter:card'), 'summary_large_image')
  })

  test('login usa og padrão e fica noindex', async ({ client, assert }) => {
    const r = await client.get('/login')
    assert.include(r.text(), '<title>Entrar · videoboxd</title>')
    assert.include(r.text(), '<meta name="robots" content="noindex"')
    assert.equal(meta(r.text(), 'og:title'), 'videoboxd')
  })
})

test.group('Compartilhamento /v/:id', (group) => {
  group.setup(() => testUtils.httpServer().start())
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('sem login: 200, og absolutos, sem dados de usuário nem review', async ({
    client,
    assert,
  }) => {
    const { user, video } = await criar()
    const outra = await User.create({
      nome: 'Beltrano',
      email: 'b@teste.com',
      password: 'senha12345',
    })
    const reg = await Registro.create({ userId: user.id, videoId: video.id, nota: 4 })
    await Registro.create({ userId: outra.id, videoId: video.id, nota: 5 })
    await Review.create({ registroId: reg.id, texto: 'TEXTO-SECRETO-DA-REVIEW' })

    const r = await client.get(`/v/${video.id}`).redirects(0)
    r.assertStatus(200)
    const html = r.text()
    const base = appUrl.replace(/\/+$/, '')
    assert.equal(meta(html, 'og:title'), 'Vídeo Compartilhado')
    assert.equal(meta(html, 'og:image'), 'https://i.ytimg.com/vi/abcdefghijk/hqdefault.jpg')
    assert.equal(meta(html, 'og:url'), `${base}/v/${video.id}`)
    assert.equal(meta(html, 'og:type'), 'video.other')
    assert.equal(meta(html, 'og:description'), 'Nota média 4,5 · 2 registros no videoboxd')
    assert.include(html, '<meta name="robots" content="noindex"')
    for (const proibido of ['Fulana', 'Beltrano', 'secreta@', 'TEXTO-SECRETO']) {
      assert.notInclude(html, proibido)
    }
  })

  test('logado redireciona para o vídeo', async ({ client }) => {
    const { user, video } = await criar()
    const r = await client.get(`/v/${video.id}`).loginAs(user).redirects(0)
    r.assertStatus(302)
    r.assertHeader('location', `/videos/${video.id}`)
  })

  test('inexistente dá 404', async ({ client }) => {
    const r = await client.get('/v/999999')
    r.assertStatus(404)
  })

  test('título com aspas e < > sai escapado no content', async ({ client, assert }) => {
    const { video } = await criar('Aspas "duplas" <b>negrito</b> & cia')
    const resposta = await client.get(`/v/${video.id}`)
    const html = resposta.text()
    assert.notInclude(html, 'content="Aspas "duplas"')
    assert.notInclude(html, '<b>negrito</b>')
    assert.include(html, 'content="Aspas &quot;duplas&quot; &lt;b&gt;negrito&lt;/b&gt; &amp; cia"')
  })

  test('sem registros usa o texto alternativo', async ({ client, assert }) => {
    const { video } = await criar()
    const resposta = await client.get(`/v/${video.id}`)
    const html = resposta.text()
    assert.equal(meta(html, 'og:description'), 'Ainda sem registros no videoboxd')
  })

  test('registros sem nota: só a contagem', async ({ client, assert }) => {
    const { user, video } = await criar()
    await Registro.create({ userId: user.id, videoId: video.id })
    const resposta = await client.get(`/v/${video.id}`)
    const html = resposta.text()
    assert.equal(meta(html, 'og:description'), '1 registro no videoboxd')
  })
})

test.group('Nenhuma tela com título vazio', (group) => {
  group.setup(() => testUtils.httpServer().start())
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('rotas principais logado têm <title> com " · videoboxd"', async ({ client, assert }) => {
    const { user, video } = await criar()
    const rotas = [
      '/feed',
      '/videos',
      '/videos/novo',
      `/videos/${video.id}`,
      '/lista',
      `/u/${user.id}`,
      `/u/${user.id}/seguidores`,
      `/u/${user.id}/seguindo`,
      '/perfil/editar',
      '/tags',
    ]
    for (const rota of rotas) {
      const r = await client.get(rota).loginAs(user)
      r.assertStatus(200)
      const titulo = r.text().match(/<title>([^<]*)<\/title>/)?.[1] ?? ''
      assert.match(titulo, /^.+ · videoboxd$/, `título vazio em ${rota}`)
      assert.include(r.text(), '<meta name="robots" content="noindex"', rota)
    }
  })
})
