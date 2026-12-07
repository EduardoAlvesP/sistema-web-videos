import { BaseSchema } from '@adonisjs/lucid/schema'

/** Chat da sala (T36). Texto de até 500 caracteres (o validator também limita). */
export default class extends BaseSchema {
  protected tableName = 'mensagens_sala'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.increments('id').notNullable()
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
      table.string('texto', 500).notNullable()
      table.timestamp('created_at').notNullable()

      table.index(['sala_id', 'created_at'])
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
