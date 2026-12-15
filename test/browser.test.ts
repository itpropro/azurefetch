import type { TokenCredential } from '@azure/core-auth'
import type * as Msal from '@azure/msal-browser'
import { beforeEach, expect, expectTypeOf, test, vi } from 'vitest'

import { AzureClient, InteractionRequiredAuthError, PublicClientApplication } from '../src/browser'
import type { Configuration } from '../src/browser'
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

function encode(value: Record<string, string | number | null>): string {
  return Buffer.from(JSON.stringify(value)).toString('base64url')
}

async function begin(
  overrides: Partial<Record<'nonce' | 'tid' | 'iss' | 'aud', string>> & { exp?: number } = {},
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
    })
  })
  vi.stubGlobal('fetch', fetch)
  const client = new PublicClientApplication({ auth })
  return { client, fetch, forms }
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
  const { client, forms, fetch } = await begin()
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
  expect(fetch.mock.calls[0]?.[0]).toBe(`${auth.authority}/oauth2/v2.0/token`)
  const { code_verifier: codeVerifier, ...exchange } = Object.fromEntries(forms[0] ?? [])
  expect(codeVerifier).toMatch(verifier)
  expect(exchange).toStrictEqual({
    client_id: 'app',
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
