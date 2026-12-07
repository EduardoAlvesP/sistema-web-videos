import Registro from '#models/registro'
import Tag from '#models/tag'
import User from '#models/user'
import Video from '#models/video'
import TagService, {
  normalizarTag,
  separarTags,
  slugDaTag,
  TagsInvalidasError,
} from '#services/tag_service'
import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import db from '@adonisjs/lucid/services/db'
import { DateTime } from 'luxon'

const service = new TagService()

async function pessoas() {
  const autor = await User.create({
    nome: 'Ana Autora',
    email: 'ana@tags.com',
    password: 'senha12345',
  })
  const outro = await User.create({
    nome: 'Bia Outra',
    email: 'bia@tags.com',
    password: 'senha12345',
  })
  const admin = await User.create({
    nome: 'Admin',
    email: 'admin@tags.com',
    password: 'senha12345',
    papel: 'admin',
  })
  return { autor, outro, admin }
}

let seq = 0
/** Vídeos em ordem de chegada: o primeiro da lista é o mais antigo. */
async function videos(titulos: string[], publicador: User) {
  const base = DateTime.fromISO('2026-01-01T12:00:00Z')
  const criados: Video[] = []
  for (const titulo of titulos) {
    seq++
    criados.push(
      await Video.create({
        youtubeId: `tag${String(seq).padStart(8, '0')}`,
        titulo,
        publicadoPor: publicador.id,
        createdAt: base.plus({ hours: seq }),
      })
    )
  }
  return criados
}

async function tagsDo(video: Video) {
  const tags = await video.related('tags').query().orderBy('nome')
  return tags.map((t) => t.nome)
}

function salvarTags(client: any, video: Video, tags: string, user?: User) {
  const req = client
    .put(`/videos/${video.id}/tags`)
    .form({ tags })
    .header('referer', `/videos/${video.id}`)
    .withCsrfToken()
    .redirects(0)
  return user ? req.loginAs(user) : req
}

/** Ids dos cards na ordem em que aparecem na grade. */
const idsNaGrade = (html: string) =>
  [...html.matchAll(/href="\/videos\/(\d+)"/g)].map((m) => Number(m[1]))

test.group('Tags (T27): normalização e serviço', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('normaliza, separa, tira repetidas e gera o slug sem acento', ({ assert }) => {
    assert.equal(normalizarTag('  Relojoaria   SUÍÇA '), 'relojoaria suíça')
    assert.equal(slugDaTag('Relojoaria Suíça'), 'relojoaria-suica')
    assert.equal(slugDaTag('ação-reação'), 'acao-reacao')
    assert.deepEqual(separarTags('Relojoaria, relojoaria , ,Relógio, relogio, ciência'), [
      'relojoaria',
      'relógio',
      'ciência',
    ])
  })

  test('"Relojoaria" e "relojoaria " viram a mesma tag, sem duplicar na tabela', async ({
    assert,
  }) => {
    const { autor } = await pessoas()
    const [v1, v2] = await videos(['Um', 'Dois'], autor)
    await service.substituir(v1, 'Relojoaria')
    await service.substituir(v2, 'relojoaria ')

    const tags = await Tag.query().where('nome', 'relojoaria')
    assert.lengthOf(tags, 1)
    assert.lengthOf(await Tag.all(), 1)
    assert.deepEqual(await tagsDo(v2), ['relojoaria'])
  })

  test('tag com o mesmo slug é reaproveitada ("relogio" usa "relógio")', async ({ assert }) => {
    const { autor } = await pessoas()
    const [v1, v2] = await videos(['Um', 'Dois'], autor)
    await service.substituir(v1, 'relógio')
    await service.substituir(v2, 'relogio')
    assert.lengthOf(await Tag.all(), 1)
    assert.deepEqual(await tagsDo(v2), ['relógio'])
  })

  test('a mesma tag não entra duas vezes no mesmo vídeo', async ({ assert }) => {
    const { autor } = await pessoas()
    const [video] = await videos(['Um'], autor)
    await service.substituir(video, 'física, Física,  física  ')
    const linhas = await db.from('video_tag').where('video_id', video.id)
    assert.lengthOf(linhas, 1)
  })

  test('salvar substitui as anteriores: quem tirou uma tag, tirou mesmo', async ({ assert }) => {
    const { autor } = await pessoas()
    const [video] = await videos(['Um'], autor)
    await service.substituir(video, 'aa, bb, cc')
    await service.substituir(video, 'bb, dd')
    assert.deepEqual(await tagsDo(video), ['bb', 'dd'])

    await service.substituir(video, '')
    assert.deepEqual(await tagsDo(video), [])
  })

  test('lista inválida: erro e nada muda', async ({ assert }) => {
    const { autor } = await pessoas()
    const [video] = await videos(['Um'], autor)
    await service.substituir(video, 'ok')
    for (const texto of ['a1, b2, c3, d4, e5, f6', 'x', 'c++', 'a'.repeat(25)]) {
      await assert.rejects(() => service.substituir(video, texto), TagsInvalidasError)
    }
    assert.deepEqual(await tagsDo(video), ['ok'])
  })

  test('busca pelo slug encontra a tag com acento no nome', async ({ assert }) => {
    const { autor } = await pessoas()
    const [video] = await videos(['Um'], autor)
    await service.substituir(video, 'Mecânica Fina')
    const tag = await service.buscarPorSlug('mecanica-fina')
    assert.equal(tag?.nome, 'mecânica fina')
    assert.equal(tag?.slug, 'mecanica-fina')
    assert.isNull(await service.buscarPorSlug('nao-existe'))
  })
})

test.group('Tags (T27): HTTP', (group) => {
  group.setup(() => testUtils.httpServer().start())
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('visitante vai para o login', async ({ client }) => {
    const { autor } = await pessoas()
    const [video] = await videos(['Um'], autor)
    const respostas = [
      await salvarTags(client, video, 'x'),
      await client.get('/tags').redirects(0),
      await client.get('/tags/qualquer').redirects(0),
    ]
    for (const resposta of respostas) resposta.assertHeader('location', '/login')
  })

  test('autor marca tags e volta para o vídeo', async ({ client, assert }) => {
    const { autor } = await pessoas()
    const [video] = await videos(['Um'], autor)
    const resposta = await salvarTags(client, video, 'Relojoaria, mecânica', autor)
    resposta.assertHeader('location', `/videos/${video.id}#tags`)
    resposta.assertFlashMessage('success', 'Tags salvas.')
    assert.deepEqual(await tagsDo(video), ['mecânica', 'relojoaria'])
  })

  test('admin marca tags no vídeo de outra pessoa', async ({ client, assert }) => {
    const { autor, admin } = await pessoas()
    const [video] = await videos(['Um'], autor)
    const resposta = await salvarTags(client, video, 'ciência', admin)
    resposta.assertHeader('location', `/videos/${video.id}#tags`)
    assert.deepEqual(await tagsDo(video), ['ciência'])
  })

  test('outro usuário -> 403 e nada muda', async ({ client, assert }) => {
    const { autor, outro } = await pessoas()
    const [video] = await videos(['Um'], autor)
    await service.substituir(video, 'original')
    const resposta = await salvarTags(client, video, 'invasão', outro)
    resposta.assertStatus(403)
    assert.deepEqual(await tagsDo(video), ['original'])
  })

  test('mais de 5 tags, nome curto ou caractere inválido -> erro de validação', async ({
    client,
    assert,
  }) => {
    const { autor } = await pessoas()
    const [video] = await videos(['Um'], autor)
    const casos: Array<[string, string]> = [
      ['a1, b2, c3, d4, e5, f6', 'Use no máximo 5 tags por vídeo'],
      ['ok, x', 'A tag "x" precisa ter de 2 a 24 caracteres'],
      ['c++', 'A tag "c++" só pode ter letras, números, espaço e hífen'],
    ]
    for (const [texto, erro] of casos) {
      const resposta = await salvarTags(client, video, texto, autor)
      resposta.assertHeader('location', `/videos/${video.id}`)
      resposta.assertFlashMessage('inputErrorsBag', { tags: [erro] })
    }
    assert.deepEqual(await tagsDo(video), [])
    assert.lengthOf(await Tag.all(), 0)
  })

  test('detalhe: etiquetas com link; "Editar tags" só para autor/admin; sem tags e sem permissão, sem seção', async ({
    client,
    assert,
  }) => {
    const { autor, outro, admin } = await pessoas()
    const [comTag, semTag] = await videos(['Com tag', 'Sem tag'], autor)
    await service.substituir(comTag, 'Mecânica Fina')

    const doOutro = await client.get(`/videos/${comTag.id}`).loginAs(outro)
    doOutro.assertTextIncludes('href="/tags/mecanica-fina"')
    assert.notInclude(doOutro.text(), 'Editar tags')

    const doAutor = await client.get(`/videos/${comTag.id}`).loginAs(autor)
    doAutor.assertTextIncludes('Editar tags')
    doAutor.assertTextIncludes('value="mecânica fina"')

    const vazioOutro = await client.get(`/videos/${semTag.id}`).loginAs(outro)
    assert.notInclude(vazioOutro.text(), 'id="tags-titulo"')
    const vazioAdmin = await client.get(`/videos/${semTag.id}`).loginAs(admin)
    vazioAdmin.assertTextIncludes('Editar tags')
  })

  test('página da tag lista só os vídeos dela, pagina de 20 em 20; slug inexistente -> 404', async ({
    client,
    assert,
  }) => {
    const { autor } = await pessoas()
    const marcados = await videos(
      Array.from({ length: 21 }, (_, i) => `Relógio ${i + 1}`),
      autor
    )
    const [fora] = await videos(['Fora da tag'], autor)
    for (const video of marcados) await service.substituir(video, 'relojoaria')
    await service.substituir(fora, 'outra')

    const p1 = await client.get('/tags/relojoaria').loginAs(autor)
    p1.assertStatus(200)
    p1.assertTextIncludes('Vídeos marcados como relojoaria')
    const ids1 = idsNaGrade(p1.text())
    assert.lengthOf(ids1, 20)
    assert.notInclude(ids1, fora.id)
    p1.assertTextIncludes('href="/tags/relojoaria?page=2"')

    const p2 = await client.get('/tags/relojoaria').qs({ page: 2 }).loginAs(autor)
    assert.deepEqual(idsNaGrade(p2.text()), [marcados[0].id])

    const inexistente = await client.get('/tags/nao-existe').loginAs(autor)
    inexistente.assertStatus(404)
  })

  test('slug sem acento encontra a tag com acento no nome', async ({ client }) => {
    const { autor } = await pessoas()
    const [video] = await videos(['Um'], autor)
    await service.substituir(video, 'Mecânica Fina')
    const resposta = await client.get('/tags/mecanica-fina').loginAs(autor)
    resposta.assertStatus(200)
    resposta.assertTextIncludes('Vídeos marcados como mecânica fina')
  })

  test('todas as tags: ordenadas pela quantidade de vídeos, com o número', async ({
    client,
    assert,
  }) => {
    const { autor } = await pessoas()
    const [a, b, c] = await videos(['A', 'B', 'C'], autor)
    await service.substituir(a, 'rara, comum')
    await service.substituir(b, 'comum')
    await service.substituir(c, 'comum, media')
    await service.substituir(b, 'comum, media')

    const resposta = await client.get('/tags').loginAs(autor)
    resposta.assertStatus(200)
    const ordem = [...resposta.text().matchAll(/href="\/tags\/([^"]+)"/g)].map((m) => m[1])
    assert.deepEqual(ordem, ['comum', 'media', 'rara'])
  })
})

test.group('Busca com tag e ordenação (T27)', (group) => {
  group.setup(() => testUtils.httpServer().start())
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  /**
   * Quatro vídeos, do mais antigo ao mais novo: Bravo (média 3), Alfa (média 5),
   * Delta (sem nota), Charlie (média 1). Bravo e Charlie têm a tag "relojoaria".
   */
  async function acervo() {
    const { autor, outro } = await pessoas()
    const [bravo, alfa, delta, charlie] = await videos(
      ['Bravo relógio', 'Alfa', 'Delta relógio', 'Charlie relógio'],
      autor
    )
    const nota = (video: Video, user: User, valor: number | null) =>
      Registro.create({
        userId: user.id,
        videoId: video.id,
        nota: valor,
        dataAssistido: DateTime.now(),
      })
    await nota(bravo, autor, 2)
    await nota(bravo, outro, 4)
    await nota(alfa, autor, 5)
    await nota(delta, autor, null) // assistido sem nota: continua "sem nota"
    await nota(charlie, outro, 1)
    await service.substituir(bravo, 'relojoaria')
    await service.substituir(charlie, 'relojoaria')
    return { autor, bravo, alfa, delta, charlie }
  }

  test('cada ?ordem= devolve a ordem certa; sem nota vai por último em melhores e piores', async ({
    client,
    assert,
  }) => {
    const { autor, bravo, alfa, delta, charlie } = await acervo()
    const ordem = async (valor?: string) => {
      const resposta = await client
        .get('/videos')
        .qs(valor ? { ordem: valor } : {})
        .loginAs(autor)
      resposta.assertStatus(200)
      return idsNaGrade(resposta.text())
    }
    const ids = (...lista: Video[]) => lista.map((v) => v.id)

    assert.deepEqual(await ordem(), ids(charlie, delta, alfa, bravo))
    assert.deepEqual(await ordem('recentes'), ids(charlie, delta, alfa, bravo))
    assert.deepEqual(await ordem('antigos'), ids(bravo, alfa, delta, charlie))
    assert.deepEqual(await ordem('melhores'), ids(alfa, bravo, charlie, delta))
    assert.deepEqual(await ordem('piores'), ids(charlie, bravo, alfa, delta))
    assert.deepEqual(await ordem('titulo'), ids(alfa, bravo, charlie, delta))
    // inválido cai no padrão, sem erro
    assert.deepEqual(await ordem('qualquer'), ids(charlie, delta, alfa, bravo))
  })

  test('?tag= filtra; combinada com ?q= filtra pelos dois', async ({ client, assert }) => {
    const { autor, bravo, charlie } = await acervo()

    const soTag = await client.get('/videos').qs({ tag: 'relojoaria' }).loginAs(autor)
    assert.deepEqual(idsNaGrade(soTag.text()), [charlie.id, bravo.id])
    soTag.assertTextIncludes('2 vídeos em relojoaria')
    soTag.assertTextIncludes('etiqueta etiqueta--ativa')

    const tagETexto = await client
      .get('/videos')
      .qs({ tag: 'relojoaria', q: 'bravo' })
      .loginAs(autor)
    assert.deepEqual(idsNaGrade(tagETexto.text()), [bravo.id])

    const tagInexistente = await client.get('/videos').qs({ tag: 'nao-existe' }).loginAs(autor)
    assert.deepEqual(idsNaGrade(tagInexistente.text()), [])
  })

  test('etiqueta mantém texto e ordem; clicar na ativa tira o filtro', async ({ client }) => {
    const { autor } = await acervo()
    const resposta = await client
      .get('/videos')
      .qs({ q: 'relógio', ordem: 'melhores' })
      .loginAs(autor)
    resposta.assertTextIncludes(
      `href="/videos?q=${encodeURIComponent('relógio')}&amp;tag=relojoaria&amp;ordem=melhores"`
    )

    const ativa = await client
      .get('/videos')
      .qs({ q: 'relógio', tag: 'relojoaria', ordem: 'melhores' })
      .loginAs(autor)
    ativa.assertTextIncludes(`href="/videos?q=${encodeURIComponent('relógio')}&amp;ordem=melhores"`)
    ativa.assertTextIncludes('dos melhores para os piores')
  })

  test('a paginação preserva q, tag e ordem', async ({ client, assert }) => {
    const { autor } = await pessoas()
    const lista = await videos(
      Array.from({ length: 21 }, (_, i) => `Gato ${i + 1}`),
      autor
    )
    for (const video of lista) await service.substituir(video, 'gatos')

    const filtros = { q: 'gato', tag: 'gatos', ordem: 'antigos' }
    const p1 = await client.get('/videos').qs(filtros).loginAs(autor)
    assert.lengthOf(idsNaGrade(p1.text()), 20)
    // link "Próxima": os três filtros seguem junto com a página
    const proxima = p1.text().match(/href="(\/videos\?[^"]*page=2[^"]*)"/)
    assert.isNotNull(proxima)
    const params = new URLSearchParams(proxima![1].replaceAll('&amp;', '&').split('?')[1])
    assert.deepEqual(Object.fromEntries(params), { ...filtros, page: '2' })

    const p2 = await client
      .get('/videos')
      .qs({ ...filtros, page: 2 })
      .loginAs(autor)
    assert.deepEqual(idsNaGrade(p2.text()), [lista[20].id])
  })
})
