import vine from '@vinejs/vine'
import { TAMANHO_CODIGO } from '#services/sala_service'

/** Chat da sala (T36): texto obrigatório, 1 a 500 caracteres sem espaços nas pontas. */
export const mensagemSalaValidator = vine.create({
  texto: vine.string().trim().minLength(1).maxLength(500),
})

/**
 * Comando do host: tocando/pausado + segundo do vídeo. Teto de 24h só para barrar
 * número absurdo (o banco guarda int).
 */
export const estadoSalaValidator = vine.create({
  estado: vine.enum(['tocando', 'pausado'] as const),
  segundo: vine.number().min(0).max(86_400),
})

/** Campo "colar código" do detalhe do vídeo. */
export const codigoSalaValidator = vine.create({
  codigo: vine
    .string()
    .trim()
    .toUpperCase()
    .fixedLength(TAMANHO_CODIGO)
    .regex(/^[A-Z0-9]+$/),
})
