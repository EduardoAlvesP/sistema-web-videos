import { CanalFactory } from '#database/factories/canal_factory'
import { RegistroFactory } from '#database/factories/registro_factory'
import { ReviewFactory } from '#database/factories/review_factory'
import { UserFactory } from '#database/factories/user_factory'
import { VideoFactory } from '#database/factories/video_factory'
import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'

const contar = (html: string, regex: RegExp) => (html.match(regex) ?? []).length

/**
 * O que dá para verificar só renderizando o HTML. Contraste, foco e alvo de toque
 * dependem de CSS e ficam no relatório do Lighthouse/axe (ver README e o commit).
 */
function conferir(html: string, assert: any, tela: string) {
  assert.include(html, '<html lang="pt-BR">', `${tela}: sem lang pt-BR`)
  assert.equal(contar(html, /<h1[\s>]/g), 1, `${tela}: deve ter um único h1`)
  assert.equal(contar(html, /<main[\s>]/g), 1, `${tela}: deve ter um único main`)
  assert.include(html, 'href="#conteudo"', `${tela}: sem link "Pular para o conteúdo"`)
  assert.include(html, 'id="conteudo"', `${tela}: o link de pular não tem destino`)
  assert.notMatch(html, /<img(?![^>]*\balt=)[^>]*>/, `${tela}: img sem alt`)
  assert.notMatch(html, /<iframe(?![^>]*\btitle=)[^>]*>/, `${tela}: iframe sem title`)

  // cada campo visível tem <label for="id"> ou aria-label
  const campos = [...html.matchAll(/<(input|select|textarea)\b([^>]*)>/g)]
  for (const [, , attrs] of campos) {
    if (
      /type=["'](hidden|submit|radio|checkbox)["']/.test(attrs) ||
      /aria-hidden="true"/.test(attrs)
    ) {
      continue
    }
    const id = attrs.match(/\bid="([^"]+)"/)?.[1]
    const rotulado =
      /aria-label=/.test(attrs) ||
      (id !== undefined && new RegExp(`<label[^>]*for="${id}"`).test(html))
    assert.isTrue(rotulado, `${tela}: campo sem label (${attrs.trim().slice(0, 60)})`)
  }
}

test.group('Acessibilidade: o que o HTML garante', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('login', async ({ client, assert }) => {
    const resposta = await client.get('/login')
    resposta.assertStatus(200)
    conferir(resposta.text(), assert, 'login')
  })

  test('buscar vídeos, detalhe do vídeo e perfil', async ({ client, assert }) => {
    const user = await UserFactory.create()
    const canal = await CanalFactory.create()
    const video = await VideoFactory.merge({ canalId: canal.id, publicadoPor: user.id }).create()
    const registro = await RegistroFactory.merge({ userId: user.id, videoId: video.id }).create()
    await ReviewFactory.merge({ registroId: registro.id }).create()

    for (const [tela, url] of [
      ['buscar', '/videos'],
      ['detalhe', `/videos/${video.id}`],
      ['perfil', `/u/${user.id}`],
    ]) {
      const resposta = await client.get(url).loginAs(user)
      resposta.assertStatus(200)
      conferir(resposta.text(), assert, tela)
    }
  })

  test('nota em disquetes tem texto alternativo falado', async ({ client, assert }) => {
    const user = await UserFactory.create()
    const video = await VideoFactory.merge({ publicadoPor: user.id }).with('canal', 1).create()
    await RegistroFactory.merge({ userId: user.id, videoId: video.id, nota: 4 }).create()
    const resposta = await client.get(`/videos/${video.id}`).loginAs(user)
    assert.include(resposta.text(), 'aria-label="Nota 4 de 5"')
  })

  test('página de erro também tem skip link e um único h1', async ({ client, assert }) => {
    const resposta = await client.get('/nao-existe')
    resposta.assertStatus(404)
    conferir(resposta.text(), assert, '404')
  })
})
