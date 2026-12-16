import { setImmediate } from 'node:timers/promises'

import type { TokenCredential as SdkCredential } from '@azure/core-auth'
import type * as Msal from '@azure/msal-node'
import { describe, expect, expectTypeOf, test, vi } from 'vitest'

import { AzureClient, ConfidentialClientApplication } from '../src/index'
import type {
  AzureClientCredential,
  ClientSecretCredential,
  DefaultAzureCredential,
  Configuration,
  IConfidentialClientApplication,
  TokenCredential,
} from '../src/index'
import { createFetchMock, getBodyString, jsonResponse, rejectionOf } from './helpers'

const authority = 'https://login.microsoftonline.com/tenant'
const auth = { authority, clientId: 'app', clientSecret: 'fixture' }
const scopes = ['https://graph.microsoft.com/.default']

describe('Microsoft client contracts', () => {
  test('accepts SDK credentials and the MSAL Node client-credentials method in both directions', () => {
    expectTypeOf<ClientSecretCredential>().toExtend<SdkCredential>()
    expectTypeOf<DefaultAzureCredential>().toExtend<SdkCredential>()
    expectTypeOf<SdkCredential>().toExtend<TokenCredential>()
    expectTypeOf<Msal.Configuration>().toExtend<Configuration>()
    expectTypeOf<ConfidentialClientApplication>().toExtend<IConfidentialClientApplication>()
    expectTypeOf<IConfidentialClientApplication>().toExtend<
      Pick<Msal.IConfidentialClientApplication, 'acquireTokenByClientCredential'>
    >()
    expectTypeOf<Msal.ConfidentialClientApplication>().toExtend<AzureClientCredential>()
  })

  test.each([
    { clientAssertion: '', clientSecret: 'fixture', field: 'client_secret' },
    { clientAssertion: 'fixture', clientSecret: '', field: 'client_assertion' },
  ])(
    'ignores empty options when sending $field',
    async ({ clientAssertion, clientSecret, field }) => {
      const fetch = createFetchMock([
        (_url, init) => {
          const body = new URLSearchParams(getBodyString(init.body))
          expect(body.get(field)).toBe('fixture')
          expect(body.has(field === 'client_secret' ? 'client_assertion' : 'client_secret')).toBe(
            false,
          )
          return jsonResponse({ access_token: 'application', expires_in: 3600 })
        },
      ])
      vi.stubGlobal('fetch', fetch)
      const app = new ConfidentialClientApplication({
        auth: { ...auth, clientAssertion, clientSecret },
      })
      await app.acquireTokenByClientCredential({ scopes, clientAssertion: '' })
      await expect(app.acquireTokenByClientCredential({ scopes })).resolves.toMatchObject({
        fromCache: true,
      })
      expect(fetch).toHaveBeenCalledOnce()
    },
  )

  test.each([
    { clientSecret: '', clientAssertion: '' },
    { clientSecret: 'fixture', clientAssertion: 'fixture' },
  ])('still requires exactly one nonempty credential', (values) => {
    expect(() => new ConfidentialClientApplication({ auth: { ...auth, ...values } })).toThrow(
      'exactly one',
    )
  })

  test('matches scope sets across order and case without changing the outgoing form', async () => {
    const fetch = createFetchMock([
      (_url, init) => {
        expect(new URLSearchParams(getBodyString(init.body)).get('scope')).toBe('Read Write')
        return jsonResponse({ access_token: 'application', expires_in: 3600 })
      },
    ])
    vi.stubGlobal('fetch', fetch)
    const app = new ConfidentialClientApplication({ auth })
    await app.acquireTokenByClientCredential({ scopes: ['Read', 'Write'] })
    await expect(
      app.acquireTokenByClientCredential({ scopes: ['WRITE', 'read', 'read'] }),
    ).resolves.toMatchObject({ fromCache: true })
  })

  test('reuses a wider grant for a subset and keeps the original scopes until a forced refresh', async () => {
    const fetch = createFetchMock(
      ['wide', 'forced', 'renewed'].map(
        (token) => () => jsonResponse({ access_token: token, expires_in: 3600 }),
      ),
    )
    vi.stubGlobal('fetch', fetch)
    const app = new ConfidentialClientApplication({ auth })
    const wide = { scopes: ['Read', 'Write'] }
    const narrow = { scopes: ['read'] }
    const first = await app.acquireTokenByClientCredential(wide)
    first.scopes.length = 0
    const hit = { accessToken: 'wide', fromCache: true, scopes: ['Read', 'Write'] }
    await expect(app.acquireTokenByClientCredential(narrow)).resolves.toMatchObject(hit)
    await expect(app.acquireTokenByClientCredential(wide)).resolves.toMatchObject(hit)
    await expect(app.acquireTokenByClientCredential(narrow)).resolves.toMatchObject(hit)
    await expect(
      app.acquireTokenByClientCredential({ ...narrow, skipCache: true }),
    ).resolves.toMatchObject({
      accessToken: 'forced',
      fromCache: false,
      scopes: ['read'],
    })
    await expect(app.acquireTokenByClientCredential(wide)).resolves.toMatchObject({
      accessToken: 'renewed',
      fromCache: false,
    })
    expect(fetch).toHaveBeenCalledTimes(3)
  })

  test('keeps subset hits within their tenant, claims and FMI path and bypasses them on a challenge', async () => {
    const fetch = createFetchMock(
      ['wide', 'plain', 'other', 'claims', 'path', 'challenge'].map(
        (token) => () => jsonResponse({ access_token: token, expires_in: 3600 }),
      ),
    )
    vi.stubGlobal('fetch', fetch)
    const app = new ConfidentialClientApplication({ auth })
    const scoped = { scopes: ['read'], claimsFromClient: '{"a":1}', fmiPath: 'one' }
    await app.acquireTokenByClientCredential({ ...scoped, scopes: ['read', 'write'] })
    const separate = [
      { scopes: ['read'] },
      { ...scoped, authority: 'https://login.microsoftonline.com/other' },
      { ...scoped, claimsFromClient: '{"a":2}' },
      { ...scoped, fmiPath: 'two' },
    ]
    const results = await Promise.all(
      separate.map(async (request) => await app.acquireTokenByClientCredential(request)),
    )
    expect(results.map((result) => result.fromCache)).toStrictEqual([false, false, false, false])
    await expect(app.acquireTokenByClientCredential(scoped)).resolves.toMatchObject({
      accessToken: 'wide',
      fromCache: true,
    })
    await expect(
      app.acquireTokenByClientCredential({ ...scoped, claims: '{"a":3}' }),
    ).resolves.toMatchObject({ accessToken: 'challenge', fromCache: false })
  })

  test('refreshes a stale wider grant under the requested key only', async () => {
    const fetch = createFetchMock([
      () => jsonResponse({ access_token: 'stale', expires_in: 45 }),
      () => jsonResponse({ access_token: 'narrow', expires_in: 3600 }),
      () => jsonResponse({ access_token: 'new-wide', expires_in: 3600 }),
    ])
    vi.stubGlobal('fetch', fetch)
    const app = new ConfidentialClientApplication({ auth })
    const wide = { scopes: ['read', 'write'] }
    await app.acquireTokenByClientCredential(wide)
    await expect(app.acquireTokenByClientCredential({ scopes: ['read'] })).resolves.toMatchObject({
      accessToken: 'narrow',
      fromCache: false,
    })
    await expect(app.acquireTokenByClientCredential(wide)).resolves.toMatchObject({
      accessToken: 'new-wide',
      fromCache: false,
    })
  })

  test('evicts overlapping plain tokens while retaining client claims and FMI entries', async () => {
    const fetch = createFetchMock(
      ['base', 'other', 'claims', 'path', 'renewed'].map(
        (token) => () => jsonResponse({ access_token: token, expires_in: 3600 }),
      ),
    )
    vi.stubGlobal('fetch', fetch)
    const app = new ConfidentialClientApplication({ auth })
    const plain = { scopes: ['Read', 'Write'] }
    const claims = {
      scopes: ['write', 'List'],
      claimsFromClient: '{"access_token":{"auth_time":null}}',
    }
    const path = { scopes: claims.scopes, fmiPath: 'fixture' }
    await app.acquireTokenByClientCredential(plain)
    await app.acquireTokenByClientCredential({ scopes })
    await app.acquireTokenByClientCredential(claims)
    await app.acquireTokenByClientCredential(path)
    await expect(app.acquireTokenByClientCredential(plain)).resolves.toMatchObject({
      accessToken: 'renewed',
      fromCache: false,
    })
    await expect(app.acquireTokenByClientCredential(claims)).resolves.toMatchObject({
      accessToken: 'claims',
      fromCache: true,
    })
    await expect(app.acquireTokenByClientCredential(path)).resolves.toMatchObject({
      accessToken: 'path',
      fromCache: true,
    })
    await expect(app.acquireTokenByClientCredential({ scopes })).resolves.toMatchObject({
      accessToken: 'other',
      fromCache: true,
    })
    expect(fetch).toHaveBeenCalledTimes(5)
  })

  test('uses the tenant endpoint and returns an application result with cache and refresh information', async () => {
    const calls: URLSearchParams[] = []
    const fetch = createFetchMock(
      ['first', 'fresh'].map((token) => (url, init) => {
        expect(url).toBe(`${authority}/oauth2/v2.0/token`)
        expect(new Headers(init.headers).get('client-request-id')).toBe('trace')
        calls.push(new URLSearchParams(getBodyString(init.body)))
        return jsonResponse({ access_token: token, expires_in: 3600, refresh_in: 1800 })
      }),
    )
    vi.stubGlobal('fetch', fetch)
    const client = new ConfidentialClientApplication({
      auth,
      system: { disableInternalRetries: true },
    })
    const request = { scopes, correlationId: 'trace' }
    const result: Msal.AuthenticationResult = await client.acquireTokenByClientCredential(request)
    expect(result.expiresOn).toBeInstanceOf(Date)
    expect(result.refreshOn).toBeInstanceOf(Date)
    expect(result).toMatchObject({
      authority: `${authority}/`,
      tenantId: '',
      scopes,
      account: null,
      accessToken: 'first',
      tokenType: 'Bearer',
      fromCache: false,
      correlationId: 'trace',
    })
    await expect(client.acquireTokenByClientCredential(request)).resolves.toMatchObject({
      fromCache: true,
      accessToken: 'first',
    })
    await expect(
      client.acquireTokenByClientCredential({ ...request, skipCache: true }),
    ).resolves.toMatchObject({ fromCache: false, accessToken: 'fresh' })
    expect(Object.fromEntries(calls[0] ?? [])).toStrictEqual({
      client_id: 'app',
      client_secret: 'fixture',
      grant_type: 'client_credentials',
      scope: scopes[0],
    })
    await expect(
      client.acquireTokenByClientCredential({ ...request, claims: '{}', claimsFromClient: '{ }' }),
    ).resolves.toMatchObject({ accessToken: 'fresh', fromCache: true })
    expect(calls).toHaveLength(2)
  })

  test('merges challenge and client claims and renews the plain token separately', async () => {
    const forms: URLSearchParams[] = []
    const fetch = createFetchMock(
      ['base', 'client', 'refreshed', 'renewed'].map((token) => (_url, init) => {
        forms.push(new URLSearchParams(getBodyString(init.body)))
        return jsonResponse({ access_token: token, expires_in: 3600 })
      }),
    )
    vi.stubGlobal('fetch', fetch)
    const app = new ConfidentialClientApplication({
      auth: { ...auth, clientCapabilities: ['CP1'] },
    })
    const claimsFromClient = JSON.stringify({ access_token: { acrs: { values: ['client'] } } })
    const claims = JSON.stringify({
      access_token: {
        acrs: { essential: true, values: ['server', 'other'] },
        auth_time: null,
      },
    })
    await app.acquireTokenByClientCredential({ scopes })
    await app.acquireTokenByClientCredential({ scopes, claimsFromClient })
    await expect(
      app.acquireTokenByClientCredential({ scopes, claimsFromClient, claims }),
    ).resolves.toMatchObject({ accessToken: 'refreshed', fromCache: false })
    expect(JSON.parse(forms[2]?.get('claims') ?? '')).toStrictEqual({
      access_token: {
        acrs: { essential: true, values: ['client'] },
        auth_time: null,
        xms_cc: { values: ['CP1'] },
      },
    })
    await expect(
      app.acquireTokenByClientCredential({ scopes, claimsFromClient }),
    ).resolves.toMatchObject({ accessToken: 'refreshed', fromCache: true })
    await expect(app.acquireTokenByClientCredential({ scopes })).resolves.toMatchObject({
      accessToken: 'renewed',
      fromCache: false,
    })
  })

  test('cancels the service request without waiting for or cancelling a shared application token', async () => {
    const controller = new AbortController()
    const reason = new Error('cancelled')
    const response = setImmediate(jsonResponse({ access_token: 'application', expires_in: 3600 }))
    const tokenFetch = createFetchMock([async () => await response])
    vi.stubGlobal('fetch', tokenFetch)
    const app = new ConfidentialClientApplication({ auth })
    const fetch = vi.fn<typeof globalThis.fetch>()
    const client = new AzureClient({ credential: app, scope: scopes, fetch })
    const cancelled = rejectionOf(
      client.fetch('https://graph.microsoft.com/example', { signal: controller.signal }),
    )
    const other = app.acquireTokenByClientCredential({ scopes })
    controller.abort(reason)
    // The caller must be released before the token endpoint has answered.
    const outcome = await Promise.race([cancelled, response])
    await expect(other).resolves.toMatchObject({ accessToken: 'application' })
    expect(outcome).toBe(reason)
    expect(tokenFetch).toHaveBeenCalledTimes(1)
    expect(fetch).not.toHaveBeenCalled()
  })

  test('uses a fresh assertion on a cache miss and passes the result through AzureClient', async () => {
    const fetch = createFetchMock([
      (_url, init) => {
        const body = new URLSearchParams(getBodyString(init.body))
        expect(body.get('client_assertion')).toBe('signed')
        expect(body.has('client_secret')).toBe(false)
        return jsonResponse({ access_token: 'application', expires_in: 3600 })
      },
    ])
    vi.stubGlobal('fetch', fetch)
    const app = new ConfidentialClientApplication({
      auth: {
        authority,
        clientId: auth.clientId,
        clientAssertion: async ({ tokenEndpoint }) => {
          expect(tokenEndpoint).toBe(`${authority}/oauth2/v2.0/token`)
          return 'signed'
        },
      },
    })
    const client = new AzureClient({
      credential: app,
      scope: scopes,
      fetch: createFetchMock([
        (_url, init) => {
          expect(new Headers(init.headers).get('Authorization')).toBe('Bearer application')
          return new Response()
        },
      ]),
    })
    await client.fetch('https://graph.microsoft.com/example')
    await expect(app.acquireTokenByClientCredential({ scopes })).resolves.toMatchObject({
      fromCache: true,
    })
  })

  test('isolates a one-off assertion from the configured credential and forwards client capabilities', async () => {
    const fetch = createFetchMock(
      ['configured', 'override'].map((token) => (_url, init) => {
        const body = new URLSearchParams(getBodyString(init.body))
        expect(body.get('claims')).toBe('{"access_token":{"xms_cc":{"values":["CP1"]}}}')
        expect(body.get('client_secret')).toBe(token === 'configured' ? auth.clientSecret : null)
        expect(body.get('client_assertion')).toBe(token === 'override' ? 'signed' : null)
        return jsonResponse({ access_token: token, expires_in: 3600 })
      }),
    )
    vi.stubGlobal('fetch', fetch)
    const app = new ConfidentialClientApplication({
      auth: { ...auth, clientCapabilities: ['CP1'] },
    })
    await app.acquireTokenByClientCredential({ scopes })
    await expect(
      app.acquireTokenByClientCredential({ scopes, clientAssertion: 'signed' }),
    ).resolves.toMatchObject({ accessToken: 'override', fromCache: false })
    await expect(app.acquireTokenByClientCredential({ scopes })).resolves.toMatchObject({
      accessToken: 'configured',
      fromCache: true,
    })
  })

  test('keeps tenant caches separate and rejects an unconfigured authority host before fetching', async () => {
    const fetch = createFetchMock(
      ['tenant', 'other'].map((tenant) => (url) => {
        expect(new URL(url).pathname).toBe(`/${tenant}/oauth2/v2.0/token`)
        return jsonResponse({ access_token: tenant, expires_in: 3600 })
      }),
    )
    vi.stubGlobal('fetch', fetch)
    const app = new ConfidentialClientApplication({
      auth,
      system: { disableInternalRetries: true },
    })
    await app.acquireTokenByClientCredential({ scopes })
    await expect(
      app.acquireTokenByClientCredential({
        scopes,
        authority: 'https://login.microsoftonline.com/Other/',
      }),
    ).resolves.toMatchObject({
      accessToken: 'other',
      authority: 'https://login.microsoftonline.com/other/',
    })
    await expect(
      app.acquireTokenByClientCredential({ scopes, authority: `${authority}/v2.0` }),
    ).rejects.toThrow('authority')
    await expect(
      app.acquireTokenByClientCredential({ scopes, authority: 'https://other.invalid/tenant' }),
    ).rejects.toThrow('authority origin')
    expect(fetch).toHaveBeenCalledTimes(2)
  })
})
