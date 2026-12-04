import vine from '@vinejs/vine'

/**
 * Editar perfil (T14): nome obrigatório; bio e foto opcionais.
 * Campo vazio chega como null (bodyparser com convertEmptyStringsToNull);
 * bio só com espaços vira null depois do trim.
 */
export const perfilValidator = vine.create({
  nome: vine.string().trim().minLength(2).maxLength(80),
  bio: vine
    .string()
    .trim()
    .maxLength(280)
    .transform((bio) => bio || null)
    .nullable()
    .optional(),
  foto: vine
    .string()
    .trim()
    .url({ require_protocol: true, protocols: ['https'] })
    .nullable()
    .optional(),
})

/**
 * Vitrine (T14): até 5 ids de vídeo, na ordem da prateleira.
 * Posição vazia chega como null e é permitida; id inexistente é erro de validação.
 */
export const favoritosValidator = vine.create({
  videos: vine
    .array(
      vine
        .number()
        .withoutDecimals()
        .positive()
        .exists({ table: 'videos', column: 'id' })
        .nullable()
    )
    .maxLength(5)
    .optional(),
})
