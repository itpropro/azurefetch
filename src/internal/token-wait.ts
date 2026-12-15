import type { AbortSignalLike } from '../types'

const aborted = Symbol('aborted')

export function abortReason(signal: AbortSignalLike): unknown {
  return signal.reason ?? new DOMException('This operation was aborted', 'AbortError')
}

/** Stop waiting on cancellation. Only a credential that owns the request can cancel it. */
export async function waitForToken<T>(
  pending: Promise<T>,
  signal: AbortSignalLike | undefined,
  onAbort?: () => void,
): Promise<T> {
  if (signal === undefined) {
    return await pending
  }

  let listener: (() => void) | undefined
  const cancellation = new Promise<typeof aborted>((resolve) => {
    listener = () => {
      onAbort?.()
      resolve(aborted)
    }
    signal.addEventListener('abort', listener)
    // An acquisition can abort the caller synchronously before returning its promise.
    if (signal.aborted) {
      listener()
    }
  })

  try {
    const result = await Promise.race([cancellation, pending])
    if (result === aborted) {
      throw abortReason(signal)
    }
    return result
  } finally {
    if (listener !== undefined) {
      signal.removeEventListener('abort', listener)
    }
  }
}
