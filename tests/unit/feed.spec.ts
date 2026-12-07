import Canal from '#models/canal'
import Registro from '#models/registro'
import Review from '#models/review'
import User from '#models/user'
import Video from '#models/video'
import FeedService, { type ItemFeed } from '#services/feed_service'
import SeguidorService from '#services/seguidor_service'
import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import { DateTime } from 'luxon'

const feed = new FeedService()
const seguidores = new SeguidorService()

const BASE = DateTime.now().minus({ days: 30 }).startOf('hour')
/** `horas` depois da BASE: datas fixas e distintas, independentes da hora do teste. */
const em = (horas: number) => BASE.plus({ hours: horas })

let seq = 0
const pessoa = (nome: string) =>
  User.create({ nome, email: `${nome.toLowerCase()}@feed.test`, password: 'senha12345' })

async function video(canal: Canal, dono: User, titulo: string, createdAt: DateTime) {
  seq++
  return Video.create({
    youtubeId: `feed${String(seq).padStart(7, '0')}`,
    titulo,
    canalId: canal.id,
    publicadoPor: dono.id,
    createdAt,
  })
}

async function registro(
  user: User,
  alvo: Video,
  createdAt: DateTime,
  nota: number | null = null,
  texto?: string
) {
  const r = await Registro.create({
    userId: user.id,
    videoId: alvo.id,
    nota,
    dataAssistido: createdAt.startOf('day'),
    createdAt,
  })
  if (texto) await Review.create({ registroId: r.id, texto })
  return r
}

/** Resumo de um item para comparar: "tipo:id". */
const chave = (item: ItemFeed) =>
  item.tipo === 'registro' ? `registro:${item.registro.id}` : `video:${item.video.id}`

/**
 * Ana (eu) segue Bia e Caio. Duda não é seguida (mas segue a Ana).
 * Linha do tempo (horas a partir da BASE):
 *   1  Bia arquiva "Vídeo da Bia"            -> aparece (vídeo enviado)
 *   2  Duda arquiva "Vídeo da Duda"          -> não
 *   3  Caio assiste Vídeo da Bia, nota 4 + review -> aparece (1 item, com review)
 *   4  Bia assiste Vídeo da Bia, sem nota    -> aparece
 *   5  Duda assiste com review               -> não
 *   6  Ana arquiva "Vídeo da Ana"            -> não (eu)
 *   7  Ana assiste com review                -> não (eu)
 */
async function criarCenario() {
  const [ana, bia, caio, duda] = await Promise.all(['Ana', 'Bia', 'Caio', 'Duda'].map(pessoa))
  const canal = await Canal.create({ youtubeId: '@CanalFeed', nome: 'Canal do Feed' })

  const daBia = await video(canal, bia, 'Vídeo da Bia', em(1))
  const daDuda = await video(canal, duda, 'Vídeo da Duda', em(2))
  const doCaio = await registro(caio, daBia, em(3), 4, 'Review do Caio')
  const daBiaReg = await registro(bia, daBia, em(4))
  await registro(duda, daBia, em(5), 2, 'Review da Duda')
  const daAna = await video(canal, ana, 'Vídeo da Ana', em(6))
  await registro(ana, daBia, em(7), 5, 'Review da Ana')

  await seguidores.seguir(ana.id, bia.id)
  await seguidores.seguir(ana.id, caio.id)
  await seguidores.seguir(duda.id, ana.id)

  return { ana, bia, caio, duda, canal, daBia, daDuda, daAna, doCaio, daBiaReg }
}

test.group('Feed de quem eu sigo (T19)', (group) => {
  group.setup(() => testUtils.httpServer().start())
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('visitante sem login é redirecionado ao login', async ({ client }) => {
    const resposta = await client.get('/feed').redirects(0)
    resposta.assertStatus(302)
    resposta.assertHeader('location', '/login')
  })

  test('mostra registros E vídeos enviados de quem sigo, do mais recente ao mais antigo', async ({
    assert,
  }) => {
    const { ana, daBia, doCaio, daBiaReg } = await criarCenario()
    const resultado = await feed.montar(ana.id)
    assert.isFalse(resultado.vazio)
    if (resultado.vazio) return

    assert.deepEqual(resultado.itens.map(chave), [
      `registro:${daBiaReg.id}`, // 4
      `registro:${doCaio.id}`, // 3
      `video:${daBia.id}`, // 1
    ])
    assert.deepEqual(resultado.pagina, { atual: 1, ultima: 1, total: 3 })
  })

  test('não mostra quem não sigo nem a minha própria atividade', async ({ assert }) => {
    const { ana, bia, caio } = await criarCenario()
    const resultado = await feed.montar(ana.id)
    if (resultado.vazio) return assert.fail('feed não deveria estar vazio')

    const autores = resultado.itens.map((i) =>
      i.tipo === 'registro' ? i.registro.userId : i.video.publicadoPor
    )
    assert.sameMembers([...new Set(autores)], [bia.id, caio.id])
  })

  test('na tela: os dois tipos, a review embutida uma vez só, nada de quem não sigo', async ({
    client,
    assert,
  }) => {
    const { ana, daBia } = await criarCenario()
    const resposta = await client.get('/feed').loginAs(ana)
    resposta.assertStatus(200)
    const html = resposta.text()

    resposta.assertTextIncludes('Movimento recente')
    resposta.assertTextIncludes('Quem você segue')
    // registro com review: um item, com o texto e o link para a ficha
    assert.equal(html.split('Review do Caio').length - 1, 1)
    resposta.assertTextIncludes('assistiu e escreveu uma ficha')
    resposta.assertTextIncludes(`href="/videos/${daBia.id}#reviews"`)
    // registro sem review
    assert.match(html, />\s*assistiu\s*</)
    // vídeo enviado é item próprio, com etiqueta e canal
    resposta.assertTextIncludes('arquivou no acervo')
    resposta.assertTextIncludes('NOVO NO ACERVO')
    resposta.assertTextIncludes('Canal do Feed')
    resposta.assertTextIncludes(`https://i.ytimg.com/vi/${daBia.youtubeId}/`)
    // média do vídeo enviado: notas 4 (Caio), 2 (Duda), 5 (Ana) -> 3,7
    resposta.assertTextIncludes('média 3,7')

    for (const fora of ['Review da Duda', 'Review da Ana', 'Vídeo da Duda', 'Vídeo da Ana']) {
      assert.notInclude(html, fora)
    }
    // nav: "Feed" é o primeiro item, antes de "Vídeos"
    assert.isBelow(html.indexOf('href="/feed"'), html.indexOf('href="/videos"'))
  })

  test('mistura os tipos na ordem certa e desempata o mesmo instante sem sumir item', async ({
    assert,
  }) => {
    const { ana, bia, canal, daBia } = await criarCenario()
    // mesmo instante (horas 10): um registro e um vídeo da Bia
    const empateVideo = await video(canal, bia, 'Empate', em(10))
    const empateReg = await registro(bia, daBia, em(10))
    const maisNovo = await video(canal, bia, 'Mais novo', em(11))

    const resultado = await feed.montar(ana.id)
    if (resultado.vazio) return assert.fail('feed não deveria estar vazio')
    const chaves = resultado.itens.map(chave)

    assert.equal(chaves[0], `video:${maisNovo.id}`)
    // empate: os dois presentes, em ordem fixa (tipo desc: vídeo antes de registro)
    assert.deepEqual(chaves.slice(1, 3), [`video:${empateVideo.id}`, `registro:${empateReg.id}`])
    const datas = resultado.itens.map((i) => i.data.toMillis())
    assert.deepEqual(
      datas,
      [...datas].sort((a, b) => b - a)
    )
  })

  test('paginação: 20 por página, a página 2 não repete nem perde item', async ({
    client,
    assert,
  }) => {
    const [ana, bia] = await Promise.all(['Ana', 'Bia'].map(pessoa))
    const canal = await Canal.create({ youtubeId: '@CanalPag', nome: 'Canal Pag' })
    await seguidores.seguir(ana.id, bia.id)

    // 12 vídeos + 13 registros = 25 itens, intercalados, com empates de instante
    // bem na virada (itens 20 e 21 têm a mesma data)
    const esperados: string[] = []
    const primeiro = await video(canal, bia, 'Pag vídeo 0', em(0))
    esperados.push(`video:${primeiro.id}`)
    for (let i = 1; i < 12; i++) {
      const v = await video(canal, bia, `Pag vídeo ${i}`, em(i * 2))
      esperados.push(`video:${v.id}`)
    }
    for (let i = 0; i < 13; i++) {
      // registros em horas ímpares; os de i=2 e i=3 empatam com vídeos (horas 4 e 6)
      const horas = i === 2 ? 4 : i === 3 ? 6 : i * 2 + 1
      const r = await registro(bia, primeiro, em(horas))
      esperados.push(`registro:${r.id}`)
    }

    const p1 = await feed.montar(ana.id, 1)
    const p2 = await feed.montar(ana.id, 2)
    if (p1.vazio || p2.vazio) return assert.fail('feed não deveria estar vazio')

    assert.lengthOf(p1.itens, 20)
    assert.lengthOf(p2.itens, 5)
    assert.deepEqual(p1.pagina, { atual: 1, ultima: 2, total: 25 })
    const todas = [...p1.itens, ...p2.itens]
    const chaves = todas.map(chave)
    assert.lengthOf(new Set(chaves), 25) // nada repetido
    assert.sameMembers(chaves, esperados) // nada perdido
    const datas = todas.map((i) => i.data.toMillis())
    assert.deepEqual(
      datas,
      [...datas].sort((a, b) => b - a)
    )

    // na tela
    const tela1 = await client.get('/feed').loginAs(ana)
    tela1.assertTextIncludes('Página 1 de 2')
    tela1.assertTextIncludes('href="/feed?page=2"')
    const tela2 = await client.get('/feed?page=2').loginAs(ana)
    tela2.assertStatus(200)
    tela2.assertTextIncludes('Página 2 de 2')
    tela2.assertTextIncludes('href="/feed?page=1"')
    tela2.assertTextIncludes('Pag vídeo 0') // o mais antigo fica no fim da página 2
  })

  test('quem não segue ninguém vê o estado vazio com as 5 sugestões', async ({
    client,
    assert,
  }) => {
    await criarCenario()
    const [novato, eva, fabio] = await Promise.all(['Novato', 'Eva', 'Fabio'].map(pessoa))
    const canal = await Canal.findByOrFail('youtubeId', '@CanalFeed')
    const alvo = await video(canal, eva, 'Vídeo da Eva', em(20))
    // o novato também assiste muito, mas não pode ser sugerido a si mesmo
    for (let i = 0; i < 9; i++) await registro(novato, alvo, em(21 + i))
    for (let i = 0; i < 3; i++) await registro(eva, alvo, em(31 + i))
    await registro(fabio, alvo, em(40))

    const resultado = await feed.montar(novato.id)
    if (!resultado.vazio) return assert.fail('deveria ser o estado vazio')
    assert.lengthOf(resultado.sugestoes, 5)
    // Eva 3; Ana, Duda, Fabio, Bia 1 (empate por id); Caio também 1, fica de fora
    assert.equal(resultado.sugestoes[0].nome, 'Eva')
    assert.notInclude(
      resultado.sugestoes.map((u) => u.id),
      novato.id
    )

    const resposta = await client.get('/feed').loginAs(novato)
    resposta.assertStatus(200)
    resposta.assertTextIncludes('Você ainda não segue ninguém.')
    resposta.assertTextIncludes(`Seguir ${'Eva'}`)
    resposta.assertTextIncludes('name="voltar" value="/feed"')
    assert.notInclude(resposta.text(), 'NOVO NO ACERVO')
  })

  test('seguir pela sugestão volta para o feed', async ({ client }) => {
    const { bia } = await criarCenario()
    const novato = await pessoa('Novato')
    const resposta = await client
      .post(`/u/${bia.id}/seguir`)
      .form({ voltar: '/feed' })
      .loginAs(novato)
      .withCsrfToken()
      .redirects(0)
    resposta.assertStatus(302)
    resposta.assertHeader('location', '/feed')
  })
})
