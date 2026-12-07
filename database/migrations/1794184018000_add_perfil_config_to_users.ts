import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Perfil modular: quais módulos o dono do perfil mostra e em que ordem.
 * NULL = "usar o padrão". O formato do JSON (versao + modulos) e as regras
 * ficam documentados em app/services/perfil_modulos_service.ts.
 */
export default class extends BaseSchema {
  protected tableName = 'users'

  async up() {
    this.schema.alterTable(this.tableName, (table) => {
      table.jsonb('perfil_config').nullable()
    })
  }

  async down() {
    this.schema.alterTable(this.tableName, (table) => {
      table.dropColumn('perfil_config')
    })
  }
}
