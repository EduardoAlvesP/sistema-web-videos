/*
|--------------------------------------------------------------------------
| Limites de requisição (rate limiting)
|--------------------------------------------------------------------------
|
| Só o login e o cadastro têm limite (ver start/routes.ts). O resto do site
| fica livre. Estouro -> 429, tratado em app/exceptions/handler.ts, que
| mostra a mensagem na própria tela.
|
*/

import limiter from '@adonisjs/limiter/services/main'

/**
 * 5 tentativas por minuto por IP, contadas separadamente para cada rota
 * (errar o login não bloqueia o cadastro e vice-versa).
 */
export const throttleAuth = limiter.define('auth', (ctx) => {
  return limiter
    .allowRequests(5)
    .every('1 minute')
    .usingKey(`${ctx.route?.pattern ?? ctx.request.url()}_${ctx.request.ip()}`)
    .limitExceeded((error) => {
      const segundos = error.response.availableIn
      error.setMessage(
        `Muitas tentativas seguidas. Aguarde ${segundos} ${segundos === 1 ? 'segundo' : 'segundos'} e tente de novo.`
      )
    })
})
