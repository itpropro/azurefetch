import { parseSensitiveJson } from './json'

/** A blank claims challenge is no challenge. */
export function challengeClaims(claims: string | undefined): string | undefined {
  return claims?.trim() === '' ? undefined : claims
}

export type ClaimValue = string | number | boolean | null | ClaimValue[] | Claims

interface Claims {
  [key: string]: ClaimValue
}

function isClaimsObject(value: unknown): value is Claims {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function parseClaims(text: string | undefined): Claims | undefined {
  if (text === undefined || text.trim() === '') {
    return undefined
  }
  const value = parseSensitiveJson(text, () => new TypeError('claims must be a JSON object'))
  if (!isClaimsObject(value)) {
    throw new TypeError('claims must be a JSON object')
  }
  return Object.keys(value).length === 0 ? undefined : value
}

// Merge objects recursively. A client value replaces any overlapping array, scalar or null.
export function mergeClaims(challenge: Claims, client: Claims): Claims {
  const merged = { ...challenge, ...client }
  for (const [key, value] of Object.entries(client)) {
    const base = challenge[key]
    if (isClaimsObject(base) && isClaimsObject(value)) {
      merged[key] = mergeClaims(base, value)
    }
  }
  return merged
}

/** The `claims` parameter of a token request; CAE adds the `cp1` client capability. */
export function tokenRequestClaims(
  claims: string | Claims | undefined,
  capabilities: string[] | undefined,
): string | undefined {
  if (capabilities === undefined || capabilities.length === 0) {
    return typeof claims === 'object' ? JSON.stringify(claims) : claims
  }

  const challenge = typeof claims === 'string' ? parseClaims(claims) : claims
  const accessToken = challenge?.['access_token']
  return JSON.stringify({
    ...challenge,
    access_token: {
      ...(isClaimsObject(accessToken) ? accessToken : {}),
      xms_cc: { values: capabilities },
    },
  })
}
