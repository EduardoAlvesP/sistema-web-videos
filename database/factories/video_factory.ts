import factory from '@adonisjs/lucid/factories'
import { fakerPT_BR as faker } from '@faker-js/faker'
import Video from '#models/video'
import { CanalFactory } from '#database/factories/canal_factory'
import { RegistroFactory } from '#database/factories/registro_factory'
import { UserFactory } from '#database/factories/user_factory'

const CARACTERES_YOUTUBE = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'

export const CATEGORIAS = ['Educação', 'Ciência e tecnologia', 'Música', 'Entretenimento', 'Jogos']

/**
 * Vídeo fictício: youtube_id de 11 caracteres no alfabeto do YouTube.
 * O id é aleatório, então o player e a capa não carregam; para demonstração
 * use o DemoSeeder, que tem vídeos reais.
 */
export const VideoFactory = factory
  .define(Video, () => {
    const youtubeId = faker.string.fromCharacters(CARACTERES_YOUTUBE, 11)
    return {
      youtubeId,
      titulo: faker.lorem.sentence({ min: 3, max: 8 }).replace(/\.$/, ''),
      duracaoSegundos: faker.number.int({ min: 60, max: 3600 }),
      categoriaYoutube: faker.helpers.arrayElement(CATEGORIAS),
      thumbnail: `https://i.ytimg.com/vi/${youtubeId}/hqdefault.jpg`,
    }
  })
  .relation('canal', () => CanalFactory)
  .relation('publicador', () => UserFactory)
  .relation('registros', () => RegistroFactory)
  .build()
