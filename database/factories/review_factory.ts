import factory from '@adonisjs/lucid/factories'
import { fakerPT_BR as faker } from '@faker-js/faker'
import Review from '#models/review'
import { RegistroFactory } from '#database/factories/registro_factory'

/** Texto de 1 a 3 frases; a review sempre pertence a um registro. */
export const ReviewFactory = factory
  .define(Review, () => ({
    texto: faker.lorem.sentences({ min: 1, max: 3 }),
  }))
  .relation('registro', () => RegistroFactory)
  .build()
