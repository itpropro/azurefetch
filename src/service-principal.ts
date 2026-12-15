import { tokenRequestClaims } from './internal/claims'
import { normalizeToken, postTokenForm, tokenEndpoint } from './internal/oauth'
import { resolveRequiredScopes } from './internal/request-core'
import type { RetryOptions } from './internal/request-core'
import { requireTenantId } from './internal/token-options'
import { TokenRequestError } from './token-request-error'
import type { AccessToken } from './types'

export interface ServicePrincipalOptions {
  tenantId: string
  clientId: string
  clientSecret: string
  scope: string | string[]
  authorityHost?: string
  abortSignal?: AbortSignal
  /** JSON claims challenge to send with the request. */
  claims?: string
  /** Requests a token for continuous access evaluation. */
  enableCae?: boolean
  retryOptions?: RetryOptions
  fetch?: typeof globalThis.fetch
}

export async function getServicePrincipalToken(
  options: ServicePrincipalOptions,
): Promise<AccessToken> {
  const { tenantId, clientId, clientSecret, abortSignal } = options
  for (const [name, value] of Object.entries({ tenantId, clientId, clientSecret })) {
    if (value.length === 0) {
      throw new TypeError(`${name} is required`)
    }
  }

  const validatedTenant = requireTenantId(tenantId)
  const scopes = resolveRequiredScopes(options.scope)
  const claims = tokenRequestClaims(
    options.claims,
    options.enableCae === true ? ['cp1'] : undefined,
  )
  const url = tokenEndpoint(validatedTenant, options.authorityHost)
  abortSignal?.throwIfAborted()

  let payload: unknown
  try {
    payload = await postTokenForm(
      url,
      { client_id: clientId, client_secret: clientSecret, grant_type: 'client_credentials' },
      scopes,
      options,
      abortSignal,
      claims,
    )
  } catch (error) {
    abortSignal?.throwIfAborted()
    if (error instanceof TokenRequestError) {
      throw error
    }

    throw new TokenRequestError(
      'Failed to request service principal token',
      undefined,
      undefined,
      error,
    )
  }

  return normalizeToken(payload)
}
