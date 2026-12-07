import { Exception } from '@adonisjs/core/exceptions'

/**
 * Ação proibida para o usuário logado (não é o dono, não é admin etc.).
 * Vira a página 403 estilizada, com a mensagem como explicação.
 */
export default class AcessoNegadoException extends Exception {
  static status = 403
  static code = 'E_ACESSO_NEGADO'
}
