import Canal from '#models/canal'
import Registro from '#models/registro'
import Review from '#models/review'
import User from '#models/user'
import Video from '#models/video'
import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import db from '@adonisjs/lucid/services/db'
import { DateTime } from 'luxon'

async function criarCenario() {
  const user = await User.create({
    nome: 'Ana Perfil',
    email: 'ana@teste.com',
    password: 'senha12345',
    bio: 'Gosto de documentários.',
  })
  const outro = await User.create({ nome: 'Bia', email: 'bia@teste.com', password: 'senha12345' })
  const canal = await Canal.create({ youtubeId: '@CanalPerfil', nome: 'Canal Perfil' })
  const v1 = await Video.create({
    youtubeId: 'perfilvid01',
    titulo: 'Vídeo Um',
    canalId: canal.id,
    publicadoPor: user.id,
  })
  const v2 = await Video.create({
    youtubeId: 'perfilvid02',
    titulo: 'Vídeo Dois',
    canalId: canal.id,
    publicadoPor: outro.id,
  })
  return { user, outro, canal, v1, v2 }
}

test.group('Perfil: visualizar (T14)', (group) => {
  group.setup(() => testUtils.httpServer().start())
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('visitante vai para o login', async ({ client }) => {
    const { user } = await criarCenario()
    for (const url of [`/u/${user.id}`, '/perfil/editar']) {
      const resposta = await client.get(url).redirects(0)
      resposta.assertHeader('location', '/login')
    }
    const salvar = await client.put('/perfil').form({ nome: 'X' }).withCsrfToken().redirects(0)
    salvar.assertHeader('location', '/login')
  })

  test('id inexistente dá 404', async ({ client }) => {
    const { user } = await criarCenario()
    const resposta = await client.get('/u/999999').loginAs(user)
    resposta.assertStatus(404)
  })

  test('mostra nome, bio, matrícula e as contagens certas', async ({ client, assert }) => {
    const { user, outro, v1, v2 } = await criarCenario()
    const hoje = DateTime.now()
    const r1 = await Registro.create({
      userId: user.id,
      videoId: v1.id,
      dataAssistido: hoje,
      nota: 4,
    })
    await Registro.create({ userId: user.id, videoId: v2.id, dataAssistido: hoje, nota: 5 })
    await Registro.create({ userId: user.id, videoId: v2.id, dataAssistido: hoje, nota: null })
    await Review.create({ registroId: r1.id, texto: 'Muito bom' })
    // nota de outra pessoa não entra na média dela
    await Registro.create({ userId: outro.id, videoId: v1.id, dataAssistido: hoje, nota: 1 })
    await db.table('seguidores').insert({ seguidor_id: outro.id, seguido_id: user.id })

    const resposta = await client.get(`/u/${user.id}`).loginAs(user)
    resposta.assertStatus(200)
    resposta.assertTextIncludes('Ana Perfil')
    resposta.assertTextIncludes('Gosto de documentários.')
    resposta.assertTextIncludes(`MATRÍCULA ${String(user.id).padStart(4, '0')}`)
    const html = resposta.text()
    // vídeos arquivados 1, fichas escritas 1, média (4 + 5) / 2 = 4,5
    conferirDado(html, 'Vídeos arquivados', '1')
    conferirDado(html, 'Fichas escritas', '1')
    resposta.assertTextIncludes('4,5')
    resposta.assertTextIncludes('3 no total') // assistidos
    assert.match(html, /<span[^>]*>\s*1\s*<\/span>\s*<span[^>]*>\s*seguidor\s*<\/span>/)
    resposta.assertTextIncludes('Editar perfil')
  })

  test('sem nota: média aparece como "Ainda sem notas"', async ({ client }) => {
    const { user, v1 } = await criarCenario()
    await Registro.create({
      userId: user.id,
      videoId: v1.id,
      dataAssistido: DateTime.now(),
      nota: null,
    })
    const resposta = await client.get(`/u/${user.id}`).loginAs(user)
    resposta.assertTextIncludes('Ainda sem notas')
  })

  test('perfil de outra pessoa: sem teclas de editar e sem carimbo', async ({ client, assert }) => {
    const { user, outro } = await criarCenario()
    outro.papel = 'admin'
    await outro.save()
    const resposta = await client.get(`/u/${outro.id}`).loginAs(user)
    resposta.assertStatus(200)
    assert.notInclude(resposta.text(), 'Editar perfil')
    assert.notInclude(resposta.text(), 'ADMIN')
    assert.notInclude(resposta.text(), 'Trocar as fitas')
  })

  test('/dashboard leva ao perfil do usuário logado', async ({ client }) => {
    const { user } = await criarCenario()
    const resposta = await client.get('/dashboard').loginAs(user).redirects(0)
    resposta.assertHeader('location', `/u/${user.id}`)
  })
})

test.group('Perfil: editar (T14)', (group) => {
  group.setup(() => testUtils.httpServer().start())
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('nome vazio dá erro de validação e não salva', async ({ client, assert }) => {
    const { user } = await criarCenario()
    const resposta = await client
      .put('/perfil')
      .form({ nome: '', bio: '', foto: '' })
      .header('referer', '/perfil/editar')
      .withCsrfToken()
      .loginAs(user)
      .redirects(0)
    resposta.assertStatus(302)
    resposta.assertHeader('location', '/perfil/editar')
    resposta.assertFlashMessage('inputErrorsBag', { nome: ['Preencha o campo nome'] })
    await user.refresh()
    assert.equal(user.nome, 'Ana Perfil')
  })

  test('foto precisa ser https', async ({ client }) => {
    const { user } = await criarCenario()
    const resposta = await client
      .put('/perfil')
      .form({ nome: 'Ana', foto: 'http://exemplo.com/a.png' })
      .header('referer', '/perfil/editar')
      .withCsrfToken()
      .loginAs(user)
      .redirects(0)
    resposta.assertFlashMessage('inputErrorsBag', {
      foto: ['Informe um endereço válido começando com https://'],
    })
  })

  test('dados válidos salvam e voltam ao perfil; vazios viram null', async ({ client, assert }) => {
    const { user } = await criarCenario()
    const resposta = await client
      .put('/perfil')
      .form({ nome: '  Ana Nova  ', bio: '   ', foto: 'https://exemplo.com/a.png' })
      .withCsrfToken()
      .loginAs(user)
      .redirects(0)
    resposta.assertHeader('location', `/u/${user.id}`)
    await user.refresh()
    assert.equal(user.nome, 'Ana Nova')
    assert.isNull(user.bio)
    assert.equal(user.foto, 'https://exemplo.com/a.png')
  })

  test('não há rota para editar o perfil de outra pessoa', async ({ client, assert }) => {
    const { user, outro } = await criarCenario()
    const tela = await client.get(`/u/${outro.id}/editar`).loginAs(user)
    tela.assertStatus(404)
    const salvar = await client
      .put(`/u/${outro.id}`)
      .form({ nome: 'Invadido' })
      .withCsrfToken()
      .loginAs(user)
    salvar.assertStatus(404)
    // mandar um id no corpo também não muda nada: PUT /perfil é sempre o logado
    await client.put('/perfil').form({ id: outro.id, nome: 'Ana Ok' }).withCsrfToken().loginAs(user)
    await outro.refresh()
    await user.refresh()
    assert.equal(outro.nome, 'Bia')
    assert.equal(user.nome, 'Ana Ok')
  })
})

/** Confere o valor de uma linha da ficha de dados (<dt> seguido do <dd>). */
function conferirDado(html: string, rotulo: string, valor: string) {
  const re = new RegExp(`${rotulo}</dt>\\s*<dd[^>]*>\\s*${valor}\\s*</dd>`)
  if (!re.test(html)) throw new Error(`"${rotulo}" deveria ser ${valor}`)
}
