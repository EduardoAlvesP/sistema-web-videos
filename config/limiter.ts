import { defineConfig, stores } from '@adonisjs/limiter'

/**
 * Rate limiting (login, cadastro e chat da sala). Store em MEMÓRIA: não precisa de migration nem de
 * serviço extra. Os contadores vivem no processo do Node e zeram quando ele reinicia.
 *
 * Em produção com vários processos/instâncias cada um teria o próprio contador; aí o
 * certo é trocar para o Redis (@adonisjs/redis + stores.redis({ connectionName: 'main' })).
 */
const limiterConfig = defineConfig({
  default: 'memory',
  stores: {
    memory: stores.memory({}),
  },
})

export default limiterConfig

declare module '@adonisjs/limiter/types' {
  export interface LimitersList extends InferLimiters<typeof limiterConfig> {}
}
