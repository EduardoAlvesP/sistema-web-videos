import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import hash from '@adonisjs/core/services/hash'
import { RegistroFactory } from '#database/factories/registro_factory'
import { SENHA_PADRAO, UserFactory } from '#database/factories/user_factory'
import { VideoFactory } from '#database/factories/video_factory'

test.group('Factories (T35)', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('usuário comum e admin, com senha padrão e e-mails únicos', async ({ assert }) => {
    const [a, b] = await UserFactory.createMany(2)
    const admin = await UserFactory.apply('admin').create()
    assert.equal(a.papel, 'usuario')
    assert.equal(admin.papel, 'admin')
    assert.notEqual(a.email, b.email)
    assert.isTrue(await hash.verify(a.password, SENHA_PADRAO))
  })

  test('vídeo com canal e publicador, youtube_id de 11 caracteres', async ({ assert }) => {
    const video = await VideoFactory.with('canal').with('publicador').create()
    assert.lengthOf(video.youtubeId, 11)
    assert.isNotNull(video.canalId)
    assert.isNotNull(video.publicadoPor)
    assert.include(video.thumbnail!, video.youtubeId)
  })

  test('registro com review, nota entre 1 e 5 ou nula', async ({ assert }) => {
    const registros = await RegistroFactory.with('user')
      .with('video', 1, (v) => v.with('canal'))
      .with('review')
      .createMany(5)
    for (const r of registros) {
      assert.isTrue(r.nota === null || (r.nota >= 1 && r.nota <= 5))
      assert.isAbove(r.review.texto.length, 0)
    }
  })
})
