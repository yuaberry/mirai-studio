/**
 * googleAuth — verificação REAL do token de login do Google.
 *
 * POR QUE ASSIM (e não com um "segredo" no código)
 * -------------------------------------------------
 * O login do Google no app usa o **Google Identity Services**: o usuário
 * escolhe a conta e o Google devolve um **ID token (JWT)**. Esse token é
 * ASSINADO pelo Google, e a assinatura pode ser verificada com a chave
 * PÚBLICA do Google — baixada de `https://www.googleapis.com/oauth2/v3/certs`.
 *
 * Ou seja: não existe segredo no repositório. O que existe é:
 *   · o CLIENT ID (público por natureza — identifica o app, não o usuário),
 *     que o dono do Mirai Studio cria no Google Cloud Console e cola em
 *     Settings. Sem ele o botão do Google explica o que fazer.
 *   · a verificação da assinatura, do emissor (`accounts.google.com`), do
 *     público (o client ID esperado) e da expiração.
 *
 * NADA de "login do Google" decorativo: um token forjado, expirado ou de
 * outro cliente é rejeitado aqui, antes de virar uma conta.
 */
import { createHash } from 'node:crypto'

/** O que o Google devolve quando o token é válido. */
export interface GoogleIdentity {
  /** O `sub` do Google — o identificante estável da conta. */
  googleId: string
  email: string
  name?: string
  picture?: string
  /** O `aud` (client id) que o token declara. */
  aud: string
}

export class GoogleAuthError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'GoogleAuthError'
  }
}

/** As chaves públicas do Google (rotacionadas — o cache é curto). */
const CERTS_URL = 'https://www.googleapis.com/oauth2/v3/certs'
const CERTS_TTL_MS = 60 * 60 * 1000

let cachedCerts: { keys: JsonWebKey[]; at: number } | null = null

interface JsonWebKey {
  kid: string
  kty: string
  alg?: string
  use?: string
  n?: string
  e?: string
  crv?: string
  x?: string
  y?: string
}

async function googleKeys(): Promise<JsonWebKey[]> {
  if (cachedCerts && Date.now() - cachedCerts.at < CERTS_TTL_MS) return cachedCerts.keys
  const res = await fetch(CERTS_URL, { headers: { Accept: 'application/json' } })
  if (!res.ok) throw new GoogleAuthError(`Não foi possível buscar as chaves do Google (HTTP ${res.status}).`)
  const body = (await res.json()) as { keys?: JsonWebKey[] }
  if (!Array.isArray(body.keys) || body.keys.length === 0) {
    throw new GoogleAuthError('O Google não devolveu chaves públicas.')
  }
  cachedCerts = { keys: body.keys, at: Date.now() }
  return body.keys
}

/** Base64url → Buffer. */
function b64urlToBuffer(value: string): Buffer {
  return Buffer.from(value.replace(/-/g, '+').replace(/_/g, '/'), 'base64')
}

/** Assinatura RSA com a chave pública do Google. */
async function verifyRs256(signingInput: string, signature: string, jwk: JsonWebKey): Promise<boolean> {
  if (!jwk.n || !jwk.e) return false
  const key = await crypto.subtle.importKey(
    'jwk',
    { kty: 'RSA', n: jwk.n, e: jwk.e, alg: 'RS256', ext: true },
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['verify'],
  )
  return crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64urlToBuffer(signature), new TextEncoder().encode(signingInput))
}

/**
 * Decodifica o JWT sem verificar — só para ler o cabeçalho e as claims.
 * A VERIFICAÇÃO é o passo seguinte; decodificar não confia em nada.
 */
function decodeJwt(token: string): { header: Record<string, unknown>; payload: Record<string, unknown> } {
  const parts = token.split('.')
  if (parts.length !== 3) throw new GoogleAuthError('O token do Google não tem o formato de JWT.')
  try {
    return {
      header: JSON.parse(b64urlToBuffer(parts[0]!).toString('utf8')) as Record<string, unknown>,
      payload: JSON.parse(b64urlToBuffer(parts[1]!).toString('utf8')) as Record<string, unknown>,
    }
  } catch {
    throw new GoogleAuthError('O token do Google não pôde ser lido.')
  }
}

export interface VerifyGoogleTokenOptions {
  /** O client id público do app (de Settings). */
  clientId: string
  /** Um relógio injetável — os testes não dependem da hora real. */
  now?: () => number
  /** As chaves do Google, injetáveis nos testes. */
  keys?: () => Promise<JsonWebKey[]>
}

/**
 * Verifica o ID token do Google e devolve a identidade.
 * Lança `GoogleAuthError` com o motivo quando o token não serve.
 */
export async function verifyGoogleIdToken(token: string, opts: VerifyGoogleTokenOptions): Promise<GoogleIdentity> {
  const clientId = opts.clientId?.trim()
  if (!clientId) {
    throw new GoogleAuthError('Nenhum Client ID do Google configurado — adicione em Settings → Conta.')
  }
  const now = (opts.now ?? Date.now)()
  const { header, payload } = decodeJwt(token.trim())

  if (header.alg !== 'RS256') throw new GoogleAuthError('O token do Google não usa RS256.')
  const kid = typeof header.kid === 'string' ? header.kid : ''
  if (!kid) throw new GoogleAuthError('O token do Google não diz qual chave o assinou.')

  const keys = await (opts.keys ?? googleKeys)()
  const jwk = keys.find((k) => k.kid === kid)
  if (!jwk) throw new GoogleAuthError('A chave que assinou o token não é do Google (ou foi rotacionada).')

  const parts = token.trim().split('.')
  const signatureOk = await verifyRs256(`${parts[0]}.${parts[1]}`, parts[2]!, jwk)
  if (!signatureOk) throw new GoogleAuthError('A assinatura do token do Google não confere.')

  // ---- as claims
  const exp = typeof payload.exp === 'number' ? payload.exp : 0
  if (!exp || exp * 1000 < now) throw new GoogleAuthError('O token do Google expirou.')
  const iat = typeof payload.iat === 'number' ? payload.iat : 0
  if (iat && iat * 1000 > now + 5 * 60 * 1000) throw new GoogleAuthError('O token do Google foi emitido no futuro.')
  if (payload.iss !== 'https://accounts.google.com' && payload.iss !== 'accounts.google.com') {
    throw new GoogleAuthError(`Emissor inesperado: ${String(payload.iss)}`)
  }
  if (payload.aud !== clientId) {
    throw new GoogleAuthError('Este token foi emitido para outro aplicativo (audience não bate).')
  }
  const sub = typeof payload.sub === 'string' ? payload.sub : ''
  if (!sub) throw new GoogleAuthError('O token do Google não identifica o usuário (sub).')
  const email = typeof payload.email === 'string' ? payload.email : ''
  if (!email) throw new GoogleAuthError('O token do Google não trouxe o e-mail.')
  if (payload.email_verified === false) {
    throw new GoogleAuthError('O e-mail desta conta do Google não está verificado.')
  }

  return {
    googleId: sub,
    email,
    name: typeof payload.name === 'string' ? payload.name : undefined,
    picture: typeof payload.picture === 'string' ? payload.picture : undefined,
    aud: clientId,
  }
}

/** O handle derivado da conta Google (estável e legível). */
export function googleHandle(identity: GoogleIdentity): string {
  const base = (identity.email.split('@')[0] ?? identity.googleId).toLowerCase().replace(/[^a-z0-9]+/g, '')
  const suffix = createHash('sha256').update(identity.googleId).digest('hex').slice(0, 6)
  return `${base.slice(0, 18)}-${suffix}`
}

/** Verificação por código (RFC 6238) — usada pelos testes de assinatura. */
