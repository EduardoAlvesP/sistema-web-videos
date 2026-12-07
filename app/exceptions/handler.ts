import app from '@adonisjs/core/services/app'
import { errors as limiterErrors } from '@adonisjs/limiter'
import { type HttpContext, ExceptionHandler } from '@adonisjs/core/http'
import type { StatusPageRange, StatusPageRenderer } from '@adonisjs/core/types/http'

/**
 * Rotas com throttleAuth (start/limiter.ts) -> tela renderizada no 429
 */
const TELAS_COM_LIMITE: Record<string, string> = {
  '/login': 'pages/auth/login',
  '/signup': 'pages/auth/signup',
}

export default class HttpExceptionHandler extends ExceptionHandler {
  /**
   * In debug mode, the exception handler will display verbose errors
   * with pretty printed stack traces.
   */
  protected debug = app.inDev

  /**
   * Páginas de status valem em todos os ambientes: nunca aparece stack, caminho
   * ou mensagem interna na tela (a causa fica no log do servidor).
   */
  protected renderStatusPages = true

  /**
   * Status pages is a collection of error code range and a callback
   * to return the HTML contents to send as a response.
   */
  protected statusPages: Record<StatusPageRange, StatusPageRenderer> = {
    '403': (error, { view }) => {
      // token CSRF vencido também chega como 403: tem mensagem própria
      if (error.code === 'E_BAD_CSRF_TOKEN') return view.render('pages/errors/csrf')
      // só o AcessoNegadoException traz mensagem escrita para o usuário
      const motivo = error.code === 'E_ACESSO_NEGADO' ? error.message : null
      return view.render('pages/errors/forbidden', { motivo })
    },
    '404': (_error, { view }) => view.render('pages/errors/not_found'),
    '429': (_error, { view }) => view.render('pages/errors/too_many_requests'),
    // a causa do 5xx fica no log do servidor (com stack); a tela nunca a mostra
    '500..599': (_error, { view }) => view.render('pages/errors/server_error'),
  }

  /**
   * The method is used for handling errors and returning
   * response to the client
   */
  async handle(error: unknown, ctx: HttpContext) {
    // Rate limit no login/cadastro: em vez do texto cru, a própria tela com o erro e status 429
    if (error instanceof limiterErrors.E_TOO_MANY_REQUESTS && ctx.request.accepts(['html'])) {
      const pagina = TELAS_COM_LIMITE[ctx.route?.pattern ?? '']
      if (pagina) {
        const headers = error.getDefaultHeaders()
        Object.entries(headers).forEach(([nome, valor]) => ctx.response.header(nome, valor))
        // share (e não render data): o alerta fica no layout, que é componente e não vê os dados da página
        ctx.view.share({ erroLimite: error.getResponseMessage(ctx) })
        const html = await ctx.view.render(pagina)
        return ctx.response.status(error.status).send(html)
      }
    }
    return super.handle(error, ctx)
  }

  /**
   * The method is used to report error to the logging service or
   * the a third party error monitoring service.
   *
   * @note You should not attempt to send a response from this method.
   */
  async report(error: unknown, ctx: HttpContext) {
    return super.report(error, ctx)
  }
}
