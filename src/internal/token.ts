import type { AbortSignalLike, AccessToken, GetTokenOptions } from '../types'
import { challengeClaims } from './token-options'

const refreshSkewMs = 300_000
const failedRefreshCooldownMs = 30_000
const aborted = Symbol('aborted')

interface TokenEntry {
  cached?: AccessToken
  pending?: Acquisition
  callers: number
  started: number
  cachedOrder: number
  retryAfterTimestamp: number
}

export type TokenCache = Map<string, TokenEntry>

interface TokenResult {
  token: AccessToken
  fromCache: boolean
}

type LoadToken = (signal: AbortSignal, claims?: string) => Promise<AccessToken>

function abortReason(signal: AbortSignalLike): unknown {
  return signal.reason ?? new DOMException('This operation was aborted', 'AbortError')
}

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
    if (signal === undefined) {
      return await this.#promise
    }

    const abort = listenForAbort(signal, () => {
      this.#waiters -= 1
      if (this.#waiters === 0) {
        this.#controller.abort()
      }
    })
    try {
      const result = await Promise.race([this.#promise, abort.promise])
      if (result === aborted) {
        throw abortReason(signal)
      }

      return result
    } finally {
      abort.remove()
    }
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
  if (!force && entry.cached !== undefined && isUsable(entry.cached, entry.retryAfterTimestamp)) {
    return { token: entry.cached, fromCache: true }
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
    let token: AccessToken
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

function listenForAbort(
  signal: AbortSignalLike,
  onAbort: () => void,
): { promise: Promise<typeof aborted>; remove: () => void } {
  let listener: (() => void) | undefined
  const promise = new Promise<typeof aborted>((resolve) => {
    listener = () => {
      onAbort()
      resolve(aborted)
    }
    signal.addEventListener('abort', listener)
    if (signal.aborted) {
      listener()
    }
  })

  return {
    promise,
    remove: () => {
      if (listener !== undefined) {
        signal.removeEventListener('abort', listener)
      }
    },
  }
}

function isUsable(token: AccessToken, retryAfterTimestamp: number): boolean {
  const now = Date.now()
  return (
    now < token.expiresOnTimestamp && (now < retryAfterTimestamp || !isDueForRefresh(token, now))
  )
}

function isDueForRefresh(token: AccessToken, now: number): boolean {
  return (
    now >= (token.refreshAfterTimestamp ?? Number.POSITIVE_INFINITY) ||
    now >= token.expiresOnTimestamp - refreshSkewMs
  )
}
