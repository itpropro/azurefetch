import { mergeClaims, parseClaims, tokenRequestClaims } from './internal/claims'
import {
  jwtBearerAssertionType,
  normalizeToken,
  postTokenForm,
  tokenEndpoint,
} from './internal/oauth'
import { resolveRequiredScopes } from './internal/request-core'
import { getCachedToken } from './internal/token'
import type { TokenCache } from './internal/token'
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

export class ConfidentialClientApplication implements IConfidentialClientApplication {
  readonly #auth: Configuration['auth']
  readonly #authority: URL
  readonly #tokens: TokenCache = new Map()
  readonly #disableRetries: boolean

  public constructor({ auth, system }: Configuration) {
    const { clientId, clientSecret, clientAssertion, clientCertificate } = auth
    if (
      clientId.trim() === '' ||
      clientSecret === '' ||
      clientAssertion === '' ||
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
    this.#auth = { ...auth }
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
    const baseKey = JSON.stringify([tenantId, scopes])
    const fmiPath = request.fmiPath === '' ? undefined : request.fmiPath
    const clientKey = clientClaims === undefined ? undefined : request.claimsFromClient
    const key =
      clientKey === undefined && fmiPath === undefined
        ? baseKey
        : JSON.stringify([baseKey, clientKey, fmiPath])
    // A one-off assertion must not populate or reuse the configured credential's cache.
    const cache: TokenCache = request.clientAssertion === undefined ? this.#tokens : new Map()
    const { token, fromCache } = await getCachedToken(
      cache,
      key,
      { skipCache: request.skipCache === true || challenge !== undefined },
      async (signal) => {
        const url = tokenEndpoint(tenantId, authority.origin)
        const form: Record<string, string> = {
          client_id: clientId,
          grant_type: 'client_credentials',
        }
        if (fmiPath !== undefined) {
          form['fmi_path'] = fmiPath
        }
        if (request.clientAssertion === undefined && this.#auth.clientSecret !== undefined) {
          form['client_secret'] = this.#auth.clientSecret
        } else {
          form['client_assertion_type'] = jwtBearerAssertionType
          form['client_assertion'] = await this.#assertion(url, request)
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
        // MSAL removes the plain token for this scope on a successful scoped acquisition.
        // Leave an in-flight request attached to its own callers.
        if (key !== baseKey && cache.get(baseKey)?.callers === 0) {
          cache.delete(baseKey)
        }
        return result
      },
    )

    return {
      authority: `${authority.origin}/${tenantId}/`,
      // MSAL derives these fields from ID token claims. App-only tokens have none.
      uniqueId: '',
      tenantId: '',
      scopes,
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

  async #assertion(endpoint: string, request: ClientCredentialRequest): Promise<string> {
    const { clientId, clientCertificate } = this.#auth
    const assertion = request.clientAssertion ?? this.#auth.clientAssertion
    if (assertion !== undefined) {
      const value =
        typeof assertion === 'string'
          ? assertion
          : await assertion({ clientId, tokenEndpoint: endpoint, fmiPath: request.fmiPath })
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
      sendCertificateChain: x5c !== undefined,
    })
  }
}
