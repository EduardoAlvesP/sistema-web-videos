import Comentario from '#models/comentario'
import Registro from '#models/registro'
import Review from '#models/review'
import User from '#models/user'
import Video from '#models/video'
import InteracaoReviewService, {
  CurtirPropriaError,
  SemPermissaoError,
} from '#services/interacao_review_service'
import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import db from '@adonisjs/lucid/services/db'
import { DateTime } from 'luxon'

const service = new InteracaoReviewService()

/** Ana escreveu a review; Bia e Caio interagem; Root é admin. */
async function cenario() {
  const criar = (nome: string, email: string, papel = 'usuario') =>
    User.create({ nome, email, password: 'senha12345', papel })
  const ana = await criar('Ana Autora', 'ana@int.com')
  const bia = await criar('Bia Lima', 'bia@int.com')
  const caio = await criar('Caio Reis', 'caio@int.com')
  const root = await criar('Root Admin', 'root@int.com', 'admin')
  const video = await Video.create({
    youtubeId: 'intintintin',
    titulo: 'Vídeo',
    publicadoPor: ana.id,
  })
  const registro = await Registro.create({
    userId: ana.id,
    videoId: video.id,
    nota: 4,
    dataAssistido: DateTime.now(),
  })
  const review = await Review.create({ registroId: registro.id, texto: 'Review da Ana' })
  return { ana, bia, caio, root, video, review }
}

async function curtidas(reviewId: number) {
  const [linha] = await db.from('curtidas_review').where('review_id', reviewId).count('* as t')
  return Number(linha.t)
}

function enviar(client: any, metodo: 'post' | 'delete', url: string, user?: User, form = {}) {
  const req = client[metodo](url).form(form).withCsrfToken().redirects(0)
  return user ? req.loginAs(user) : req
}

test.group('Curtir e comentar review (T18/T28): serviço', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('curtir cria, de novo não duplica, descurtir remove; a própria -> erro', async ({
    assert,
  }) => {
    const { ana, bia, review } = await cenario()
    await service.curtir(bia, review.id)
    await service.curtir(bia, review.id)
    assert.equal(await curtidas(review.id), 1)

    await service.descurtir(bia, review.id)
    await service.descurtir(bia, review.id)
    assert.equal(await curtidas(review.id), 0)

    await assert.rejects(() => service.curtir(ana, review.id), CurtirPropriaError)
    assert.equal(await curtidas(review.id), 0)
  })

  test('excluir comentário: autor, autor da review e admin podem; terceiro não', async ({
    assert,
  }) => {
    const { ana, bia, caio, root, review } = await cenario()
    const novo = async () => {
      await service.comentar(bia, review.id, 'comentário da Bia')
      return Comentario.query().where('review_id', review.id).orderBy('id', 'desc').firstOrFail()
    }

    await assert.rejects(async () => {
      const comentario = await novo()
      return service.excluirComentario(caio, comentario.id)
    }, SemPermissaoError)
    for (const quem of [bia, ana, root]) {
      const comentario = await novo()
      await service.excluirComentario(quem, comentario.id)
      assert.isNull(await Comentario.find(comentario.id))
    }
  })

  test('resumo de várias reviews: contagens, "curti" e comentários agrupados', async ({
    assert,
  }) => {
    const { ana, bia, caio, video, review } = await cenario()
    const reg2 = await Registro.create({
      userId: bia.id,
      videoId: video.id,
      dataAssistido: DateTime.now(),
    })
    const outra = await Review.create({ registroId: reg2.id, texto: 'Review da Bia' })
    await service.curtir(bia, review.id)
    await service.curtir(caio, review.id)
    await service.curtir(ana, outra.id)
    await service.comentar(caio, review.id, 'um')
    await service.comentar(ana, review.id, 'dois')

    const mapa = await service.resumo([review.id, outra.id], caio.id)
    assert.equal(mapa.get(review.id)!.curtidas, 2)
    assert.isTrue(mapa.get(review.id)!.curtiu)
    assert.deepEqual(
      mapa.get(review.id)!.comentarios.map((c) => [c.texto, c.user.nome]),
      [
        ['um', 'Caio Reis'],
        ['dois', 'Ana Autora'],
      ]
    )
    assert.equal(mapa.get(outra.id)!.curtidas, 1)
    assert.isFalse(mapa.get(outra.id)!.curtiu)
    assert.lengthOf(mapa.get(outra.id)!.comentarios, 0)
  })
})

test.group('Curtir e comentar review (T18/T28): HTTP', (group) => {
  group.setup(() => testUtils.httpServer().start())
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('sem login -> login nas quatro rotas', async ({ client }) => {
    const { bia, review } = await cenario()
    await service.comentar(bia, review.id, 'oi')
    const comentario = await Comentario.firstOrFail()
    const respostas = [
      await enviar(client, 'post', `/reviews/${review.id}/curtir`),
      await enviar(client, 'delete', `/reviews/${review.id}/curtir`),
      await enviar(client, 'post', `/reviews/${review.id}/comentarios`, undefined, { texto: 'x' }),
      await enviar(client, 'delete', `/comentarios/${comentario.id}`),
    ]
    for (const resposta of respostas) resposta.assertHeader('location', '/login')
  })

  test('curtir/descurtir voltam para a ficha; a própria -> 403', async ({ client, assert }) => {
    const { ana, bia, video, review } = await cenario()
    const curtiu = await enviar(client, 'post', `/reviews/${review.id}/curtir`, bia)
    curtiu.assertHeader('location', `/videos/${video.id}#review-${review.id}`)
    await enviar(client, 'post', `/reviews/${review.id}/curtir`, bia)
    assert.equal(await curtidas(review.id), 1)

    const descurtiu = await enviar(client, 'delete', `/reviews/${review.id}/curtir`, bia)
    descurtiu.assertHeader('location', `/videos/${video.id}#review-${review.id}`)
    assert.equal(await curtidas(review.id), 0)

    const propria = await enviar(client, 'post', `/reviews/${review.id}/curtir`, ana)
    propria.assertStatus(403)
    assert.equal(await curtidas(review.id), 0)

    const inexistente = await client.post('/reviews/999999/curtir').withCsrfToken().loginAs(bia)
    inexistente.assertStatus(404)
  })

  test('comentar: cria; vazio, só espaços e 501 caracteres -> erro; 500 passa', async ({
    client,
    assert,
  }) => {
    const { bia, video, review } = await cenario()
    const url = `/reviews/${review.id}/comentarios`

    const ok = await enviar(client, 'post', url, bia, { texto: '  bom demais  ' })
    ok.assertHeader('location', `/videos/${video.id}#review-${review.id}`)
    ok.assertFlashMessage('success', 'Comentário publicado.')
    const criado = await Comentario.firstOrFail()
    assert.equal(criado.texto, 'bom demais')

    for (const texto of ['', '    ', 'a'.repeat(501)]) {
      const erro = await enviar(client, 'post', url, bia, { texto })
      erro.assertHeader('location', `/videos/${video.id}#review-${review.id}`)
      erro.assertFlashMessage('comentario_review', review.id)
      assert.isArray(erro.flashMessage('inputErrorsBag').texto)
    }
    assert.lengthOf(await Comentario.all(), 1)

    const limite = await enviar(client, 'post', url, bia, { texto: 'a'.repeat(500) })
    limite.assertFlashMessage('success', 'Comentário publicado.')
    assert.lengthOf(await Comentario.all(), 2)
  })

  test('comentário com HTML aparece escapado na página', async ({ client, assert }) => {
    const { bia, video, review } = await cenario()
    await service.comentar(bia, review.id, '<script>alert("x")</script>')
    const tela = await client.get(`/videos/${video.id}`).loginAs(bia)
    tela.assertTextIncludes('&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;')
    assert.notInclude(tela.text(), '<script>alert("x")</script>')
  })

  test('excluir pelo HTTP: autor do comentário, autor da review e admin; terceiro -> 403', async ({
    client,
    assert,
  }) => {
    const { ana, bia, caio, root, video, review } = await cenario()
    for (const quem of [bia, ana, root]) {
      await service.comentar(bia, review.id, 'apague-me')
      const comentario = await Comentario.firstOrFail()
      const resposta = await enviar(client, 'delete', `/comentarios/${comentario.id}`, quem)
      resposta.assertHeader('location', `/videos/${video.id}#review-${review.id}`)
      assert.isNull(await Comentario.find(comentario.id))
    }
    await service.comentar(bia, review.id, 'fica')
    const fica = await Comentario.firstOrFail()
    const negado = await enviar(client, 'delete', `/comentarios/${fica.id}`, caio)
    negado.assertStatus(403)
    assert.isNotNull(await Comentario.find(fica.id))
  })

  test('detalhe: contagens certas, "Curtida" para quem curtiu, sem tecla na própria', async ({
    client,
    assert,
  }) => {
    const { ana, bia, caio, video, review } = await cenario()
    await service.curtir(bia, review.id)
    await service.comentar(caio, review.id, 'primeiro')

    const daBia = await client.get(`/videos/${video.id}`).loginAs(bia)
    daBia.assertTextIncludes(`id="review-${review.id}"`)
    daBia.assertTextIncludes('1 curtida')
    daBia.assertTextIncludes('1 comentário')
    daBia.assertTextIncludes('Curtida')
    daBia.assertTextIncludes(`/reviews/${review.id}/curtir?_method=DELETE`)

    await service.curtir(caio, review.id)
    await service.comentar(caio, review.id, 'segundo')
    const doCaio = await client.get(`/videos/${video.id}`).loginAs(caio)
    doCaio.assertTextIncludes('2 curtidas')
    doCaio.assertTextIncludes('2 comentários')

    const daAna = await client.get(`/videos/${video.id}`).loginAs(ana)
    daAna.assertTextIncludes('2 curtidas')
    assert.notInclude(daAna.text(), `action="/reviews/${review.id}/curtir`)
  })

  test('remover o vídeo (T34) com curtidas e comentários: cascade limpa tudo', async ({
    client,
    assert,
  }) => {
    const { ana, bia, root, video, review } = await cenario()
    await service.curtir(bia, review.id)
    await service.comentar(bia, review.id, 'oi')
    void ana

    const resposta = await enviar(client, 'delete', `/videos/${video.id}`, root)
    resposta.assertStatus(302)
    assert.isNull(await Video.find(video.id))
    assert.equal(await curtidas(review.id), 0)
    assert.lengthOf(await Comentario.all(), 0)
  })
})
