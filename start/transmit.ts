/*
|--------------------------------------------------------------------------
| Tempo real da watch party (T36): @adonisjs/transmit (SSE)
|--------------------------------------------------------------------------
|
| O servidor empurra eventos pelo canal `sala/:codigo` (EventSource, mesma
| origem: o connect-src 'self' do CSP já cobre). O caminho de volta (host
| mudando o estado, chat) é POST normal, nas rotas de start/routes.ts.
|
| A rota de assinatura exige login, e o canal só é liberado para quem está
| na sala agora. O cliente manda o token CSRF no header (o Shield protege
| todo POST, inclusive __transmit/subscribe e __transmit/unsubscribe).
|
*/

import { middleware } from '#start/kernel'
import SalaService from '#services/sala_service'
import transmit from '@adonisjs/transmit/services/main'
import type { HttpContext } from '@adonisjs/core/http'

transmit.registerRoutes((route) => {
  if (route.getPattern() === '__transmit/subscribe') {
    route.middleware(middleware.auth())
  }
})

const salas = new SalaService()

transmit.authorize<{ codigo: string }>('sala/:codigo', async (ctx: HttpContext, { codigo }) => {
  const user = ctx.auth.user
  if (!user) return false
  const sala = await salas.buscar(codigo)
  if (!sala || sala.encerrada) return false
  return salas.ehParticipante(sala.id, user.id)
})
