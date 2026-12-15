import { createHash } from 'node:crypto'

import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import {
  clearInteraction,
  handleRedirect,
  startPopup,
  startRedirect,
} from '../src/browser/interaction'

const options = {
  authority: 'https://login.microsoftonline.com/organizations',
  clientId: 'example',
  redirectUri: 'https://app.example/callback?lang=en',
  scopes: ['https://management.azure.com/user_impersonation'],
  state: 'original route',
  correlationId: 'request',
}
const location = {
  href: options.redirectUri,
  origin: new URL(options.redirectUri).origin,
  assign(url: string) {
    this.href = url
  },
}
const history = { state: { route: 'main' }, replaceState: vi.fn<History['replaceState']>() }

function callback(url: string): URL {
  const page = new URL(options.redirectUri)
  page.searchParams.set('code', 'one-time-code')
  page.searchParams.set('state', new URL(url).searchParams.get('state') ?? '')
  return page
}

beforeEach(() => {
  const items = new Map<string, string>()
  vi.stubGlobal('sessionStorage', {
    setItem(key: string, value: string) {
      items.set(key, value)
    },
    getItem: (key: string) => items.get(key) ?? null,
    removeItem(key: string) {
      items.delete(key)
    },
  })
  vi.stubGlobal('location', location)
  vi.stubGlobal('history', history)
  history.replaceState.mockReset()
  location.href = options.redirectUri
})

afterEach(() => {
  clearInteraction(options)
  vi.useRealTimers()
})

describe('browser sign-in', () => {
  test('binds a one-time redirect to an S256 challenge, keeping application state out of the URL', async () => {
    await startRedirect(options)
    const authorization = new URL(location.href)
    const params = authorization.searchParams
    expect(authorization.origin + authorization.pathname).toBe(
      `${options.authority}/oauth2/v2.0/authorize`,
    )
    expect(Object.fromEntries(params)).toMatchObject({
      response_type: 'code',
      response_mode: 'query',
      client_id: options.clientId,
      redirect_uri: options.redirectUri,
      code_challenge_method: 'S256',
      scope: 'https://management.azure.com/user_impersonation openid profile offline_access',
    })
    expect(params.has('code_verifier')).toBe(false)
    expect(params.get('state')).not.toBe(options.state)
    expect(params.get('nonce')).not.toBe(params.get('state'))
    const page = callback(location.href)
    page.hash = '#route'
    page.searchParams.set('session_state', 'session')
    location.href = page.href
    const code = handleRedirect(options)
    expect(code).toMatchObject({
      code: 'one-time-code',
      state: options.state,
      nonce: params.get('nonce'),
    })
    expect(code?.verifier).toHaveLength(43)
    expect(
      createHash('sha256')
        .update(code?.verifier ?? '')
        .digest('base64url'),
    ).toBe(params.get('code_challenge'))
    expect(history.replaceState).toHaveBeenCalledWith(
      history.state,
      '',
      `${options.redirectUri}#route`,
    )
    expect(() => handleRedirect(options)).toThrow('No pending sign-in')
  })

  test.each([
    {
      name: 'wrong state',
      change: (page: URL) => {
        page.searchParams.set('state', 'unknown')
      },
      error: 'state',
    },
    {
      name: 'duplicate code',
      change: (page: URL) => {
        page.searchParams.append('code', 'second')
      },
      error: 'duplicate',
    },
    {
      name: 'mixed error and code',
      change: (page: URL) => {
        page.searchParams.set('error', 'login_required')
      },
      error: 'response',
    },
    {
      name: 'another issuer',
      change: (page: URL) => {
        page.searchParams.set('iss', 'https://other.invalid/organizations/v2.0')
      },
      error: 'issuer',
    },
    {
      name: 'wrong route',
      change: (page: URL) => {
        page.pathname = '/different'
      },
      error: 'redirect URI',
    },
  ])('rejects $name before the exchange and scrubs the response', async ({ change, error }) => {
    await startRedirect(options)
    const page = callback(location.href)
    change(page)
    location.href = page.href
    expect(() => handleRedirect(options)).toThrow(error)
    expect(history.replaceState).toHaveBeenCalledOnce()
  })

  test('rejects expired state and preserves a subsequent claims challenge on interaction_required', async () => {
    vi.useFakeTimers()
    await startRedirect(options)
    location.href = callback(location.href).href
    vi.advanceTimersByTime(11 * 60_000)
    expect(() => handleRedirect(options)).toThrow('expired')
    await startRedirect(options)
    const page = callback(location.href)
    page.searchParams.delete('code')
    page.searchParams.set('error', 'interaction_required')
    const claims = '{"access_token":{"mfa":null}}'
    page.searchParams.set('claims', claims)
    location.href = page.href
    expect(() => handleRedirect(options)).toThrow(
      expect.objectContaining({
        name: 'InteractionRequiredAuthError',
        errorCode: 'interaction_required',
        claims,
      }),
    )
  })

  test('allows signing in again after navigating back from the authorization page', async () => {
    await startRedirect(options)
    const previous = location.href
    location.href = options.redirectUri
    await startRedirect(options)
    expect(new URL(location.href).searchParams.get('state')).not.toBe(
      new URL(previous).searchParams.get('state'),
    )
  })

  test('sign-out cancels a redirect while PKCE is still being prepared', async () => {
    const pending = startRedirect(options)
    clearInteraction(options)
    await expect(pending).rejects.toThrow('cancelled')
    expect(location.href).toBe(options.redirectUri)
  })

  test('closes a timed-out popup and releases the sign-in lock', async () => {
    vi.useFakeTimers()
    const popup = {
      closed: false,
      close: vi.fn<() => void>(),
      location: {
        get href(): string {
          throw new DOMException('Cross-origin location', 'SecurityError')
        },
        replace: vi.fn<(url: string) => void>(),
      },
    }
    vi.stubGlobal('open', () => popup)
    const timeout = startPopup(options)
    await vi.waitFor(() => {
      expect(popup.location.replace).toHaveBeenCalledOnce()
    })
    vi.setSystemTime(Date.now() + 11 * 60_000)
    vi.advanceTimersByTime(200)
    await expect(timeout).rejects.toThrow('timed out')
    expect(popup.close).toHaveBeenCalledOnce()
    vi.stubGlobal('open', () => null)
    await expect(startPopup(options)).rejects.toThrow('blocked')
  })

  test('opens the popup synchronously and lets only the parent consume its response', async () => {
    const popup = {
      closed: false,
      close: vi.fn<() => void>(),
      location: {
        href: 'about:blank',
        replace(url: string) {
          this.href = callback(url).href
        },
      },
    }
    const open = vi.fn<() => typeof popup>(() => popup)
    vi.stubGlobal('open', open)
    const pending = startPopup(options)
    expect(open).toHaveBeenCalledOnce()
    await expect(startRedirect(options)).rejects.toThrow('already in progress')
    await vi.waitFor(() => {
      expect(popup.location.href).not.toBe('about:blank')
    })
    location.href = popup.location.href
    expect(handleRedirect(options)).toBeNull()
    expect(history.replaceState).not.toHaveBeenCalled()
    await expect(pending).resolves.toMatchObject({ code: 'one-time-code', state: options.state })
    expect(popup.close).toHaveBeenCalledOnce()
  })
})
