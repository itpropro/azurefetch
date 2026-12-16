import type { AbortSignalLike, AccessToken, GetTokenOptions } from '../types'
import { challengeClaims } from './claims'
import { abortReason, waitForToken } from './token-wait'

const refreshSkewMs = 300_000
const failedRefreshCooldownMs = 30_000

interface CachedToken extends AccessToken {
  /** Scope spelling and order returned to MSAL callers on a cache hit. */
  scopes?: string[]
}

interface TokenEntry {
  cached?: CachedToken
  pending?: Acquisition
  callers: number
  started: number
  cachedOrder: number
  retryAfterTimestamp: number
}

export type TokenCache = Map<string, TokenEntry>

export interface TokenResult {
  token: CachedToken
  fromCache: boolean
}

type LoadToken = (signal: AbortSignal, claims?: string) => Promise<CachedToken>

/** One token request that callers join; it is cancelled once every waiting caller has aborted. */
class Acquisition {
  readonly #controller = new AbortController()
  readonly #promise: Promise<TokenResult>
  #settled = false
  #waiters = 0

  public constructor(load: (signal: AbortSignal) => Promise<TokenResult>) {
    this.#promise = this.#run(load)
  }

  public isJoinable(): boolean {
    return !this.#settled && !this.#controller.signal.aborted
  }

  public async join(signal: AbortSignalLike | undefined): Promise<TokenResult> {
    this.#waiters += 1
    return await waitForToken(this.#promise, signal, () => {
      this.#waiters -= 1
      if (this.#waiters === 0) {
        this.#controller.abort()
      }
    })
  }

  async #run(load: (signal: AbortSignal) => Promise<TokenResult>): Promise<TokenResult> {
    try {
      return await load(this.#controller.signal)
    } finally {
      this.#settled = true
    }
  }
}

/**
 * Keep only the token and live requests for each key. The loader belongs to this call so a
 * later refresh uses its own tenant and environment, even when two calls share a cache key.
 */
export async function getCachedToken(
  cache: TokenCache,
  key: string,
  {
    abortSignal,
    claims,
    skipCache,
  }: Pick<GetTokenOptions, 'abortSignal' | 'claims'> & { skipCache?: boolean },
  load: LoadToken,
): Promise<TokenResult> {
  if (abortSignal?.aborted === true) {
    throw abortReason(abortSignal)
  }

  let entry = cache.get(key)
  if (entry === undefined) {
    entry = { callers: 0, started: 0, cachedOrder: 0, retryAfterTimestamp: 0 }
    cache.set(key, entry)
  }

  const challenge = challengeClaims(claims)
  const force = skipCache === true || challenge !== undefined
  const cached = force ? undefined : readCachedToken(entry)
  if (cached !== undefined) {
    return cached
  }

  let request = force ? undefined : entry.pending
  if (request?.isJoinable() !== true) {
    request = acquire(entry, load, challenge, force)
    if (!force) {
      entry.pending = request
    }
  }

  entry.callers += 1
  try {
    return await request.join(abortSignal)
  } finally {
    if (entry.pending === request && !request.isJoinable()) {
      entry.pending = undefined
    }
    entry.callers -= 1
    // A concurrent challenge or a replacement for a cancelled request may still fill this key.
    if (
      entry.callers === 0 &&
      (entry.cached === undefined || Date.now() >= entry.cached.expiresOnTimestamp)
    ) {
      cache.delete(key)
    }
  }
}

function acquire(
  entry: TokenEntry,
  load: LoadToken,
  claims: string | undefined,
  force: boolean,
): Acquisition {
  entry.started += 1
  const order = entry.started
  return new Acquisition(async (signal) => {
    let token: CachedToken
    try {
      token = await load(signal, claims)
      signal.throwIfAborted()
    } catch (error) {
      if (
        force ||
        signal.aborted ||
        entry.cached === undefined ||
        Date.now() >= entry.cached.expiresOnTimestamp
      ) {
        throw error
      }
      if (order > entry.cachedOrder) {
        entry.retryAfterTimestamp = Date.now() + failedRefreshCooldownMs
      }
      return { token: entry.cached, fromCache: true }
    }

    // A refresh that started before the cached token, such as a claims result, must not replace it.
    if (order > entry.cachedOrder) {
      entry.cached = token
      entry.cachedOrder = order
      entry.retryAfterTimestamp = 0
    }
    return { token, fromCache: false }
  })
}

export function readCachedToken({
  cached,
  retryAfterTimestamp,
}: TokenEntry): TokenResult | undefined {
  const now = Date.now()
  if (
    cached !== undefined &&
    now < cached.expiresOnTimestamp &&
    (now < retryAfterTimestamp || !isDueForRefresh(cached, now))
  ) {
    return { token: cached, fromCache: true }
  }
  return undefined
}

export function isDueForRefresh(token: AccessToken, now: number): boolean {
  return (
    now >= (token.refreshAfterTimestamp ?? Number.POSITIVE_INFINITY) ||
    now >= token.expiresOnTimestamp - refreshSkewMs
  )
}
