import vine from '@vinejs/vine'

/**
 * Perfil modular: só o FORMATO do que a tela de edição envia (modulos[0][tipo]...).
 * Cada item é um objeto com `tipo`; os outros campos passam como vieram e o
 * PerfilModulosService decide o que fica (tipos, máximos, campos por tipo, comprimentos).
 * O teto de 30 itens só protege contra corpo gigante; o limite real (8) é regra do service.
 * Lista ausente = nenhum módulo.
 */
export const perfilModulosValidator = vine.create({
  modulos: vine
    .array(vine.object({ tipo: vine.string().trim().maxLength(40) }).allowUnknownProperties())
    .maxLength(30)
    .optional(),
})
