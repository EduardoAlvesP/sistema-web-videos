import User from '#models/user'
import SeguidorService, { SeguirASiMesmoError } from '#services/seguidor_service'
import { UserFactory } from '#database/factories/user_factory'
import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import db from '@adonisjs/lucid/services/db'

const service = new SeguidorService()

async function criarPessoas() {
  const ana = await User.create({
    nome: 'Ana Souza',
    email: 'ana@teste.com',
    password: 'senha12345',
  })
  const bia = await User.create({
    nome: 'Bia Lima',
    email: 'bia@teste.com',
    password: 'senha12345',
    bio: 'Bio da Bia',
  })
  return { ana, bia }
}

async function contagem(userId: number) {
  const [seguidores, seguindo] = await Promise.all([
    db.from('seguidores').where('seguido_id', userId).count('* as total'),
    db.from('seguidores').where('seguidor_id', userId).count('* as total'),
  ])
  return { seguidores: Number(seguidores[0].total), seguindo: Number(seguindo[0].total) }
}

function seguir(client: any, id: number, user?: User) {
  const req = client.post(`/u/${id}/seguir`).withCsrfToken().redirects(0)
  return user ? req.loginAs(user) : req
}

function deixar(client: any, id: number, user?: User) {
  const req = client.delete(`/u/${id}/seguir`).withCsrfToken().redirects(0)
  return user ? req.loginAs(user) : req
}

test.group('Seguir (T15): serviço', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('seguir é idempotente e deixar de seguir quem não seguia não dá erro', async ({
    assert,
  }) => {
    const { ana, bia } = await criarPessoas()
    await service.seguir(ana.id, bia.id)
    await service.seguir(ana.id, bia.id)
    assert.deepEqual(await contagem(bia.id), { seguidores: 1, seguindo: 0 })

    await service.deixarDeSeguir(ana.id, bia.id)
    await service.deixarDeSeguir(ana.id, bia.id)
    assert.deepEqual(await contagem(bia.id), { seguidores: 0, seguindo: 0 })
  })

  test('seguir a si mesmo lança erro e nada é gravado', async ({ assert }) => {
    const { ana } = await criarPessoas()
    await assert.rejects(() => service.seguir(ana.id, ana.id), SeguirASiMesmoError)
    assert.deepEqual(await contagem(ana.id), { seguidores: 0, seguindo: 0 })
  })

  test('relação: amigos só com follow mútuo', async ({ assert }) => {
    const { ana, bia } = await criarPessoas()
    await service.seguir(ana.id, bia.id)
    assert.deepEqual(await service.relacao(ana.id, bia.id), {
      sigo: true,
      meSegue: false,
      amigos: false,
    })
    await service.seguir(bia.id, ana.id)
    assert.deepEqual(await service.relacao(ana.id, bia.id), {
      sigo: true,
      meSegue: true,
      amigos: true,
    })
  })
})

test.group('Seguir (T15): HTTP', (group) => {
  group.setup(() => testUtils.httpServer().start())
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('visitante vai para o login nas quatro rotas', async ({ client }) => {
    const { bia } = await criarPessoas()
    const respostas = [
      await seguir(client, bia.id),
      await deixar(client, bia.id),
      await client.get(`/u/${bia.id}/seguidores`).redirects(0),
      await client.get(`/u/${bia.id}/seguindo`).redirects(0),
    ]
    for (const resposta of respostas) resposta.assertHeader('location', '/login')
  })

  test('seguir aumenta a contagem dos dois lados; de novo não duplica', async ({
    client,
    assert,
  }) => {
    const { ana, bia } = await criarPessoas()
    const resposta = await seguir(client, bia.id, ana)
    resposta.assertHeader('location', `/u/${bia.id}`)
    resposta.assertFlashMessage('success', 'Agora você segue Bia Lima.')

    const deNovo = await seguir(client, bia.id, ana)
    deNovo.assertHeader('location', `/u/${bia.id}`)

    assert.deepEqual(await contagem(bia.id), { seguidores: 1, seguindo: 0 })
    assert.deepEqual(await contagem(ana.id), { seguidores: 0, seguindo: 1 })
  })

  test('deixar de seguir reduz; sem seguir antes também é sucesso', async ({ client, assert }) => {
    const { ana, bia } = await criarPessoas()
    await service.seguir(ana.id, bia.id)

    const resposta = await deixar(client, bia.id, ana)
    resposta.assertHeader('location', `/u/${bia.id}`)
    resposta.assertFlashMessage('success', 'Você deixou de seguir Bia Lima.')
    assert.deepEqual(await contagem(bia.id), { seguidores: 0, seguindo: 0 })

    const deNovo = await deixar(client, bia.id, ana)
    deNovo.assertHeader('location', `/u/${bia.id}`)
  })

  test('seguir a si mesmo: 422 e nada gravado', async ({ client, assert }) => {
    const { ana } = await criarPessoas()
    const resposta = await seguir(client, ana.id, ana)
    resposta.assertStatus(422)
    resposta.assertTextIncludes('Você não pode seguir a si mesmo.')
    assert.deepEqual(await contagem(ana.id), { seguidores: 0, seguindo: 0 })
  })

  test('usuário inexistente: 404 nas quatro rotas', async ({ client }) => {
    const { ana } = await criarPessoas()
    const respostas = [
      await seguir(client, 999999, ana),
      await deixar(client, 999999, ana),
      await client.get('/u/999999/seguidores').loginAs(ana),
      await client.get('/u/999999/seguindo').loginAs(ana),
    ]
    for (const resposta of respostas) resposta.assertStatus(404)
  })

  test('voltar para a lista só quando o destino é uma lista (sem redirect externo)', async ({
    client,
  }) => {
    const { ana, bia } = await criarPessoas()
    const daLista = await client
      .post(`/u/${bia.id}/seguir`)
      .form({ voltar: `/u/${ana.id}/seguidores?page=2` })
      .withCsrfToken()
      .loginAs(ana)
      .redirects(0)
    daLista.assertHeader('location', `/u/${ana.id}/seguidores?page=2`)

    const externo = await client
      .post(`/u/${bia.id}/seguir?_method=DELETE`)
      .form({ voltar: 'https://exemplo.com/u/1/seguidores' })
      .withCsrfToken()
      .loginAs(ana)
      .redirects(0)
    externo.assertHeader('location', `/u/${bia.id}`)
  })

  test('listas mostram as pessoas certas, com a tecla certa', async ({ client, assert }) => {
    const { ana, bia } = await criarPessoas()
    const caio = await User.create({
      nome: 'Caio Reis',
      email: 'caio@teste.com',
      password: 'x1234567',
    })
    await service.seguir(bia.id, ana.id) // Bia segue Ana
    await service.seguir(caio.id, ana.id) // Caio segue Ana
    await service.seguir(ana.id, bia.id) // Ana segue Bia

    const seguidores = await client.get(`/u/${ana.id}/seguidores`).loginAs(ana)
    seguidores.assertStatus(200)
    seguidores.assertTextIncludes('Quem segue Ana')
    seguidores.assertTextIncludes('Bia Lima')
    seguidores.assertTextIncludes('Bio da Bia')
    seguidores.assertTextIncludes('Caio Reis')
    // Ana segue Bia -> "Deixar de seguir"; não segue Caio -> "Seguir"
    seguidores.assertTextIncludes('aria-label="Deixar de seguir Bia Lima"')
    seguidores.assertTextIncludes('aria-label="Seguir Caio Reis"')

    const seguindo = await client.get(`/u/${ana.id}/seguindo`).loginAs(caio)
    seguindo.assertTextIncludes('Quem Ana segue')
    seguindo.assertTextIncludes('Bia Lima')
    assert.notInclude(seguindo.text(), 'Caio Reis')

    // Na lista em que a própria pessoa aparece, não há tecla para ela mesma
    const ondeApareco = await client.get(`/u/${ana.id}/seguidores`).loginAs(caio)
    assert.notInclude(ondeApareco.text(), 'aria-label="Seguir Caio Reis"')

    const vazia = await client.get(`/u/${caio.id}/seguidores`).loginAs(ana)
    vazia.assertTextIncludes('Ninguém segue Caio ainda.')
  })

  test('listas paginam de 20 em 20', async ({ client, assert }) => {
    const { ana } = await criarPessoas()
    const fas = await UserFactory.createMany(21)
    for (const f of fas) await service.seguir(f.id, ana.id)

    const p1 = await client.get(`/u/${ana.id}/seguidores`).loginAs(ana)
    assert.lengthOf(p1.text().match(/aria-label="Seguir /g) ?? [], 20)
    p1.assertTextIncludes('Página')
    p1.assertTextIncludes(`/u/${ana.id}/seguidores?page=2`)

    const p2 = await client.get(`/u/${ana.id}/seguidores?page=2`).loginAs(ana)
    assert.lengthOf(p2.text().match(/aria-label="Seguir /g) ?? [], 1)
  })

  test('perfil: tecla Seguir/Deixar de seguir, contadores com link e Amigos só no mútuo', async ({
    client,
    assert,
  }) => {
    const { ana, bia } = await criarPessoas()

    const antes = await client.get(`/u/${bia.id}`).loginAs(ana)
    antes.assertTextIncludes(`action="/u/${bia.id}/seguir"`)
    antes.assertTextIncludes('aria-label="Seguir Bia Lima"')
    antes.assertTextIncludes(`href="/u/${bia.id}/seguidores"`)
    antes.assertTextIncludes(`href="/u/${bia.id}/seguindo"`)
    assert.notInclude(antes.text(), 'Editar perfil')
    assert.notInclude(antes.text(), 'Amigos')

    // Bia segue Ana, mas Ana não segue Bia: ainda não são amigos
    await service.seguir(bia.id, ana.id)
    const soEla = await client.get(`/u/${bia.id}`).loginAs(ana)
    assert.notInclude(soEla.text(), 'Amigos')

    await service.seguir(ana.id, bia.id)
    const mutuo = await client.get(`/u/${bia.id}`).loginAs(ana)
    mutuo.assertTextIncludes('aria-label="Deixar de seguir Bia Lima"')
    mutuo.assertTextIncludes(`action="/u/${bia.id}/seguir?_method=DELETE"`)
    mutuo.assertTextIncludes('Amigos')

    // No próprio perfil: sem tecla de seguir nem etiqueta
    const meu = await client.get(`/u/${ana.id}`).loginAs(ana)
    meu.assertTextIncludes('Editar perfil')
    assert.notInclude(meu.text(), 'aria-label="Seguir')
    assert.notInclude(meu.text(), 'Amigos')
  })
})
