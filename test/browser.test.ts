import type { TokenCredential } from '@azure/core-auth'
import type * as Msal from '@azure/msal-browser'
import { beforeEach, expect, expectTypeOf, test, vi } from 'vitest'

import { AzureClient, InteractionRequiredAuthError, PublicClientApplication } from '../src/browser'
import type { Configuration } from '../src/browser'
import type { ClaimValue } from '../src/internal/claims'
import { getBodyString, jsonResponse } from './helpers'

const verifier = /^[\w-]{43}$/u
const invalidToken = /nonce|issuer|claims/u
const auth = {
  clientId: 'app',
  authority: 'https://login.microsoftonline.com/organizations',
  redirectUri: 'https://spa.example/callback',
}
const scopes = ['https://management.azure.com/user_impersonation']
const tenant = '00000000-0000-0000-0000-000000000001'
const page = {
  origin: new URL(auth.redirectUri).origin,
  href: auth.redirectUri,
  assign(url: string) {
    this.href = url
  },
}

beforeEach(() => {
  const storage = new Map<string, string>()
  vi.stubGlobal('isSecureContext', true)
  vi.stubGlobal('location', page)
  vi.stubGlobal('sessionStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  })
  vi.stubGlobal('history', {
    replaceState(_state: unknown, _unused: string, href: string) {
      page.href = href
    },
  })
  page.href = auth.redirectUri
})

function encode(value: Record<string, ClaimValue | undefined>): string {
  return Buffer.from(JSON.stringify(value)).toString('base64url')
}

async function begin(
  overrides: Partial<Record<string, string | number | string[]>> = {},
  response: Record<string, string | number> = {},
  cache?: Configuration['cache'],
) {
  const app = await PublicClientApplication.createPublicClientApplication({ auth })
  await app.loginRedirect({ scopes, state: 'route' })
  const query = new URL(page.href).searchParams
  const redirect = new URL(auth.redirectUri)
  redirect.searchParams.set('state', query.get('state') ?? '')
  redirect.searchParams.set('code', 'code')
  page.href = redirect.href
  const now = Math.floor(Date.now() / 1000)
  const claims = {
    aud: auth.clientId,
    sub: 'subject',
    oid: 'object',
    tid: tenant,
    iss: `https://login.microsoftonline.com/${tenant}/v2.0`,
    preferred_username: 'Jörg@example.com',
    iat: now,
    exp: now + 3600,
    nonce: query.get('nonce'),
    ...overrides,
  }
  const idToken = `${encode({ alg: 'RS256' })}.${encode(claims)}.fixture`
  const forms: URLSearchParams[] = []
  const fetch = vi.fn<typeof globalThis.fetch>(async (_url, init) => {
    forms.push(new URLSearchParams(getBodyString(init?.body)))
    return jsonResponse({
      access_token: `access-${forms.length}`,
      expires_in: 3600,
      refresh_token: `refresh-${forms.length}`,
      id_token: idToken,
      ...response,
    })
  })
  vi.stubGlobal('fetch', fetch)
  const client = new PublicClientApplication({ auth, cache })
  await client.initialize()
  return { client, fetch, forms, query }
}

test('supports the MSAL Browser SPA calls and the Azure SDK TokenCredential contract', () => {
  expectTypeOf<Msal.Configuration>().toExtend<Configuration>()
  expectTypeOf<PublicClientApplication>().toExtend<TokenCredential>()
  expectTypeOf<PublicClientApplication>().toExtend<
    Pick<
      Msal.IPublicClientApplication,
      | 'initialize'
      | 'loginRedirect'
      | 'handleRedirectPromise'
      | 'loginPopup'
      | 'acquireTokenPopup'
      | 'acquireTokenRedirect'
      | 'acquireTokenSilent'
      | 'setActiveAccount'
      | 'getActiveAccount'
      | 'getAccount'
      | 'getAllAccounts'
      | 'logoutRedirect'
    >
  >()
})

test('redeems a callback once, restores the account and renews with the latest refresh token', async () => {
  const { client, forms, fetch, query } = await begin()
  const [result, duplicate] = await Promise.all([
    client.handleRedirectPromise(),
    client.handleRedirectPromise(),
  ])
  expect(result).toBe(duplicate)
  expect(result).toMatchObject({
    accessToken: 'access-1',
    state: 'route',
    tenantId: tenant,
    fromCache: false,
  })
  expect(fetch.mock.calls[0]?.[0]).toBe(
    `${auth.authority}/oauth2/v2.0/token?client-request-id=${query.get('client-request-id')}`,
  )
  expect(new Headers(fetch.mock.calls[0]?.[1]?.headers).has('client-request-id')).toBe(false)
  const { code_verifier: codeVerifier, ...exchange } = Object.fromEntries(forms[0] ?? [])
  expect(codeVerifier).toMatch(verifier)
  expect(exchange).toStrictEqual({
    client_id: 'app',
    client_info: '1',
    grant_type: 'authorization_code',
    code: 'code',
    redirect_uri: auth.redirectUri,
    scope: `${scopes[0]} openid profile offline_access`,
  })
  expect(page.href).toBe(auth.redirectUri)
  await expect(client.handleRedirectPromise()).resolves.toBeNull()
  const account = client.getActiveAccount()
  expect(account).toMatchObject({
    username: 'Jörg@example.com',
    tenantId: tenant,
    localAccountId: 'object',
  })
  expect(client.getAllAccounts()).toStrictEqual([account])
  await expect(client.getToken(scopes)).resolves.toMatchObject({ token: 'access-1' })
  expect(fetch).toHaveBeenCalledTimes(1)
  await Promise.all([
    client.acquireTokenSilent({ scopes, forceRefresh: true }),
    client.getToken('https://graph.microsoft.com/User.Read'),
  ])
  expect(
    forms.slice(1).map((form) => [form.get('grant_type'), form.get('refresh_token')]),
  ).toStrictEqual([
    ['refresh_token', 'refresh-1'],
    ['refresh_token', 'refresh-2'],
  ])
  await client.signOut()
  expect(client.getActiveAccount()).toBeNull()
  await expect(client.getToken(scopes)).rejects.toBeInstanceOf(InteractionRequiredAuthError)
})

test.each([
  { nonce: 'wrong' },
  { iss: 'https://other.invalid/issuer' },
  { tid: 'wrong' },
  { aud: 'another-app' },
  { exp: 1 },
  { nbf: Math.floor(Date.now() / 1000) + 600 },
])('rejects invalid ID token claims %o without caching the result', async (overrides) => {
  const { client } = await begin(overrides)
  await expect(client.handleRedirectPromise()).rejects.toThrow(invalidToken)
  expect(client.getAllAccounts()).toStrictEqual([])
  await expect(client.getToken(scopes)).rejects.toBeInstanceOf(InteractionRequiredAuthError)
})

test('hands an MFA claims challenge back to the UI without prompting in a fetch call', async () => {
  const { client, fetch } = await begin()
  await client.handleRedirectPromise()
  const claims = '{"access_token":{"acrs":{"values":["c1"]}}}'
  const service = vi.fn<typeof globalThis.fetch>(
    async () =>
      new Response(null, {
        status: 401,
        headers: {
          'WWW-Authenticate': `Bearer error="insufficient_claims", claims="${btoa(claims)}"`,
        },
      }),
  )
  fetch.mockResolvedValueOnce(jsonResponse({ error: 'interaction_required', claims }, 400))
  const arm = new AzureClient({ credential: client, scope: scopes, fetch: service })
  await expect(arm.fetch('https://management.azure.com/subscriptions')).rejects.toMatchObject({
    name: 'InteractionRequiredAuthError',
    errorCode: 'interaction_required',
    claims,
  })
  expect(service).toHaveBeenCalledTimes(1)
  expect(page.href).toBe(auth.redirectUri)
  expect(new URLSearchParams(getBodyString(fetch.mock.calls[1]?.[1]?.body)).get('claims')).toBe(
    claims,
  )
})

test('a late token response cannot restore a signed-out session', async () => {
  const { client, fetch } = await begin()
  await client.handleRedirectPromise()
  fetch.mockImplementationOnce(async () => {
    await client.signOut()
    return jsonResponse({ access_token: 'late', expires_in: 3600, refresh_token: 'late' })
  })
  await expect(client.acquireTokenSilent({ scopes, forceRefresh: true })).rejects.toBeInstanceOf(
    InteractionRequiredAuthError,
  )
  expect(client.getActiveAccount()).toBeNull()
})

test('permits construction before the browser environment is available', () => {
  vi.stubGlobal('location', undefined)
  const client = new PublicClientApplication({ auth: { clientId: auth.clientId } })
  expect(client.getAllAccounts()).toStrictEqual([])
})

test('keeps guest account claims, granted scopes and the account logout hint', async () => {
  const hints = {
    roles: ['reader'],
    groups: ['group'],
    login_hint: 'hint',
    sid: 'id',
    custom: 'extra',
  }
  const { client } = await begin(hints, {
    client_info: encode({ uid: 'guest', utid: 'home' }),
    scope: 'openid profile User.Read',
  })
  const result = await client.handleRedirectPromise()
  expect(result?.account.homeAccountId).toBe('guest.home')
  expect(result?.idTokenClaims).toMatchObject(hints)
  expect(Object.isFrozen(result?.idTokenClaims)).toBe(true)
  expect(result?.scopes).toStrictEqual(['User.Read'])
  expect((await client.acquireTokenSilent({ scopes })).scopes).toStrictEqual(['User.Read'])
  await client.logoutRedirect({ account: client.getActiveAccount() })
  expect(new URL(page.href).searchParams.get('logout_hint')).toBe('hint')
})

test('allows modest device clock skew on login and refresh', async () => {
  const ahead = Math.floor(Date.now() / 1000) + 120
  const { client } = await begin({ iat: ahead, nbf: ahead })
  await client.handleRedirectPromise()
  await expect(client.acquireTokenSilent({ scopes, forceRefresh: true })).resolves.toMatchObject({
    accessToken: 'access-2',
  })
})

test('falls back to a still-valid token only on transient, non-forced refresh failure', async () => {
  const { client, fetch } = await begin({}, { refresh_in: 0 })
  await client.handleRedirectPromise()
  fetch.mockRejectedValueOnce(new TypeError('Network unavailable'))
  await expect(client.acquireTokenSilent({ scopes })).resolves.toMatchObject({
    accessToken: 'access-1',
    fromCache: true,
  })
  fetch.mockResolvedValueOnce(jsonResponse({ error: 'interaction_required' }, 400))
  await expect(client.acquireTokenSilent({ scopes })).rejects.toBeInstanceOf(
    InteractionRequiredAuthError,
  )
  fetch.mockRejectedValueOnce(new TypeError('Network unavailable'))
  await expect(client.acquireTokenSilent({ scopes, forceRefresh: true })).rejects.toThrow(
    'Network unavailable',
  )
  await expect(client.getToken(scopes)).resolves.toMatchObject({ token: 'access-2' })
})

const cache = { cacheLocation: 'sessionStorage' }
test('restores a tab with the rotated refresh token and clears it on logout', async () => {
  const { client, forms } = await begin({}, {}, cache)
  await client.handleRedirectPromise()
  await client.acquireTokenSilent({ scopes, forceRefresh: true })
  const other = await PublicClientApplication.createPublicClientApplication({
    auth: { ...auth, clientId: 'other' },
    cache,
  })
  expect(other.getActiveAccount()).toBeNull()
  const restored = new PublicClientApplication({ auth, cache })
  await Promise.all([restored.initialize(), restored.initialize()])
  expect(forms).toHaveLength(3)
  expect(forms[2]?.get('refresh_token')).toBe('refresh-2')
  expect(restored.getActiveAccount()?.localAccountId).toBe('object')
  await expect(restored.getToken(scopes)).resolves.toMatchObject({ token: 'access-3' })
  await restored.signOut()
  const next = await PublicClientApplication.createPublicClientApplication({ auth, cache })
  expect(next.getActiveAccount()).toBeNull()
})

test('a different account cannot replace the saved session on reload', async () => {
  const { client, fetch } = await begin({}, {}, cache)
  const result = await client.handleRedirectPromise()
  const changed = encode({ ...result?.idTokenClaims, sub: 'changed' })
  fetch.mockResolvedValueOnce(
    jsonResponse({
      access_token: 'unexpected',
      expires_in: 3600,
      id_token: `${encode({ alg: 'RS256' })}.${changed}.fixture`,
    }),
  )
  const next = new PublicClientApplication({ auth, cache })
  await next.initialize()
  await expect(next.acquireTokenSilent({ scopes })).rejects.toThrow('Unexpected account')
  const reloaded = await PublicClientApplication.createPublicClientApplication({ auth, cache })
  expect(reloaded.getActiveAccount()).toBeNull()
  expect(fetch).toHaveBeenCalledTimes(2)
  expect(next.getActiveAccount()).toBeNull()
})

test.each(['invalid_grant', 'unauthorized_client'])(
  'drops a rejected saved grant (%s) and lets the user sign in again',
  async (error) => {
    const { client, fetch } = await begin({}, {}, cache)
    await client.handleRedirectPromise()
    fetch.mockResolvedValueOnce(jsonResponse({ error }, 400))
    const next = await PublicClientApplication.createPublicClientApplication({ auth, cache })
    expect(next.getActiveAccount()).toBeNull()
    await next.initialize()
    expect(fetch).toHaveBeenCalledTimes(2)
    await next.loginRedirect({ scopes })
    expect(new URL(page.href).pathname).toContain('/authorize')
  },
)

test('does not fall back to expired tokens during an outage', async () => {
  const { client, fetch } = await begin({}, { expires_in: 0 })
  await client.handleRedirectPromise()
  fetch.mockResolvedValueOnce(jsonResponse({ error: 'temporarily_unavailable' }, 503))
  await expect(client.acquireTokenSilent({ scopes })).rejects.toMatchObject({ status: 503 })
})

test('keeps tokens in memory and restores the original route by default', async () => {
  page.href = 'https://spa.example/work?filter=recent#item'
  const { client, fetch } = await begin()
  await client.handleRedirectPromise()
  expect(page.href).toBe('https://spa.example/work?filter=recent#item')
  const next = await PublicClientApplication.createPublicClientApplication({ auth, cache })
  expect(next.getActiveAccount()).toBeNull()
  expect(fetch).toHaveBeenCalledOnce()
})

test('can stay on the callback route after the code exchange', async () => {
  page.href = 'https://spa.example/work'
  const { client } = await begin()
  await client.handleRedirectPromise({ navigateToLoginRequestUrl: false })
  expect(page.href).toBe(auth.redirectUri)
})

test('starts offline and retries a saved session once for concurrent silent calls', async () => {
  const { client, fetch, forms } = await begin({}, {}, cache)
  await client.handleRedirectPromise()
  fetch.mockRejectedValueOnce(new TypeError('offline'))
  const next = await PublicClientApplication.createPublicClientApplication({ auth, cache })
  expect(next.getActiveAccount()).toBeNull()
  const [token, result] = await Promise.all([
    next.getToken(scopes, { tenantId: tenant }),
    next.acquireTokenSilent({ scopes }),
  ])
  expect(token.token).toBe('access-2')
  expect(result.accessToken).toBe(token.token)
  expect(forms[1]?.get('refresh_token')).toBe('refresh-1')
  expect(fetch).toHaveBeenCalledTimes(3)
})

test('returns a reload claims challenge from silent acquisition without blocking startup', async () => {
  const { client, fetch } = await begin({}, {}, cache)
  await client.handleRedirectPromise()
  const claims = '{"access_token":{"acrs":{"values":["c1"]}}}'
  fetch.mockResolvedValueOnce(jsonResponse({ error: 'interaction_required', claims }, 400))
  const next = await PublicClientApplication.createPublicClientApplication({ auth, cache })
  await expect(next.getToken(scopes)).rejects.toMatchObject({
    name: 'InteractionRequiredAuthError',
    claims,
  })
  const reloaded = await PublicClientApplication.createPublicClientApplication({ auth, cache })
  expect(reloaded.getActiveAccount()).toBeNull()
  expect(fetch).toHaveBeenCalledTimes(2)
})

test('reports redirect cancellation and restores the previous account', async () => {
  const { client, fetch } = await begin({}, {}, cache)
  await client.handleRedirectPromise()
  await client.acquireTokenRedirect({ scopes })
  const url = new URL(auth.redirectUri)
  url.searchParams.set('state', new URL(page.href).searchParams.get('state') ?? '')
  url.searchParams.set('error', 'access_denied')
  page.href = url.href
  const next = await PublicClientApplication.createPublicClientApplication({ auth, cache })
  expect(fetch).toHaveBeenCalledOnce()
  await expect(next.handleRedirectPromise()).rejects.toMatchObject({ errorCode: 'access_denied' })
  expect(page.href).toBe(auth.redirectUri)
  expect(next.getActiveAccount()?.localAccountId).toBe('object')
})
