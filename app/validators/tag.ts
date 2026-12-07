import vine from '@vinejs/vine'
import { problemaNasTags, separarTags } from '#services/tag_service'

/**
 * Confere a lista inteira (separada por vírgula) com as mesmas regras do TagService:
 * no máximo 5, cada uma com 2 a 24 caracteres de letras, números, espaço e hífen.
 */
const tagsValidas = vine.createRule((valor, _opcoes, campo) => {
  if (typeof valor !== 'string') return
  const problema = problemaNasTags(separarTags(valor))
  if (problema) campo.report(problema, 'tags', campo)
})

/** Editar tags do vídeo (T27). Campo vazio = tirar todas. */
export const tagsValidator = vine.create({
  tags: vine.string().maxLength(500).use(tagsValidas()).optional(),
})
