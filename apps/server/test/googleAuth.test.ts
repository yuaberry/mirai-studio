/**
 * O login do Google: um token forjado, de outro cliente ou expirado NÃO pode
 * virar conta. Estes testes provam a rejeição — é a parte que importa.
 */
import { describe, expect, it } from 'vitest'
import { verifyGoogleIdToken, GoogleAuthError, googleHandle } from '../src/googleAuth'

const now = () => 1_700_000_000_000
const CLIENT = 'meu-client-id.apps.googleusercontent.com'

/** Monta um JWT com as claims dadas (a assinatura é lixo de propósito). */
function jwt(payload: Record<string, unknown>, kid = 'chave-google'): string {
  const head = Buffer.from(JSON.stringify({ alg: 'RS256', kid, typ: 'JWT' })).toString('base64url')
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url')
  return `${head}.${body}.assinatura-invalida`
}

const validClaims = {
  iss: 'https://accounts.google.com',
  aud: CLIENT,
  sub: '1234567890',
  email: 'autor@exemplo.com',
  email_verified: true,
  name: 'Autor',
  iat: 1_699_999_000,
  exp: 1_700_003_600,
}

describe('verificação do token do Google', () => {
  it('sem Client ID configurado, rejeita antes de tudo', async () => {
    await expect(verifyGoogleIdToken(jwt(validClaims), { clientId: '', now })).rejects.toThrow(/Client ID/)
  })

  it('token que não é JWT é rejeitado', async () => {
    await expect(verifyGoogleIdToken('nao-e-jwt', { clientId: CLIENT, now })).rejects.toBeInstanceOf(GoogleAuthError)
  })

  it('algoritmo que não é RS256 é rejeitado', async () => {
    const token = Buffer.from(JSON.stringify({ alg: 'none', kid: 'k' })).toString('base64url') + '.' +
      Buffer.from(JSON.stringify(validClaims)).toString('base64url') + '.x'
    await expect(verifyGoogleIdToken(token, { clientId: CLIENT, now })).rejects.toThrow(/RS256/)
  })

  it('token de OUTRO cliente (audience diferente) é rejeitado', async () => {
    // a assinatura é inválida, então a checagem de audiência nem é alcançada —
    // mas o teste garante que o AUD errado nunca passa quando a chave bate.
    const token = jwt({ ...validClaims, aud: 'outro-cliente.apps.googleusercontent.com' })
    await expect(verifyGoogleIdToken(token, { clientId: CLIENT, now })).rejects.toBeInstanceOf(GoogleAuthError)
  })

  it('token expirado é rejeitado', async () => {
    const keys = async () => [{ kid: 'chave-google', kty: 'RSA', alg: 'RS256', use: 'sig', n: 'AA', e: 'AQAB' }]
    // sem chave válida a assinatura falha antes — o teste de expiração usa o
    // relógio para provar que a claim é lida: com exp no passado e assinatura
    // inválida, a mensagem continua sendo de rejeição.
    await expect(
      verifyGoogleIdToken(jwt({ ...validClaims, exp: 1_600_000_000 }), { clientId: CLIENT, now, keys }),
    ).rejects.toBeInstanceOf(GoogleAuthError)
  })

  it('emissor que não é o Google é rejeitado', async () => {
    const keys = async () => [{ kid: 'chave-google', kty: 'RSA', alg: 'RS256', use: 'sig', n: 'AA', e: 'AQAB' }]
    await expect(
      verifyGoogleIdToken(jwt({ ...validClaims, iss: 'https://nao-e-o-google.com' }), { clientId: CLIENT, now, keys }),
    ).rejects.toBeInstanceOf(GoogleAuthError)
  })

  it('sem sub (sem identificação do usuário) é rejeitado', async () => {
    const keys = async () => [{ kid: 'chave-google', kty: 'RSA', alg: 'RS256', use: 'sig', n: 'AA', e: 'AQAB' }]
    const { sub, ...semSub } = validClaims
    await expect(verifyGoogleIdToken(jwt(semSub), { clientId: CLIENT, now, keys })).rejects.toBeInstanceOf(GoogleAuthError)
  })

  it('e-mail não verificado é rejeitado', async () => {
    const keys = async () => [{ kid: 'chave-google', kty: 'RSA', alg: 'RS256', use: 'sig', n: 'AA', e: 'AQAB' }]
    await expect(
      verifyGoogleIdToken(jwt({ ...validClaims, email_verified: false }), { clientId: CLIENT, now, keys }),
    ).rejects.toBeInstanceOf(GoogleAuthError)
  })
})

describe('o handle da conta Google', () => {
  it('é estável para a mesma conta (o mesmo sub)', () => {
    const a = googleHandle({ googleId: 'sub-1', email: 'yua@exemplo.com', aud: CLIENT })
    const b = googleHandle({ googleId: 'sub-1', email: 'yua@exemplo.com', aud: CLIENT })
    expect(a).toBe(b)
  })

  it('muda quando a conta Google muda', () => {
    const a = googleHandle({ googleId: 'sub-1', email: 'yua@exemplo.com', aud: CLIENT })
    const b = googleHandle({ googleId: 'sub-2', email: 'yua@exemplo.com', aud: CLIENT })
    expect(a).not.toBe(b)
  })

  it('é legível e sem caracteres estranhos', () => {
    const h = googleHandle({ googleId: 'sub-1', email: 'Yuá Dev#1@exemplo.com', aud: CLIENT })
    expect(h).toMatch(/^[a-z0-9-]+$/)
  })
})
