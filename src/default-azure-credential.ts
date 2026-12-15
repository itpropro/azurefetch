import { acquireDefaultAzureCredentialToken } from './default-credential'
import type { DefaultAzureCredentialOptions } from './default-credential'
import { credentialSource } from './internal/credential-source'
import {
  formatAuthorizationHeader,
  resolveRequiredScopes,
  storageOAuthScope,
} from './internal/request-core'
import { getCachedToken } from './internal/token'
import type { TokenCache } from './internal/token'
import { requireTenantId, selectTenant, tokenCacheKey } from './internal/token-options'
import { requireHttpsUrl } from './internal/url'
import type { AccessToken, GetTokenOptions } from './types'

export type { DefaultAzureCredentialOptions } from './default-credential'

export class DefaultAzureCredential {
  private readonly options: DefaultAzureCredentialOptions
  readonly #tokens: TokenCache = new Map()

  public constructor(options: DefaultAzureCredentialOptions = {}) {
    if (options.authorityHost !== undefined) {
      requireHttpsUrl(options.authorityHost, 'authorityHost')
    }
    this.options = options
  }

  public async getToken(
    scopes: string | string[],
    options: GetTokenOptions = {},
  ): Promise<AccessToken> {
    const scope = resolveRequiredScopes(scopes)
    const tenantId = options.tenantId === undefined ? undefined : requireTenantId(options.tenantId)
    const { enableCae } = options
    const source = credentialSource(this.options)
    const key = tokenCacheKey(scope, selectTenant(source.tenantId, tenantId), enableCae)
    const { token } = await getCachedToken(
      this.#tokens,
      key,
      options,
      async (signal, claims) =>
        await acquireDefaultAzureCredentialToken(
          { ...this.options, scope },
          { tenantId, claims, enableCae, signal },
          source,
        ),
    )
    return token
  }

  public async getAuthorizationHeader(
    scopes: string | string[] = storageOAuthScope,
    options?: GetTokenOptions,
  ): Promise<string> {
    return formatAuthorizationHeader(await this.getToken(scopes, options))
  }
}
