import type { AuthenticationResult } from '../confidential-client-application'
import type { AccessToken, GetTokenOptions, TokenCredential } from '../types'
import { waitForToken } from './token-wait'

export const storageOAuthScope = 'https://storage.azure.com/.default'
export const keyVaultOAuthScope = 'https://vault.azure.net/.default'
export const appConfigurationOAuthScope = 'https://appconfig.azure.com/.default'

/** Uses the global `fetch` at call time, bound to the global object as browsers and workers require. */
export const defaultFetch: typeof globalThis.fetch = async (input, init) =>
  await globalThis.fetch(input, init)

export function formatAuthorizationHeader(token: AccessToken): string {
  return `${token.tokenType ?? 'Bearer'} ${token.token}`
}

interface HeaderCredential {
  getAuthorizationHeader: (scope?: string | string[], options?: GetTokenOptions) => Promise<string>
}

/** The only part of an MSAL application a service request needs. */
interface ApplicationCredential {
  acquireTokenByClientCredential: (request: {
    scopes: string[]
  }) => Promise<Pick<AuthenticationResult, 'accessToken' | 'tokenType'> | null>
}

export type AzureRequestCredential = HeaderCredential | TokenCredential | ApplicationCredential

/** Signs the complete request, as App Configuration access keys require. */
export interface RequestSigningCredential {
  signRequest: (request: Request) => Promise<void>
}

export function resolveRequiredScopes(scope: string | string[]): string[] {
  const scopes = (Array.isArray(scope) ? scope : [scope])
    .map((value) => value.trim())
    .filter((value) => value.length > 0)

  if (scopes.length === 0) {
    throw new TypeError('At least one non-empty scope is required')
  }

  return scopes
}

export async function getAuthorizationHeader(
  credential: AzureRequestCredential,
  scope: string | string[],
  abortSignal?: AbortSignal,
): Promise<string> {
  abortSignal?.throwIfAborted()
  const options: [GetTokenOptions?] = abortSignal === undefined ? [] : [{ abortSignal }]
  if ('getAuthorizationHeader' in credential) {
    return await credential.getAuthorizationHeader(scope, ...options)
  }

  const scopes = resolveRequiredScopes(scope)
  if (!('getToken' in credential)) {
    const result = await waitForToken(
      credential.acquireTokenByClientCredential({ scopes }),
      abortSignal,
    )
    abortSignal?.throwIfAborted()
    if (result === null || result.accessToken === '') {
      throw new Error('Unable to resolve an application token')
    }
    return `${result.tokenType} ${result.accessToken}`
  }

  return await tokenHeader(credential, scopes, ...options)
}

export async function tokenHeader(
  credential: TokenCredential,
  scopes: string[],
  ...options: [GetTokenOptions?]
): Promise<string> {
  const token = await credential.getToken(scopes, ...options)
  if (token === null) {
    throw new Error('Unable to resolve a token from the configured credential')
  }

  return formatAuthorizationHeader(token)
}

export const defaultRetryableStatuses = [408, 429, 500, 502, 503, 504]
export const defaultMaxRetryDelayInMs = 60_000

const decimalNumber = /^-?\d+(?:\.\d+)?$/u

export interface RetryContext {
  /** Zero-based number of the attempt that failed. */
  attempt: number
  response?: Response
  error?: unknown
  /** Wait the service asked for in `retry-after-ms`, `x-ms-retry-after-ms` or `Retry-After`. */
  retryAfterInMs?: number
}

export interface RetryOptions {
  /** Retries after the first attempt; `0` disables retries. Defaults to 3. */
  maxRetries?: number
  /** Base of the exponential wait. Defaults to 1000. */
  retryDelayInMs?: number
  /** Longest wait; a longer service wait hint stops retrying. Defaults to 60000. */
  maxRetryDelayInMs?: number
  /** Defaults to 408, 429, 500, 502, 503 and 504. Network errors are always retryable. */
  retryableStatuses?: number[]
  /** Decides whether to retry; `undefined` keeps the default decision. */
  shouldRetry?: (context: RetryContext) => boolean | undefined
  /** Wait before the next attempt in milliseconds; `undefined` keeps the default wait. */
  retryDelay?: (context: RetryContext) => number | undefined
}

export interface RetrySettings extends RetryOptions {
  signal?: AbortSignal | null
  /** A stream body is consumed by the first attempt, so it is never retried. */
  body?: BodyInit | null
  /** Prepare one new authorization, only if the service sent a supported 401 challenge. */
  onChallenge?: (response: Response) => (() => Promise<void>) | undefined
}

/**
 * Builds the request once without its body, so fetch rejects a malformed URL, method or header
 * here instead of on every retry.
 */
export function validatedUrl(input: string | URL, init: RequestInit): string {
  return new Request(input, { method: init.method, headers: init.headers }).url
}

/** Sends one HTTP request, retrying network errors and transient statuses after a wait. */
export async function sendWithRetry(
  send: (canRetry: boolean) => Promise<Response>,
  { signal, body, ...options }: RetrySettings = {},
): Promise<Response> {
  const maxRetries = body instanceof ReadableStream ? 0 : (options.maxRetries ?? 3)
  const retryDelayInMs = options.retryDelayInMs ?? 1000
  const maxRetryDelayInMs = options.maxRetryDelayInMs ?? defaultMaxRetryDelayInMs
  const retryableStatuses = options.retryableStatuses ?? defaultRetryableStatuses

  let onChallenge = options.onChallenge

  const sendAttempt = async (attempt: number): Promise<Response> => {
    signal?.throwIfAborted()
    let context: RetryContext
    let retryable: boolean
    let reauthorize: (() => Promise<void>) | undefined
    try {
      const response = await send(attempt < maxRetries)
      if (attempt >= maxRetries) {
        return response
      }
      if (response.status === 401) {
        reauthorize = onChallenge?.(response)
      }
      retryable = reauthorize !== undefined || retryableStatuses.includes(response.status)
      if (!retryable && options.shouldRetry === undefined) {
        return response
      }
      context = { attempt, response, retryAfterInMs: parseRetryAfter(response.headers) }
    } catch (error) {
      signal?.throwIfAborted()
      context = { attempt, error }
      retryable = true
    }

    const withinHint = (context.retryAfterInMs ?? 0) <= maxRetryDelayInMs
    if (attempt >= maxRetries || !(options.shouldRetry?.(context) ?? (retryable && withinHint))) {
      if (context.response !== undefined) {
        return context.response
      }

      throw context.error
    }

    const delayInMs =
      options.retryDelay?.(context) ??
      context.retryAfterInMs ??
      (reauthorize === undefined ? exponentialDelay(attempt, retryDelayInMs, maxRetryDelayInMs) : 0)
    await context.response?.body?.cancel()
    await wait(Math.max(0, delayInMs), signal)
    if (reauthorize !== undefined) {
      // Token failures (including interaction_required) are not transient fetch errors.
      onChallenge = undefined
      await reauthorize()
    }
    return await sendAttempt(attempt + 1)
  }

  return await sendAttempt(0)
}

/** Exponential wait with jitter that keeps it between 80% and 100% of the exponential value. */
export function exponentialDelay(
  attempt: number,
  retryDelayInMs: number,
  maxRetryDelayInMs: number,
): number {
  return Math.min(maxRetryDelayInMs, retryDelayInMs * 2 ** attempt) * (0.8 + Math.random() * 0.2)
}

/** The first valid wait hint; a past `Retry-After` date means no wait. */
function parseRetryAfter(headers: Headers): number | undefined {
  for (const name of ['retry-after-ms', 'x-ms-retry-after-ms']) {
    const milliseconds = parseNonNegative(headers.get(name))
    if (milliseconds !== undefined) {
      return milliseconds
    }
  }

  const retryAfter = headers.get('retry-after')?.trim()
  if (retryAfter === undefined || decimalNumber.test(retryAfter)) {
    const seconds = parseNonNegative(retryAfter)
    return seconds === undefined ? undefined : seconds * 1000
  }

  const date = Date.parse(retryAfter)
  return Number.isNaN(date) ? undefined : Math.max(0, date - Date.now())
}

function parseNonNegative(value: string | null | undefined): number | undefined {
  const trimmed = value?.trim()
  if (trimmed === undefined || !decimalNumber.test(trimmed)) {
    return undefined
  }

  const number = Number(trimmed)
  return number >= 0 ? number : undefined
}

async function wait(delayInMs: number, signal: AbortSignal | null | undefined): Promise<void> {
  // The signal can abort while a discarded body is cancelled, before the listener exists.
  signal?.throwIfAborted()
  const cleanup = new AbortController()
  try {
    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, delayInMs)
      signal?.addEventListener(
        'abort',
        () => {
          clearTimeout(timer)
          resolve()
        },
        { signal: cleanup.signal },
      )
    })
  } finally {
    cleanup.abort()
  }

  signal?.throwIfAborted()
}
