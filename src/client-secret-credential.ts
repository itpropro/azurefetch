import { resolveRequiredScopes } from './internal/request-core'
import type { RetryOptions } from './internal/request-core'
import { getCachedToken } from './internal/token'
import type { TokenCache } from './internal/token'
import { resolveTenant, tokenCacheKey } from './internal/token-options'
import { getServicePrincipalToken } from './service-principal'
import type { ServicePrincipalOptions } from './service-principal'
import type { AccessToken, GetTokenOptions } from './types'

export interface ClientSecretCredentialOptions {
  authorityHost?: string
  /** Tenants besides `tenantId` that `getToken` may request; `*` allows any tenant. */
  additionallyAllowedTenants?: string[]
  retryOptions?: RetryOptions
  fetch?: typeof globalThis.fetch
}

/** Class form of `getServicePrincipalToken` with per-scope token caching. */
export class ClientSecretCredential {
  // ES private, so the secret stays out of logs and serialization.
  readonly #options: Omit<ServicePrincipalOptions, 'scope'>
  readonly #additionallyAllowedTenants: string[]
  readonly #tokens: TokenCache = new Map()

  public constructor(
    tenantId: string,
    clientId: string,
    clientSecret: string,
    { additionallyAllowedTenants = [], ...options }: ClientSecretCredentialOptions = {},
  ) {
    this.#options = { ...options, tenantId, clientId, clientSecret }
    this.#additionallyAllowedTenants = additionallyAllowedTenants
  }

  public async getToken(
    scopes: string | string[],
    options: GetTokenOptions = {},
  ): Promise<AccessToken> {
    const scope = resolveRequiredScopes(scopes)
    const tenantId =
      resolveTenant(this.#options.tenantId, options.tenantId, this.#additionallyAllowedTenants) ??
      this.#options.tenantId
    const { enableCae } = options
    const key = tokenCacheKey(scope, tenantId, enableCae)
    const { token } = await getCachedToken(
      this.#tokens,
      key,
      options,
      async (abortSignal, claims) =>
        await getServicePrincipalToken({
          ...this.#options,
          tenantId,
          scope,
          abortSignal,
          claims,
          enableCae,
        }),
    )
    return token
  }
}
