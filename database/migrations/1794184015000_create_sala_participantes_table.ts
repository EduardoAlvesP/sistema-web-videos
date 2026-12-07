import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Quem está (ou esteve) numa sala (T36). Uma linha por pessoa: sair preenche `saiu_em`;
 * voltar zera `saiu_em` e renova `entrou_em`. "Presente" = saiu_em nulo.
 * O host novo, quando o atual sai, é o presente com o `entrou_em` mais antigo.
 */
export default class extends BaseSchema {
  protected tableName = 'sala_participantes'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table
        .integer('sala_id')
        .unsigned()
        .notNullable()
        .references('id')
        .inTable('salas')
        .onDelete('CASCADE')
      table
        .integer('user_id')
        .unsigned()
        .notNullable()
        .references('id')
        .inTable('users')
        .onDelete('CASCADE')
      table.timestamp('entrou_em').notNullable().defaultTo(this.now())
      table.timestamp('saiu_em').nullable()

      table.primary(['sala_id', 'user_id'])
      table.index(['user_id'])
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
