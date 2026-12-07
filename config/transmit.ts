import { defineConfig } from '@adonisjs/transmit'

/**
 * SSE da watch party (T36). Ping a cada 30s mantém a conexão viva atrás de proxies
 * (Codespaces, por exemplo) que derrubam conexões paradas.
 *
 * Sem transporte: os eventos só chegam a quem está conectado no MESMO processo. Com
 * várias instâncias, ligar o Redis aqui (transports.redis), como no limiter.
 */
export default defineConfig({
  pingInterval: '30s',
  transport: null,
})
