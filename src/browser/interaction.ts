import { jsonProperty, parseSensitiveJson, readNumber, readString } from '../internal/json'
import { encodeBase64Url, encodeUtf8 } from '../internal/storage-encoding'
import { TokenRequestError } from '../token-request-error'
import { InteractionRequiredAuthError } from './errors'
import { requireIssuer } from './identity'

export interface BrowserEndpoint {
  clientId: string
  authority: string
  redirectUri: string
}

export interface AuthorizationOptions extends BrowserEndpoint {
  scopes: string[]
  claims?: string
  prompt?: string
  loginHint?: string
  domainHint?: string
  state?: string
  correlationId: string
}

interface Transaction extends AuthorizationOptions {
  startPage?: string
  verifier: string
  nonce: string
  oauthState: string
  expiresAt: number
}

export interface AuthorizationCode extends AuthorizationOptions {
  startPage?: string
  code: string
  verifier: string
  nonce: string
}

export const oidc = ['openid', 'profile', 'offline_access']
export const interactiveErrors = new Set([
  'invalid_grant',
  'interaction_required',
  'login_required',
  'consent_required',
  'account_selection_required',
])

const signInState = /^(?:redirect|popup)\./u
const lifetimeMs = 10 * 60_000
const active = new Map<string, { expiresAt: number; popup?: Window }>()
const responseFields = [
  'code',
  'state',
  'session_state',
  'iss',
  'client_info',
  'error',
  'error_description',
  'error_uri',
  'suberror',
  'claims',
  'correlation_id',
]

function storageKey({ clientId }: BrowserEndpoint): string {
  return `azurefetch.redirect.${clientId}`
}

function begin(options: AuthorizationOptions, mode: 'redirect' | 'popup'): Transaction {
  const previous = active.get(storageKey(options))
  if (previous !== undefined && previous.expiresAt > Date.now()) {
    throw new Error('Sign-in is already in progress')
  }
  return {
    ...options,
    verifier: encodeBase64Url(crypto.getRandomValues(new Uint8Array(32))),
    nonce: crypto.randomUUID(),
    oauthState: `${mode}.${crypto.randomUUID()}`,
    expiresAt: Date.now() + lifetimeMs,
  }
}

async function authorizationUrl(tx: Transaction): Promise<string> {
  const challenge = await crypto.subtle.digest('SHA-256', encodeUtf8(tx.verifier))
  const query = new URLSearchParams({
    client_id: tx.clientId,
    response_type: 'code',
    response_mode: 'query',
    redirect_uri: tx.redirectUri,
    scope: [...tx.scopes, ...oidc].join(' '),
    code_challenge_method: 'S256',
    code_challenge: encodeBase64Url(challenge),
    state: tx.oauthState,
    nonce: tx.nonce,
    'client-request-id': tx.correlationId,
  })
  for (const [name, value] of Object.entries({
    claims: tx.claims,
    prompt: tx.prompt,
    login_hint: tx.loginHint,
    domain_hint: tx.domainHint,
  })) {
    if (value !== undefined) {
      query.set(name, value)
    }
  }
  return `${tx.authority}/oauth2/v2.0/authorize?${query}`
}

function transactionMatches(tx: unknown, endpoint: BrowserEndpoint): tx is Transaction {
  const scopes = jsonProperty(tx, 'scopes')
  return (
    readString(tx, 'clientId') === endpoint.clientId &&
    readString(tx, 'authority') === endpoint.authority &&
    readString(tx, 'redirectUri') === endpoint.redirectUri &&
    (readNumber(tx, 'expiresAt') ?? 0) > Date.now() &&
    readString(tx, 'oauthState')?.startsWith('redirect.') === true &&
    readString(tx, 'verifier')?.length === 43 &&
    readString(tx, 'nonce') !== undefined &&
    readString(tx, 'correlationId') !== undefined &&
    Array.isArray(scopes) &&
    scopes.every((scope) => typeof scope === 'string')
  )
}

export async function startRedirect(options: AuthorizationOptions): Promise<void> {
  const key = storageKey(options)
  const tx = begin(options, 'redirect')
  tx.startPage = globalThis.location.href
  const stored = JSON.stringify(tx)
  globalThis.sessionStorage.setItem(key, stored)
  active.set(key, { expiresAt: tx.expiresAt })
  try {
    const url = await authorizationUrl(tx)
    if (globalThis.sessionStorage.getItem(key) !== stored) {
      throw new Error('Sign-in was cancelled')
    }
    globalThis.location.assign(url)
    // Back can restore this document from the browser cache. Only the stored transaction survives.
    active.delete(key)
  } catch (error) {
    if (globalThis.sessionStorage.getItem(key) === stored) {
      clearInteraction(options)
    }
    throw error
  }
}

export function clearInteraction(options: BrowserEndpoint): void {
  const key = storageKey(options)
  active.get(key)?.popup?.close()
  active.delete(key)
  try {
    globalThis.sessionStorage.removeItem(key)
  } catch (error) {
    // Memory-only popup sessions can run even when the browser denies storage access.
    if (!(error instanceof DOMException && error.name === 'SecurityError')) {
      throw error
    }
  }
}

function validateCallback(tx: Transaction, page: URL, params: URLSearchParams): AuthorizationCode {
  const expected = new URL(tx.redirectUri)
  if (
    expected.origin !== page.origin ||
    expected.pathname !== page.pathname ||
    [...expected.searchParams].some(([name, value]) => page.searchParams.get(name) !== value)
  ) {
    throw new Error('Unexpected sign-in redirect URI')
  }
  if (
    responseFields.some((key) => params.getAll(key).length > 1) ||
    params.get('state') !== tx.oauthState
  ) {
    throw new Error('Invalid sign-in state or duplicate response parameter')
  }
  const issuer = params.get('iss')
  if (issuer !== null) {
    requireIssuer(issuer, tx.authority)
  }
  const error = params.get('error')
  const code = params.get('code')
  if (error !== null && code === null) {
    if (interactiveErrors.has(error)) {
      throw new InteractionRequiredAuthError(error, params.get('claims') ?? tx.claims)
    }
    throw new TokenRequestError('Sign-in failed', undefined, error)
  }
  if (code === null || code === '' || error !== null) {
    throw new Error('Invalid sign-in response')
  }
  return { ...tx, code }
}

function hasResult(params: URLSearchParams): boolean {
  return params.has('code') || params.has('error')
}

export function isSignInCallback(): boolean {
  const page = new URL(globalThis.location.href)
  return [page.searchParams, new URLSearchParams(page.hash.slice(1))].some(
    (params) => hasResult(params) && signInState.test(params.get('state') ?? ''),
  )
}

export function handleRedirect(
  endpoint: BrowserEndpoint,
  response?: string,
): AuthorizationCode | null {
  const page = new URL(globalThis.location.href)
  const raw = response ?? (hasResult(page.searchParams) ? page.search : page.hash)
  const fragment = raw.startsWith('#')
  const params = new URLSearchParams(fragment ? raw.slice(1) : raw)
  // The parent owns the verifier. A SPA that boots inside its popup must leave the URL intact.
  if (!hasResult(params) || params.get('state')?.startsWith('popup.') === true) {
    return null
  }
  const key = storageKey(endpoint)
  const stored = globalThis.sessionStorage.getItem(key)
  if (stored === null && params.get('state')?.startsWith('redirect.') !== true) {
    return null
  }
  const clean = new URL(page)
  const fields = fragment ? new URLSearchParams(clean.hash.slice(1)) : clean.searchParams
  for (const name of responseFields) {
    fields.delete(name)
  }
  if (fragment && raw === page.hash) {
    clean.hash = fields.toString()
  }
  globalThis.history.replaceState(globalThis.history.state, '', clean.href)
  if (stored === null) {
    throw new Error('No pending sign-in')
  }
  clearInteraction(endpoint)
  const tx = parseSensitiveJson(stored, () => new Error('Invalid sign-in transaction'))
  if (!transactionMatches(tx, endpoint)) {
    throw new Error('Sign-in transaction expired or does not match the application')
  }
  return validateCallback(tx, page, params)
}

export async function startPopup(options: AuthorizationOptions): Promise<AuthorizationCode> {
  const key = storageKey(options)
  const tx = begin(options, 'popup')
  // Open before the first await so the browser still sees the initiating user gesture.
  const popup = globalThis.open('about:blank', '_blank', 'popup,width=520,height=720')
  if (popup === null) {
    throw new Error('The sign-in popup was blocked')
  }
  active.set(key, { popup, expiresAt: tx.expiresAt })
  try {
    popup.opener = null
    const url = await authorizationUrl(tx)
    if (popup.closed) {
      throw new Error('The sign-in popup was closed')
    }
    popup.location.replace(url)
    const page = await popupCallback(popup, tx.expiresAt)
    return validateCallback(tx, page, page.searchParams)
  } finally {
    if (active.get(key)?.popup === popup) {
      active.delete(key)
    }
    popup.close()
  }
}

async function popupCallback(popup: Window, expiresAt: number): Promise<URL> {
  return await new Promise<URL>((resolve, reject) => {
    const timer = setInterval(() => {
      if (popup.closed || Date.now() >= expiresAt) {
        clearInterval(timer)
        reject(new Error(popup.closed ? 'The sign-in popup was closed' : 'Sign-in timed out'))
        return
      }
      let href: string
      try {
        href = popup.location.href
      } catch {
        // Cross-origin reads are forbidden while Entra owns the popup.
        return
      }
      const page = new URL(href)
      if (page.origin === globalThis.location.origin && hasResult(page.searchParams)) {
        clearInterval(timer)
        resolve(page)
      }
    }, 100)
  })
}
