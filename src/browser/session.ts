import { jsonProperty, parseSensitiveJson, readString } from '../internal/json'
import type { AccountBinding, Identity } from './identity'

export const BrowserCacheLocation = {
  MemoryStorage: 'memoryStorage',
  SessionStorage: 'sessionStorage',
} as const

export type BrowserCacheLocation = (typeof BrowserCacheLocation)[keyof typeof BrowserCacheLocation]

export function accountBinding({ account, idTokenClaims }: Identity): AccountBinding {
  return { sub: idTokenClaims.sub, iss: idTokenClaims.iss, homeAccountId: account.homeAccountId }
}

export interface SavedSession extends AccountBinding {
  scopes: string[]
  refreshToken: string
  nonce: string
}

function isSavedSession(value: unknown): value is SavedSession {
  const scopes = jsonProperty(value, 'scopes')
  return (
    Array.isArray(scopes) &&
    scopes.every((scope) => typeof scope === 'string') &&
    ['refreshToken', 'nonce', 'sub', 'iss', 'homeAccountId'].every(
      (key) => (readString(value, key) ?? '') !== '',
    )
  )
}

/** Storage provides refresh inputs only. Identity always comes from a new token response. */
export function readSession(key: string): SavedSession | undefined {
  const text = globalThis.sessionStorage.getItem(key)
  if (text === null) {
    return undefined
  }
  try {
    const saved = parseSensitiveJson(text, () => new Error('Invalid saved session'))
    if (isSavedSession(saved)) {
      return saved
    }
  } catch {
    // Drop unreadable data so that the next interactive sign-in can start cleanly.
  }
  globalThis.sessionStorage.removeItem(key)
  return undefined
}
