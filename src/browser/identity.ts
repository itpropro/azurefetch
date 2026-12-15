import { parseSensitiveJson, readNumber, readString } from '../internal/json'
import { decodeBase64ToBytes } from '../internal/storage-encoding'
import { sanitizeAuthorityHost } from '../internal/url'

const tenantPattern = /^[a-z0-9][a-z0-9.-]*$/u
const guid = /^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/iu
const sharedTenants = new Set(['common', 'consumers', 'organizations'])
const consumerTenant = '9188040d-6c67-4c5b-b112-36a304b66dad'

export interface AccountInfo {
  homeAccountId: string
  localAccountId: string
  tenantId: string
  environment: string
  username: string
  name?: string
  idToken?: string
  idTokenClaims?: IdTokenClaims
}

export type IdTokenClaims = Identity['idTokenClaims']

export function normalizeAuthority(input = 'https://login.microsoftonline.com/common'): string {
  const url = new URL(sanitizeAuthorityHost(input))
  const tenant = url.pathname.slice(1).toLowerCase()
  if (url.username !== '' || url.password !== '' || !tenantPattern.test(tenant)) {
    throw new TypeError('Expected an HTTPS authority with one tenant ID or domain')
  }
  return `${url.origin}/${tenant}`
}

export function localRedirect(input?: string): string {
  const here = globalThis.location
  const url = new URL(input ?? here.pathname, here.href)
  const local =
    url.hostname === 'localhost' || url.hostname === '127.0.0.1' || url.hostname === '[::1]'
  if (
    url.origin !== here.origin ||
    url.username !== '' ||
    url.password !== '' ||
    url.hash !== '' ||
    !(url.protocol === 'https:' || (local && url.protocol === 'http:'))
  ) {
    throw new TypeError('Use a same-origin HTTPS redirect URI without a fragment')
  }
  return url.href
}

export function requireIssuer(issuer: string, authority: string, tenantId?: string): void {
  const url = new URL(authority)
  const tenant = url.pathname.slice(1)
  const actual = tenantId ?? issuer.split('/')[3] ?? ''
  if (
    issuer !== `${url.origin}/${actual}/v2.0` ||
    (sharedTenants.has(tenant) || tenant.includes('.')
      ? !guid.test(actual)
      : tenant !== actual.toLowerCase()) ||
    (tenant === 'consumers' && actual !== consumerTenant) ||
    (tenant === 'organizations' && actual === consumerTenant)
  ) {
    throw new Error('Unexpected Entra issuer or tenant')
  }
}

function decodeSegment(encoded: string): unknown {
  const bytes = decodeBase64ToBytes(encoded.replaceAll('-', '+').replaceAll('_', '/'))
  return parseSensitiveJson(
    new TextDecoder('utf-8', { fatal: true }).decode(bytes),
    () => new Error('Invalid ID token'),
  )
}

export interface Identity {
  account: AccountInfo
  idToken: string
  idTokenClaims: {
    sub: string
    tid: string
    iss: string
    aud: string
    exp: number
    iat: number
    oid?: string
    preferred_username?: string
    name?: string
  }
}

/** Only accepts the ID token from the direct HTTPS token response (OpenID Connect Core 3.1.3.7). */
export function readIdentity(
  idToken: string,
  authority: string,
  clientId: string,
  nonce: string,
  previous?: Identity,
): Identity {
  const parts = idToken.split('.')
  const [header = '', payload = '', signature = ''] = parts
  if (
    parts.length !== 3 ||
    !header ||
    !payload ||
    !signature ||
    readString(decodeSegment(header), 'alg') !== 'RS256'
  ) {
    throw new Error('Invalid Entra ID token')
  }
  const claims = decodeSegment(payload)
  const now = Math.floor(Date.now() / 1000)
  const exp = readNumber(claims, 'exp')
  const iat = readNumber(claims, 'iat')
  const tid = readString(claims, 'tid') ?? ''
  const iss = readString(claims, 'iss') ?? ''
  const sub = readString(claims, 'sub') ?? ''
  const aud = readString(claims, 'aud')
  if (
    !tid ||
    !sub ||
    !iss ||
    aud !== clientId ||
    exp === undefined ||
    !Number.isFinite(exp) ||
    exp <= now ||
    iat === undefined ||
    !Number.isFinite(iat) ||
    iat > now + 60 ||
    iat <= 0 ||
    (readNumber(claims, 'nbf') ?? 0) > now + 60
  ) {
    throw new Error('Invalid Entra ID token claims')
  }
  requireIssuer(iss, authority, tid)
  const returnedNonce = readString(claims, 'nonce')
  if ((previous === undefined || returnedNonce !== undefined) && returnedNonce !== nonce) {
    throw new Error('ID token nonce mismatch')
  }
  if (
    previous !== undefined &&
    (previous.idTokenClaims.sub !== sub || previous.idTokenClaims.iss !== iss)
  ) {
    throw new Error('Unexpected account on refresh')
  }
  const oid = readString(claims, 'oid')
  const preferred = readString(claims, 'preferred_username')
  const name = readString(claims, 'name')
  const idTokenClaims = Object.freeze({
    sub,
    tid,
    iss,
    aud,
    exp,
    iat,
    oid,
    preferred_username: preferred,
    name,
  })
  const localAccountId = oid ?? sub
  const account = {
    homeAccountId: `${localAccountId}.${tid}`,
    localAccountId,
    tenantId: tid,
    environment: new URL(authority).host,
    username: preferred ?? readString(claims, 'email') ?? '',
    name,
    idToken,
    idTokenClaims,
  }
  return { account: Object.freeze(account), idToken, idTokenClaims }
}
