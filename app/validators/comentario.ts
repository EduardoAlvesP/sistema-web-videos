import vine from '@vinejs/vine'

/** Comentário em review (T28): 1 a 500 caracteres depois do trim. Sem edição nesta versão. */
export const comentarioValidator = vine.create({
  texto: vine.string().trim().minLength(1).maxLength(500),
})
