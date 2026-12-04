import factory from '@adonisjs/lucid/factories'
import { fakerPT_BR as faker } from '@faker-js/faker'
import User from '#models/user'
import { RegistroFactory } from '#database/factories/registro_factory'
import { VideoFactory } from '#database/factories/video_factory'

/** Senha de todas as contas geradas (só para desenvolvimento e testes). */
export const SENHA_PADRAO = '12345678'

// faker não garante e-mail único; o contador garante dentro do processo
let sequencia = 0

/**
 * Usuário comum com senha "12345678" (o hook do withAuthFinder faz o hash).
 * Admin: UserFactory.apply('admin').create()
 */
export const UserFactory = factory
  .define(User, () => {
    const nome = faker.person.fullName()
    sequencia++
    return {
      nome,
      email: `${faker.internet.username({ firstName: nome }).toLowerCase()}.${Date.now()}${sequencia}@exemplo.test`,
      password: SENHA_PADRAO,
      papel: 'usuario',
      bio: null,
      foto: null,
    }
  })
  .state('admin', (user) => {
    user.papel = 'admin'
  })
  .relation('registros', () => RegistroFactory)
  .relation('videosPublicados', () => VideoFactory)
  .build()
