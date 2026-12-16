import { mergeClaims, parseClaims, tokenRequestClaims } from './internal/claims'
import {
  jwtBearerAssertionType,
  normalizeToken,
  postTokenForm,
  tokenEndpoint,
} from './internal/oauth'
import { resolveRequiredScopes } from './internal/request-core'
import { getCachedToken, readCachedToken } from './internal/token'
import type { TokenCache, TokenResult } from './internal/token'
import { requireTenantId } from './internal/token-options'
import { sanitizeAuthorityHost } from './internal/url'

type ClientAssertion =
  | string
  | ((config: { clientId: string; tokenEndpoint?: string; fmiPath?: string }) => Promise<string>)

/** The MSAL Node configuration used for application tokens. */
export interface Configuration {
  auth: {
    clientId: string
    authority?: string
    clientSecret?: string
    clientAssertion?: ClientAssertion
    clientCertificate?: { thumbprintSha256?: string; privateKey: string; x5c?: string }
    clientCapabilities?: string[]
  }
  system?: { disableInternalRetries?: boolean }
}

export interface ClientCredentialRequest {
  scopes?: string[]
  authority?: string
  correlationId?: string
  skipCache?: boolean
  claims?: string
  claimsFromClient?: string
  clientAssertion?: ClientAssertion
  fmiPath?: string
  authenticationScheme?: 'Bearer' | 'pop' | 'DPoP' | 'ssh-cert'
}

/** Client credentials produce an application token without a signed-in account. */
export interface AuthenticationResult {
  authority: string
  uniqueId: string
  tenantId: string
  scopes: string[]
  account: null
  idToken: string
  idTokenClaims: Record<string, never>
  accessToken: string
  fromCache: boolean
  expiresOn: Date
  refreshOn?: Date
  tokenType: string
  correlationId: string
}

/** The client-credentials method shared by Azurefetch and MSAL Node. */
export interface IConfidentialClientApplication {
  acquireTokenByClientCredential: (
    request: ClientCredentialRequest,
  ) => Promise<AuthenticationResult | null>
}

const genericTenant = /^(?:common|organizations|consumers)$/u
const oidcScopes = new Set(['openid', 'profile', 'offline_access'])

function nonEmpty<T extends ClientAssertion>(value: T | undefined): T | undefined {
  return value === '' ? undefined : value
}

export class ConfidentialClientApplication implements IConfidentialClientApplication {
  readonly #auth: Configuration['auth']
  readonly #authority: URL
  readonly #tokens: TokenCache = new Map()
  readonly #disableRetries: boolean
  #hasMultiScopeTokens = false

  public constructor({ auth, system }: Configuration) {
    const { clientId, clientCertificate } = auth
    const clientSecret = nonEmpty(auth.clientSecret)
    const clientAssertion = nonEmpty(auth.clientAssertion)
    if (
      clientId.trim() === '' ||
      [clientSecret, clientAssertion, clientCertificate].filter((value) => value !== undefined)
        .length !== 1
    ) {
      throw new TypeError('Configure a client ID and exactly one secret, assertion or certificate')
    }
    if (
      clientCertificate !== undefined &&
      (clientCertificate.thumbprintSha256 === undefined ||
        clientCertificate.thumbprintSha256 === '')
    ) {
      throw new TypeError('A client certificate requires thumbprintSha256')
    }
    this.#auth = { ...auth, clientSecret, clientAssertion }
    this.#authority = new URL(
      sanitizeAuthorityHost(auth.authority ?? 'https://login.microsoftonline.com/common'),
    )
    this.#disableRetries = system?.disableInternalRetries === true
  }

  public async acquireTokenByClientCredential(
    request: ClientCredentialRequest,
  ): Promise<AuthenticationResult> {
    const authority =
      request.authority === undefined
        ? this.#authority
        : new URL(sanitizeAuthorityHost(request.authority))
    if (
      authority.origin !== this.#authority.origin ||
      authority.username !== '' ||
      authority.password !== ''
    ) {
      throw new TypeError('A tenant override must use the configured authority origin')
    }
    const tenant = authority.pathname.slice(1).toLowerCase()
    if (tenant === '' || tenant.includes('/') || genericTenant.test(tenant)) {
      throw new TypeError(
        'Client credentials require an authority ending in a single tenant ID or domain',
      )
    }
    const tenantId = requireTenantId(tenant)
    if (request.authenticationScheme !== undefined && request.authenticationScheme !== 'Bearer') {
      throw new TypeError('Client credentials support Bearer tokens only')
    }
    const challenge = parseClaims(request.claims)
    const clientClaims = parseClaims(request.claimsFromClient)
    const scopes = resolveRequiredScopes(
      (request.scopes ?? []).filter((scope) => !oidcScopes.has(scope)),
    )
    const correlationId = request.correlationId ?? crypto.randomUUID()
    const { clientId, clientCapabilities } = this.#auth
    // MSAL compares scope sets case-insensitively. Keep the requested spelling on the wire.
    const cacheScopes = [...new Set(scopes.map((scope) => scope.toLowerCase()))]
    cacheScopes.sort()
    const fmiPath = nonEmpty(request.fmiPath)
    const clientKey = clientClaims === undefined ? undefined : request.claimsFromClient
    const prefix =
      clientKey === undefined && fmiPath === undefined
        ? `${tenantId} `
        : `${JSON.stringify([tenantId, clientKey, fmiPath])} `
    const key = prefix + cacheScopes.join(' ')
    // A one-off assertion must not populate or reuse the configured credential's cache.
    const override = nonEmpty(request.clientAssertion)
    const cache: TokenCache = override === undefined ? this.#tokens : new Map()
    const skipCache = request.skipCache === true || challenge !== undefined
    const wider =
      !skipCache && override === undefined && this.#hasMultiScopeTokens && !cache.has(key)
        ? this.#findWiderToken(prefix, cacheScopes)
        : undefined
    const { token, fromCache } =
      wider ??
      (await getCachedToken(cache, key, { skipCache }, async (signal) => {
        const url = tokenEndpoint(tenantId, authority.origin)
        const form: Record<string, string> = {
          client_id: clientId,
          grant_type: 'client_credentials',
        }
        if (fmiPath !== undefined) {
          form['fmi_path'] = fmiPath
        }
        if (override === undefined && this.#auth.clientSecret !== undefined) {
          form['client_secret'] = this.#auth.clientSecret
        } else {
          form['client_assertion_type'] = jwtBearerAssertionType
          form['client_assertion'] = await this.#assertion(
            url,
            override ?? this.#auth.clientAssertion,
            request.fmiPath,
          )
        }
        const claims =
          challenge !== undefined && clientClaims !== undefined
            ? mergeClaims(challenge, clientClaims)
            : (challenge ?? clientClaims)
        const payload = await postTokenForm(
          url,
          form,
          scopes,
          { retryOptions: this.#disableRetries ? { maxRetries: 0 } : undefined },
          signal,
          tokenRequestClaims(claims, clientCapabilities),
          correlationId,
        )
        const result = normalizeToken(payload)
        if (override === undefined) {
          signal.throwIfAborted()
          this.#evictPlainTokens(tenantId, cacheScopes)
        }
        return { ...result, scopes }
      }))

    return {
      authority: `${authority.origin}/${tenantId}/`,
      // MSAL derives these fields from ID token claims. App-only tokens have none.
      uniqueId: '',
      tenantId: '',
      scopes: [...(token.scopes ?? scopes)],
      account: null,
      idToken: '',
      idTokenClaims: {},
      accessToken: token.token,
      fromCache,
      expiresOn: new Date(token.expiresOnTimestamp),
      refreshOn:
        token.refreshAfterTimestamp === undefined
          ? undefined
          : new Date(token.refreshAfterTimestamp),
      tokenType: token.tokenType ?? 'Bearer',
      correlationId,
    }
  }

  // Read only a fresh match. Refreshes always use the requested scopes and their own key.
  #findWiderToken(prefix: string, scopes: string[]): TokenResult | undefined {
    for (const [key, entry] of this.#tokens) {
      if (!key.startsWith(prefix)) {
        continue
      }
      const cachedScopes = key.slice(prefix.length).split(' ')
      if (scopes.every((scope) => cachedScopes.includes(scope))) {
        const match = readCachedToken(entry)
        if (match !== undefined) {
          return match
        }
      }
    }
    return undefined
  }

  // MSAL replaces idle plain tokens with overlapping scopes. Claims and FMI entries stay isolated.
  #evictPlainTokens(tenantId: string, scopes: string[]): void {
    // The usual single-resource grant needs only a direct lookup.
    if (!this.#hasMultiScopeTokens && scopes.length === 1) {
      const baseKey = `${tenantId} ${scopes[0]}`
      if (this.#tokens.get(baseKey)?.callers === 0) {
        this.#tokens.delete(baseKey)
      }
      return
    }
    this.#hasMultiScopeTokens = true
    const prefix = `${tenantId} `
    for (const [key, entry] of this.#tokens) {
      if (entry.callers !== 0 || !key.startsWith(prefix)) {
        continue
      }
      const cachedScopes = key.slice(prefix.length).split(' ')
      if (cachedScopes.some((scope) => scopes.includes(scope))) {
        this.#tokens.delete(key)
      }
    }
  }

  async #assertion(
    endpoint: string,
    assertion: ClientAssertion | undefined,
    fmiPath?: string,
  ): Promise<string> {
    const { clientId, clientCertificate } = this.#auth
    if (assertion !== undefined) {
      const value =
        typeof assertion === 'string'
          ? assertion
          : await assertion({ clientId, tokenEndpoint: endpoint, fmiPath })
      if (value.trim() === '') {
        throw new TypeError('Client assertion must be non-empty')
      }
      return value
    }
    if (clientCertificate === undefined) {
      throw new TypeError('Missing client certificate')
    }
    const { loadClientCertificate, createClientAssertion } =
      await import('./internal/client-certificate')
    const { privateKey, x5c, thumbprintSha256 } = clientCertificate
    const certificate = await loadClientCertificate(
      `${privateKey}\n${x5c ?? ''}`,
      undefined,
      thumbprintSha256,
    )
    return await createClientAssertion(certificate, {
      clientId,
      audience: endpoint,
      sendCertificateChain: x5c !== undefined && x5c.trim() !== '',
    })
  }
}
