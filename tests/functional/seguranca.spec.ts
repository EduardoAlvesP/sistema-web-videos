import { test } from '@japa/runner'

test.group('Content Security Policy', () => {
  test('as páginas saem com a política de CSP', async ({ client, assert }) => {
    const resposta = await client.get('/login')
    resposta.assertStatus(200)
    const csp = resposta.header('content-security-policy')
    assert.include(csp, "default-src 'self'")
    assert.include(csp, "script-src 'self' 'unsafe-eval'")
    assert.include(csp, 'frame-src https://www.youtube.com https://www.youtube-nocookie.com')
    assert.include(csp, 'img-src')
    assert.include(csp, 'https://i.ytimg.com')
    // foto de perfil por URL (T14): qualquer imagem https
    assert.match(csp ?? '', /img-src [^;]*https: /)
    assert.include(csp, 'font-src')
    assert.include(csp, 'https://fonts.gstatic.com')
  })

  test('o WebSocket do HMR (Vite) só é liberado em desenvolvimento', async ({ client, assert }) => {
    const resposta = await client.get('/login')
    const csp = resposta.header('content-security-policy')
    assert.include(csp, "connect-src 'self'")
    assert.notInclude(csp, 'ws:')
  })
})
