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
import { createFetchMock, getBodyString, jsonResponse } from './helpers'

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

  test('uses the tenant endpoint and returns an application result with cache and refresh information', async () => {
    const calls: URLSearchParams[] = []
    const fetch = createFetchMock(
      ['first', 'fresh', 'challenged'].map((token) => (url, init) => {
        expect(url).toBe(`${authority}/oauth2/v2.0/token`)
        expect(new Headers(init.headers).get('client-request-id')).toBe('trace')
        calls.push(new URLSearchParams(getBodyString(init.body)))
        return jsonResponse({ access_token: token, expires_in: 3600, refresh_in: 1800 })
      }),
    )
    vi.stubGlobal('fetch', fetch)
    const client = new ConfidentialClientApplication({ auth })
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
    await expect(
      client.acquireTokenByClientCredential({ ...request, claims: '{}' }),
    ).resolves.toMatchObject({ accessToken: 'challenged' })
    expect(Object.fromEntries(calls[0] ?? [])).toStrictEqual({
      client_id: 'app',
      client_secret: 'fixture',
      grant_type: 'client_credentials',
      scope: scopes[0],
    })
    expect(calls[2]?.get('claims')).toBe('{}')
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
    const app = new ConfidentialClientApplication({ auth })
    await app.acquireTokenByClientCredential({ scopes })
    await expect(
      app.acquireTokenByClientCredential({
        scopes,
        authority: 'https://login.microsoftonline.com/other/',
      }),
    ).resolves.toMatchObject({ accessToken: 'other' })
    await expect(
      app.acquireTokenByClientCredential({ scopes, authority: 'https://other.invalid/tenant' }),
    ).rejects.toThrow('authority origin')
    expect(fetch).toHaveBeenCalledTimes(2)
  })
})
