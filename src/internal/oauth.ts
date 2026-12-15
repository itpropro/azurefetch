import { TokenRequestError } from '../token-request-error'
import type { AccessToken } from '../types'
import { jsonProperty, parseSensitiveJson, readErrorBody, readString } from './json'
import { defaultFetch, sendWithRetry, validatedUrl } from './request-core'
import type { RetryOptions } from './request-core'
import { sanitizeAuthorityHost } from './url'

export const jwtBearerAssertionType = 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer'
const digitsOnly = /^\d+$/u

export function tokenEndpoint(
  tenantId: string,
  authorityHost = 'https://login.microsoftonline.com',
): string {
  return `${sanitizeAuthorityHost(authorityHost)}/${tenantId}/oauth2/v2.0/token`
}

export async function postTokenForm(
  url: string,
  form: Record<string, string>,
  scopes: string[],
  options: { fetch?: typeof globalThis.fetch; retryOptions?: RetryOptions },
  signal?: AbortSignal,
  claims?: string,
  correlationId?: string,
): Promise<unknown> {
  const body = new URLSearchParams({ ...form, scope: scopes.join(' ') })
  if (claims !== undefined) {
    body.set('claims', claims)
  }

  return await fetchJson(
    url,
    {
      method: 'POST',
      body,
      signal,
      headers: correlationId === undefined ? undefined : { 'client-request-id': correlationId },
    },
    options.fetch ?? defaultFetch,
    options.retryOptions,
  )
}

/** Sends an OAuth token request with retries and maps error responses to `TokenRequestError`. */
export async function fetchJson(
  input: string | URL,
  init: RequestInit,
  fetcher: typeof globalThis.fetch,
  retryOptions?: RetryOptions,
): Promise<unknown> {
  const url = validatedUrl(input, init)
  const response = await sendWithRetry(
    async () => await fetcher(url, { ...init, redirect: 'manual' }),
    {
      ...retryOptions,
      signal: init.signal,
      body: init.body,
    },
  )
  if (response.ok) {
    return parseSensitiveJson(
      await response.text(),
      () => new TokenRequestError('Token response is not valid JSON'),
    )
  }

  const payload = await readErrorBody(response)
  const error = jsonProperty(payload, 'error')
  const code = typeof error === 'string' ? error : jsonProperty(error, 'code')
  const description = jsonProperty(payload, 'error_description')
  const status = `${response.status} ${response.statusText}`

  throw new TokenRequestError(
    typeof description === 'string' ? `${status}: ${description}` : status,
    response.status,
    typeof code === 'string' ? code : undefined,
    undefined,
    readString(payload, 'claims'),
  )
}

/** Normalizes an OAuth or managed identity token response. */
export function normalizeToken(payload: unknown, now = Date.now()): AccessToken {
  const accessToken = jsonProperty(payload, 'access_token')
  if (typeof accessToken !== 'string' || accessToken.length === 0) {
    throw new TypeError('Missing access_token')
  }

  const expiresIn = parseSeconds(jsonProperty(payload, 'expires_in'))
  const expiresOnTimestamp =
    parseTimestamp(jsonProperty(payload, 'expires_on')) ??
    (expiresIn === undefined ? undefined : now + expiresIn * 1000)
  if (expiresOnTimestamp === undefined) {
    throw new TypeError('Unable to parse token expiration')
  }

  const refreshIn = parseSeconds(jsonProperty(payload, 'refresh_in'))
  return {
    token: accessToken,
    tokenType: 'Bearer',
    expiresOnTimestamp,
    refreshAfterTimestamp: refreshIn === undefined ? undefined : now + refreshIn * 1000,
  }
}

/** Normalizes the JSON printed by Azure CLI and Azure PowerShell. */
export function normalizeCommandToken(output: string): AccessToken {
  const payload = parseSensitiveJson(
    output,
    () => new TokenRequestError('Failed to parse command output as JSON'),
  )
  const accessToken = jsonProperty(payload, 'accessToken')
  if (typeof accessToken !== 'string' || accessToken.length === 0) {
    throw new TokenRequestError('Missing accessToken in command response')
  }

  const expiresOnTimestamp = parseTimestamp(
    jsonProperty(payload, 'expires_on') ?? jsonProperty(payload, 'expiresOn'),
  )
  if (expiresOnTimestamp === undefined) {
    throw new TokenRequestError('Unable to parse command token expiration')
  }

  return { token: accessToken, tokenType: 'Bearer', expiresOnTimestamp }
}

function parseSeconds(value: unknown): number | undefined {
  const seconds = typeof value === 'string' && digitsOnly.test(value) ? Number(value) : value
  return typeof seconds === 'number' && Number.isFinite(seconds) ? seconds : undefined
}

/** Accepts epoch seconds or milliseconds, as numbers or digit strings, and date strings. */
function parseTimestamp(value: unknown): number | undefined {
  const epoch = parseSeconds(value)
  if (epoch !== undefined) {
    return epoch > 1_000_000_000_000 ? epoch : epoch * 1000
  }

  const date = typeof value === 'string' ? Date.parse(value) : Number.NaN
  return Number.isNaN(date) ? undefined : date
}
