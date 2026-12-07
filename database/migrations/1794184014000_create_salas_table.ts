import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Watch party (T36): uma sala assiste UM vídeo junto. Só o host muda o estado do player;
 * `segundo` + `atualizado_em` dizem onde o vídeo estava no último comando do host, e quem
 * entra no meio calcula a posição a partir daí (ver SalaService.posicaoAtual).
 */
export default class extends BaseSchema {
  protected tableName = 'salas'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.increments('id').notNullable()
      // código curto que as pessoas trocam entre si (ex.: K7PQ2M); sempre maiúsculo
      table.string('codigo', 12).notNullable().unique()
      table
        .integer('video_id')
        .unsigned()
        .notNullable()
        .references('id')
        .inTable('videos')
        .onDelete('CASCADE')
      table
        .integer('host_id')
        .unsigned()
        .notNullable()
        .references('id')
        .inTable('users')
        .onDelete('CASCADE')
      table.string('estado', 10).notNullable().defaultTo('pausado')
      table.integer('segundo').notNullable().defaultTo(0)
      table.timestamp('atualizado_em').notNullable().defaultTo(this.now())
      table.timestamp('encerrada_em').nullable()

      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()

      table.check(`estado in ('tocando', 'pausado')`, [], 'salas_estado_check')
      table.check('segundo >= 0', [], 'salas_segundo_check')
      table.check('codigo = upper(codigo)', [], 'salas_codigo_maiusculo')
      table.index(['video_id'])
      table.index(['host_id'])
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
