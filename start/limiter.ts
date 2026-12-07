/*
|--------------------------------------------------------------------------
| Limites de requisição (rate limiting)
|--------------------------------------------------------------------------
|
| Login e cadastro (throttleAuth) e o chat da sala (throttleChatSala) têm limite
| (ver start/routes.ts). O resto do site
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

/**
 * Chat da watch party (T36): 10 mensagens por minuto por pessoa (em todas as salas).
 * Estouro -> 429; a tela mostra o aviso no próprio chat.
 */
export const throttleChatSala = limiter.define('chatSala', (ctx) => {
  return limiter
    .allowRequests(10)
    .every('1 minute')
    .usingKey(`chat_sala_${ctx.auth.user?.id ?? ctx.request.ip()}`)
    .limitExceeded((error) => {
      const segundos = error.response.availableIn
      error.setMessage(
        `Calma! Muitas mensagens seguidas. Aguarde ${segundos} ${segundos === 1 ? 'segundo' : 'segundos'}.`
      )
    })
})
