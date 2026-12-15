import { beforeEach, describe, expect, test, vi } from 'vitest'

import { AzureClient } from '../src/client'
import { DefaultAzureCredential } from '../src/default-azure-credential'
import type { AccessToken, TokenCredential } from '../src/types'
import { clearCredentialEnvironment, createFetchMock, getBodyString, jsonResponse } from './helpers'

function recordingFetch() {
  return vi.fn<typeof fetch>(async () => new Response(null, { status: 204 }))
}

function sentRequest(fetcher: ReturnType<typeof recordingFetch>): Request {
  const [input, init] = fetcher.mock.calls[0] ?? []
  if (input === undefined) {
    throw new Error('Expected a request')
  }

  if (input instanceof Request && init === undefined) {
    return input
  }
  return new Request(input, init)
}

describe('AzureClient', () => {
  beforeEach(() => {
    clearCredentialEnvironment()
  })

  test('rejects HTTP authority hosts during construction', () => {
    expect(() => new AzureClient({ authorityHost: 'http://identity.test' })).toThrow(
      'authorityHost must use HTTPS',
    )
    expect(() => new DefaultAzureCredential({ authorityHost: 'http://identity.test' })).toThrow(
      'authorityHost must use HTTPS',
    )
  })

  test.each([
    { tokenType: undefined, expected: 'Bearer token-value' },
    { tokenType: 'pop' as const, expected: 'pop token-value' },
  ])('authorizes with token credentials of type $tokenType', async ({ tokenType, expected }) => {
    const fetcher = recordingFetch()
    const getToken = vi.fn<() => Promise<AccessToken>>(async () => ({
      token: 'token-value',
      tokenType,
      expiresOnTimestamp: Date.now() + 60_000,
    }))

    await new AzureClient({ credential: { getToken }, fetch: fetcher }).fetch(
      'https://example.com',
      { method: 'POST' },
    )

    const request = sentRequest(fetcher)
    expect(request.method).toBe('POST')
    expect(request.redirect).toBe('follow')
    expect(request.headers.get('Authorization')).toBe(expected)
    expect(getToken).toHaveBeenCalledWith(['https://storage.azure.com/.default'])
  })

  test('only requests token credentials for HTTPS service URLs', async () => {
    const getAuthorizationHeader = vi.fn<() => Promise<string>>(async () => 'Bearer local-test')
    const fetcher = recordingFetch()
    const client = new AzureClient({ credential: { getAuthorizationHeader }, fetch: fetcher })

    await expect(client.fetch('http://example.test')).rejects.toThrow('must use HTTPS')
    expect(getAuthorizationHeader).not.toHaveBeenCalled()
    expect(fetcher).not.toHaveBeenCalled()
  })

  test('preserves the redirect and referrer settings of an input Request', async () => {
    const fetcher = recordingFetch()
    const client = new AzureClient({
      credential: { getAuthorizationHeader: async () => 'Bearer local-test' },
      fetch: fetcher,
    })
    await client.fetch(
      new Request('https://example.test', {
        redirect: 'follow',
        referrer: 'https://origin.test/',
        referrerPolicy: 'no-referrer',
      }),
    )

    expect(sentRequest(fetcher).redirect).toBe('follow')
    expect(sentRequest(fetcher).referrer).toBe('https://origin.test/')
    expect(sentRequest(fetcher).referrerPolicy).toBe('no-referrer')
  })

  test('prefers getAuthorizationHeader over getToken on mixed credentials', async () => {
    const fetcher = recordingFetch()
    const getToken = vi.fn<() => Promise<AccessToken>>(async () => ({
      token: 'token-value',
      expiresOnTimestamp: 0,
    }))

    await new AzureClient({
      credential: { getAuthorizationHeader: async () => 'Bearer header-token', getToken },
      fetch: fetcher,
    }).fetch('https://example.com')

    expect(sentRequest(fetcher).headers.get('Authorization')).toBe('Bearer header-token')
    expect(getToken).not.toHaveBeenCalled()
  })

  test('supports per-request credential and scope overrides', async () => {
    const fetcher = recordingFetch()
    const defaultCredential = {
      getAuthorizationHeader: vi.fn<(scope?: string | string[]) => Promise<string>>(
        async () => 'Bearer default',
      ),
    }
    const overrideCredential = {
      getAuthorizationHeader: vi.fn<(scope?: string | string[]) => Promise<string>>(
        async () => 'Bearer override',
      ),
    }

    await new AzureClient({ credential: defaultCredential, fetch: fetcher }).fetch(
      'https://example.com',
      {
        azure: { credential: overrideCredential, scope: 'https://graph.microsoft.com/.default' },
      },
    )

    expect(defaultCredential.getAuthorizationHeader).not.toHaveBeenCalled()
    expect(overrideCredential.getAuthorizationHeader).toHaveBeenCalledWith(
      'https://graph.microsoft.com/.default',
    )
    expect(sentRequest(fetcher).headers.get('Authorization')).toBe('Bearer override')
  })

  test('forwards cancellation to an in-progress token request', async () => {
    const controller = new AbortController()
    const fetcher = recordingFetch()
    const reason = new Error('cancelled')
    let tokenSawAbort = false
    const getToken: TokenCredential['getToken'] = async (_scopes, options) => {
      const signal = options?.abortSignal
      controller.abort(reason)
      if (signal?.aborted === true) {
        tokenSawAbort = true
        throw reason
      }
      return { token: 'local-test', expiresOnTimestamp: 0 }
    }
    const client = new AzureClient({ credential: { getToken }, fetch: fetcher })

    await expect(client.fetch('https://example.test', { signal: controller.signal })).rejects.toBe(
      reason,
    )
    expect(tokenSawAbort).toBe(true)
    expect(fetcher).not.toHaveBeenCalled()
  })

  test('uses the effective request signal when a caller detaches an input Request', async () => {
    const input = new Request('https://example.test', { signal: AbortSignal.abort() })
    const fetcher = recordingFetch()
    const getToken = vi.fn<TokenCredential['getToken']>().mockResolvedValue({
      token: 'local-test',
      expiresOnTimestamp: 0,
    })
    const client = new AzureClient({ credential: { getToken }, fetch: fetcher })

    await expect(client.fetch(input, { signal: null })).resolves.toMatchObject({ status: 204 })
    expect(getToken.mock.calls[0]?.[1]?.abortSignal?.aborted).toBe(false)
    expect(sentRequest(fetcher).signal.aborted).toBe(false)
  })

  test('calls the global fetch with the receiver browsers and workers require', async () => {
    vi.stubGlobal('fetch', async function strictFetch(this: unknown) {
      if (this !== globalThis && this !== undefined) {
        throw new TypeError('Illegal invocation')
      }

      return new Response(null, { status: 204 })
    })
    const client = new AzureClient({
      credential: { getAuthorizationHeader: async () => 'Bearer token' },
    })

    await expect(client.fetch('https://example.com')).resolves.toMatchObject({ status: 204 })
  })

  test('concurrent first requests share one default credential per authority', async () => {
    vi.stubEnv('AZURE_TENANT_ID', 'tenant')
    vi.stubEnv('AZURE_CLIENT_ID', 'client')
    vi.stubEnv('AZURE_CLIENT_SECRET', 'secret')
    const requests: string[] = []
    const client = new AzureClient({
      fetch: async (input) => {
        if (input instanceof Request) {
          return new Response()
        }
        requests.push(new URL(input).hostname)
        return jsonResponse({ access_token: 'token', expires_in: 3600 })
      },
    })
    await Promise.all(
      ['one', 'one', 'two'].map(
        async (host) =>
          await client.fetch('https://example.test', {
            azure: { authorityHost: `https://${host}.test` },
          }),
      ),
    )
    requests.sort()
    expect(requests).toStrictEqual(['one.test', 'two.test'])
  })

  test('falls back to the default credential chain with the per-request authority host', async () => {
    vi.stubEnv('AZURE_TENANT_ID', 'tenant')
    vi.stubEnv('AZURE_CLIENT_ID', 'client')
    vi.stubEnv('AZURE_CLIENT_SECRET', 'secret')
    const fetcher = createFetchMock([
      (url, init) => {
        expect(url).toBe('https://login.override.test/tenant/oauth2/v2.0/token')
        expect(new URLSearchParams(getBodyString(init.body)).get('scope')).toBe(
          'https://graph.microsoft.com/.default',
        )
        return jsonResponse({ access_token: 'chain-token', expires_in: 3600 })
      },
      (_url, init) => {
        expect(new Headers(init.headers).get('Authorization')).toBe('Bearer chain-token')
        return new Response(null, { status: 204 })
      },
    ])

    const response = await new AzureClient({
      authorityHost: 'https://login.default.test',
      fetch: fetcher,
    }).fetch('https://example.com', {
      azure: {
        scope: 'https://graph.microsoft.com/.default',
        authorityHost: 'https://login.override.test',
      },
    })

    expect(response.status).toBe(204)
  })
})
