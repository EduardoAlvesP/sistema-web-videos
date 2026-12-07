import app from '@adonisjs/core/services/app'
import { defineConfig } from '@adonisjs/shield'

/**
 * Só em desenvolvimento: o Vite serve os scripts e o CSS pelo próprio servidor do Adonis
 * (mesma origem, já coberta por 'self'), mas o HMR abre um WebSocket na porta 24678.
 * O host muda conforme o ambiente (localhost, Codespaces...), por isso libera o esquema
 * ws:/wss: em vez de um host fixo. Em produção os assets vêm compilados de public/assets
 * ('self') e nada disto entra na política.
 */
const viteHmr = app.inDev ? ['ws:', 'wss:'] : []

/**
 * Security configuration using Shield.
 * Provides protection against common web vulnerabilities like CSRF,
 * XSS, clickjacking, and other security threats.
 */
const shieldConfig = defineConfig({
  /**
   * Configure CSP policies for your app. Refer documentation
   * to learn more
   */
  csp: {
    /**
     * Enable Content Security Policy headers.
     * CSP helps prevent XSS attacks by controlling which resources can be loaded.
     */
    enabled: true,

    /**
     * CSP directives define the allowed sources for different resource types.
     * Example: { defaultSrc: ["'self'"], scriptSrc: ["'self'", "'unsafe-inline'"] }
     */
    directives: {
      defaultSrc: ["'self'"],
      // 'unsafe-eval': o Alpine avalia as expressões (x-data, x-on...) com new Function.
      // Para tirar, trocar pelo build CSP do Alpine (@alpinejs/csp), que exige mover a
      // lógica inline para Alpine.data(...). Sem script inline: nada de 'unsafe-inline'.
      // https://www.youtube.com: IFrame API do YouTube (iframe_api + www-widgetapi), usada
      // pela watch party (T36) para controlar play/pause/seek do player.
      scriptSrc: ["'self'", "'unsafe-eval'", 'https://www.youtube.com'],
      // 'unsafe-inline': ainda há atributos style="..." nas views (player 16:9 no
      // detalhe do vídeo, espaçamento dos disquetes) e o Vite injeta <style> em dev.
      styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
      fontSrc: ["'self'", 'https://fonts.gstatic.com'],
      // data: cobre SVGs embutidos; ytimg/img.youtube são as thumbnails dos vídeos.
      // https: (qualquer host com HTTPS) por causa da foto de perfil, que é uma URL
      // livre digitada pelo usuário (T14). O validator só aceita https, e imagem não
      // executa código; http: continua bloqueado. Os hosts do YouTube ficam listados
      // para deixar explícito de onde vêm as thumbnails.
      imgSrc: ["'self'", 'data:', 'https:', 'https://i.ytimg.com', 'https://img.youtube.com'],
      // player embed do YouTube
      frameSrc: ['https://www.youtube.com', 'https://www.youtube-nocookie.com'],
      // 'self' também cobre o SSE da watch party (EventSource em /__transmit/events)
      connectSrc: ["'self'", ...viteHmr],
      objectSrc: ["'none'"],
      baseUri: ["'self'"],
      formAction: ["'self'"],
      frameAncestors: ["'none'"],
    },

    /**
     * When true, CSP violations are reported but not enforced.
     * Useful for testing CSP policies before enforcing them.
     */
    reportOnly: false,
  },

  /**
   * Configure CSRF protection options. Refer documentation
   * to learn more
   */
  csrf: {
    /**
     * Enable CSRF protection.
     * Protects against Cross-Site Request Forgery attacks.
     */
    enabled: true,

    /**
     * Routes that should be excluded from CSRF protection.
     * Useful for webhooks or API endpoints that use other auth methods.
     */
    exceptRoutes: [],

    /**
     * Enable XSRF-TOKEN cookie for JavaScript frameworks.
     * When enabled, the CSRF token is available to client-side code.
     */
    enableXsrfCookie: false,

    /**
     * HTTP methods that require CSRF token validation.
     * GET, HEAD, and OPTIONS are safe methods and don't need protection.
     */
    methods: ['POST', 'PUT', 'PATCH', 'DELETE'],
  },

  /**
   * Control how your website should be embedded inside
   * iFrames
   */
  xFrame: {
    /**
     * Enable X-Frame-Options header.
     * Helps prevent clickjacking attacks.
     */
    enabled: true,

    /**
     * Frame embedding policy.
     * It can block all framing with 'DENY' or allow same-origin framing
     * with 'SAMEORIGIN'.
     */
    action: 'DENY',
  },

  /**
   * Force browser to always use HTTPS
   */
  hsts: {
    /**
     * Enable HTTP Strict Transport Security.
     * Tells browsers to always use HTTPS for this site.
     */
    enabled: true,

    /**
     * How long browsers should remember to use HTTPS.
     * After this period, browsers may try HTTP again.
     */
    maxAge: '180 days',
  },

  /**
   * Disable browsers from sniffing the content type of a
   * response and always rely on the "content-type" header.
   */
  contentTypeSniffing: {
    /**
     * Enable X-Content-Type-Options: nosniff header.
     * Prevents MIME type sniffing which can lead to security vulnerabilities.
     */
    enabled: true,
  },
})

export default shieldConfig
