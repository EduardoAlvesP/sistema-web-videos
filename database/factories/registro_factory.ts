import factory from '@adonisjs/lucid/factories'
import { fakerPT_BR as faker } from '@faker-js/faker'
import { DateTime } from 'luxon'
import Registro from '#models/registro'
import { ReviewFactory } from '#database/factories/review_factory'
import { UserFactory } from '#database/factories/user_factory'
import { VideoFactory } from '#database/factories/video_factory'

/** "Assisti": data nos últimos 60 dias e nota 1..5 ou sem nota (null). */
export const RegistroFactory = factory
  .define(Registro, () => ({
    dataAssistido: DateTime.fromJSDate(faker.date.recent({ days: 60 })).startOf('day'),
    nota: faker.helpers.arrayElement([1, 2, 3, 4, 5, null]),
  }))
  .relation('user', () => UserFactory)
  .relation('video', () => VideoFactory)
  .relation('review', () => ReviewFactory)
  .build()
