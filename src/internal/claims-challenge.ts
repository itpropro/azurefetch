import type { TokenCredential } from '../types'
import { jsonProperty } from './json'
import { resolveRequiredScopes, tokenHeader } from './request-core'
import type { RetrySettings } from './request-core'
import { decodeBase64ToBytes } from './storage-encoding'

// A comma can separate schemes or parameters, or occur inside a quoted value.
// Sticky matching prevents a malformed field from joining two unrelated challenges.
const parameter =
  /(?:^|,)\s*(?:([\w.-]+)\s+)?([\w.-]+)\s*=\s*(?:"((?:[^"\\]|\\.)*)"|([^",\s]+))\s*(?=,|$)/guy

export function challengeHandler(
  credential: TokenCredential,
  scope: string | string[],
  request: Request,
): NonNullable<RetrySettings['onChallenge']> {
  return (response: Response) => {
    const claims = readClaimsChallenge(response)
    return claims === undefined
      ? undefined
      : async () => {
          const authorization = await tokenHeader(credential, resolveRequiredScopes(scope), {
            claims,
            abortSignal: request.signal,
          })
          request.headers.set('Authorization', authorization)
        }
  }
}

/** Accept only an Entra Bearer challenge from the original resource. Ignore any authority hints. */
function readClaimsChallenge(response: Response): string | undefined {
  const header = response.headers.get('WWW-Authenticate')
  if (response.redirected || header === null) {
    return undefined
  }

  let fields: Map<string, string> | undefined
  let offset = 0
  for (const [part, scheme, name = '', quoted, token] of header.matchAll(parameter)) {
    if (scheme !== undefined) {
      if (fields?.get('error') === 'insufficient_claims') {
        return decodeClaims(fields.get('claims'))
      }
      fields = scheme.toLowerCase() === 'bearer' ? new Map() : undefined
    }
    offset += part.length
    const key = name.toLowerCase()
    if (fields?.has(key) === true) {
      return undefined
    }
    fields?.set(key, quoted ?? token ?? '')
  }
  return offset === header.length && fields?.get('error') === 'insufficient_claims'
    ? decodeClaims(fields.get('claims'))
    : undefined
}

function decodeClaims(encoded: string | undefined): string | undefined {
  if (encoded === undefined) {
    return undefined
  }

  try {
    const bytes = decodeBase64ToBytes(encoded.replaceAll('-', '+').replaceAll('_', '/'))
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    const claims = jsonProperty(JSON.parse(text), 'access_token')
    return typeof claims === 'object' && claims !== null && !Array.isArray(claims)
      ? text
      : undefined
  } catch {
    // An unusable challenge leaves the original 401 and its body available to the caller.
    return undefined
  }
}
