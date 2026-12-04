import factory from '@adonisjs/lucid/factories'
import { fakerPT_BR as faker } from '@faker-js/faker'
import Canal from '#models/canal'
import { VideoFactory } from '#database/factories/video_factory'

/** Canal com @handle no youtube_id, como o oEmbed devolve (ver YoutubeClient). */
export const CanalFactory = factory
  .define(Canal, () => {
    const nome = faker.company.name()
    return {
      nome,
      youtubeId: `@${faker.string.alphanumeric({ length: 10 })}`,
    }
  })
  .relation('videos', () => VideoFactory)
  .build()
