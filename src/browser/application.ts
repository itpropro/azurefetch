import { parseClaims, tokenRequestClaims } from '../internal/claims'
import { readString } from '../internal/json'
import { normalizeToken, postTokenForm } from '../internal/oauth'
import { defaultRetryableStatuses, resolveRequiredScopes } from '../internal/request-core'
import { isDueForRefresh } from '../internal/token'
import { abortReason, waitForToken } from '../internal/token-wait'
import { TokenRequestError } from '../token-request-error'
import type { AccessToken, GetTokenOptions, TokenCredential } from '../types'
import { InteractionRequiredAuthError } from './errors'
import { localRedirect, normalizeAuthority, readIdentity } from './identity'
import type { AccountInfo, Identity, IdTokenClaims } from './identity'
import {
  clearInteraction,
  handleRedirect,
  isSignInCallback,
  startPopup,
  startRedirect,
  oidc,
  interactiveErrors,
} from './interaction'
import type { AuthorizationCode, AuthorizationOptions, BrowserEndpoint } from './interaction'
import { accountBinding, BrowserCacheLocation, readSession } from './session'
import type { SavedSession } from './session'

export interface Configuration {
  auth: {
    clientId: string
    authority?: string
    redirectUri?: string
    postLogoutRedirectUri?: string | null
    clientCapabilities?: string[]
  }
  cache?: { cacheLocation?: string }
}

type AccountSelector = Pick<
  AccountInfo,
  'homeAccountId' | 'tenantId' | 'localAccountId' | 'username'
>

export interface SilentRequest {
  scopes: string[]
  authority?: string
  account?: AccountSelector
  claims?: string
  correlationId?: string
  forceRefresh?: boolean
}

export interface RedirectRequest extends Omit<SilentRequest, 'forceRefresh'> {
  redirectUri?: string
  prompt?: string
  loginHint?: string
  domainHint?: string
  state?: string
}

export type PopupRequest = RedirectRequest

export interface EndSessionRequest {
  account?: AccountSelector | null
  postLogoutRedirectUri?: string | null
  logoutHint?: string
  state?: string
}

export interface AuthenticationResult {
  authority: string
  uniqueId: string
  tenantId: string
  scopes: string[]
  account: AccountInfo
  idToken: string
  idTokenClaims: IdTokenClaims
  accessToken: string
  fromCache: boolean
  expiresOn: Date
  tokenType: string
  correlationId: string
  state?: string
}

interface BrowserToken extends AccessToken {
  scopes: string[]
}

function transientFailure(error: unknown): boolean {
  return (
    error instanceof TypeError ||
    (error instanceof TokenRequestError && defaultRetryableStatuses.includes(error.status ?? 0))
  )
}

function browserToken(payload: unknown, requested: string[]): BrowserToken {
  const granted = readString(payload, 'scope')
  return {
    ...normalizeToken(payload),
    scopes: granted === undefined ? requested : resourceScopes(granted.split(' ')),
  }
}

interface Session extends Identity {
  nonce: string
  refreshToken?: string
  tokens: Map<string, BrowserToken>
  pending?: Promise<AuthenticationResult>
}

function resourceScopes(scopes: string[]): string[] {
  return [
    ...new Set(
      scopes.map((value) => value.trim()).filter((value) => value !== '' && !oidc.includes(value)),
    ),
  ]
}

function cacheKey(scopes: string[], cae: boolean): string {
  return JSON.stringify([scopes, cae])
}

function tokenResult(
  identity: Identity,
  token: BrowserToken,
  options: Pick<AuthorizationOptions, 'authority' | 'correlationId' | 'state'>,
  fromCache: boolean,
): AuthenticationResult {
  const { account, idToken, idTokenClaims } = identity
  return {
    authority: `${options.authority}/`,
    uniqueId: account.localAccountId,
    tenantId: account.tenantId,
    scopes: [...token.scopes],
    account,
    idToken,
    idTokenClaims,
    accessToken: token.token,
    expiresOn: new Date(token.expiresOnTimestamp),
    tokenType: 'Bearer',
    fromCache,
    correlationId: options.correlationId,
    state: options.state,
  }
}

/** MSAL Browser methods implemented by the single-account SPA client. */
export type IPublicClientApplication = Omit<
  PublicClientApplication,
  'getToken' | 'signIn' | 'signOut'
>

/** Interactive Entra sign-in for one browser account. Silent calls never open UI. */
export class PublicClientApplication implements TokenCredential {
  readonly #auth: Configuration['auth'] & { authority: string }
  readonly #storageKey?: string
  #resolved?: BrowserEndpoint
  #initialization?: Promise<void>
  #restoreError?: Error
  readonly #capabilities: string[]
  #session?: Session
  #active = false
  #generation = 0
  #redirect?: Promise<AuthenticationResult>

  public constructor({ auth, cache }: Configuration) {
    if (!auth.clientId.trim()) {
      throw new TypeError('A client ID is required')
    }
    const authority = normalizeAuthority(auth.authority)
    this.#auth = { ...auth, authority }
    this.#capabilities = [...(auth.clientCapabilities ?? [])]
    const location = cache?.cacheLocation ?? BrowserCacheLocation.MemoryStorage
    if (location === BrowserCacheLocation.SessionStorage) {
      this.#storageKey = `azurefetch.session.${JSON.stringify([auth.clientId, authority])}`
    } else if (location !== BrowserCacheLocation.MemoryStorage) {
      throw new TypeError('Use memoryStorage or sessionStorage for browser tokens')
    }
  }

  get #endpoint(): BrowserEndpoint {
    const { clientId, authority, redirectUri } = this.#auth
    this.#resolved ??= { clientId, authority, redirectUri: localRedirect(redirectUri) }
    return this.#resolved
  }

  public static async createPublicClientApplication(
    config: Configuration,
  ): Promise<PublicClientApplication> {
    const application = new PublicClientApplication(config)
    await application.initialize()
    return application
  }

  public async initialize(): Promise<void> {
    if (!globalThis.isSecureContext || !('subtle' in globalThis.crypto)) {
      throw new Error('Sign-in requires Web Crypto in a secure browser context')
    }
    await this.#resume()
  }

  async #resume(): Promise<void> {
    if (this.#storageKey !== undefined && this.#session === undefined && !isSignInCallback()) {
      this.#initialization ??= this.#restore(this.#storageKey, this.#generation)
      try {
        await this.#initialization
      } finally {
        this.#initialization = undefined
      }
    }
  }

  public getAllAccounts(filter: Partial<AccountSelector> = {}): AccountInfo[] {
    const account = this.#session?.account
    if (
      account === undefined ||
      (filter.homeAccountId !== undefined && filter.homeAccountId !== account.homeAccountId) ||
      (filter.tenantId !== undefined && filter.tenantId !== account.tenantId) ||
      (filter.localAccountId !== undefined && filter.localAccountId !== account.localAccountId) ||
      (filter.username !== undefined &&
        filter.username.toLowerCase() !== account.username.toLowerCase())
    ) {
      return []
    }
    return [account]
  }

  public getAccount(filter: Partial<AccountSelector>): AccountInfo | null {
    return this.getAllAccounts(filter)[0] ?? null
  }

  public getActiveAccount(): AccountInfo | null {
    return this.#active ? (this.#session?.account ?? null) : null
  }

  public setActiveAccount(account: AccountSelector | null): void {
    if (account !== null && this.getAccount(account) === null) {
      throw new InteractionRequiredAuthError('no_account_error')
    }
    this.#active = account !== null
  }

  public async loginRedirect(request?: RedirectRequest): Promise<void> {
    await startRedirect(this.#options(request))
  }

  public async acquireTokenRedirect(request: RedirectRequest): Promise<void> {
    await this.loginRedirect(request)
  }

  public async handleRedirectPromise(
    options?: { hash?: string; navigateToLoginRequestUrl?: boolean } | string,
  ): Promise<AuthenticationResult | null> {
    if (this.#redirect !== undefined) {
      return await this.#redirect
    }
    try {
      const response = handleRedirect(
        this.#endpoint,
        typeof options === 'string' ? options : options?.hash,
      )
      if (response === null) {
        return null
      }
      this.#redirect = this.#redeem(response, this.#generation)
      const result = await this.#redirect
      if (
        (typeof options !== 'object' || options.navigateToLoginRequestUrl !== false) &&
        response.startPage !== undefined
      ) {
        const page = new URL(response.startPage)
        if (page.origin === globalThis.location.origin) {
          globalThis.history.replaceState(globalThis.history.state, '', page.href)
        }
      }
      return result
    } catch (error) {
      // The callback took priority over a saved session. Recover it if sign-in failed.
      await this.#resume()
      throw error
    } finally {
      this.#redirect = undefined
    }
  }

  public async loginPopup(request?: PopupRequest): Promise<AuthenticationResult> {
    const generation = this.#generation
    return await this.#redeem(await startPopup(this.#options(request)), generation)
  }

  public async acquireTokenPopup(request: PopupRequest): Promise<AuthenticationResult> {
    return await this.loginPopup(request)
  }

  public async signIn(request?: PopupRequest): Promise<AuthenticationResult> {
    return await this.loginPopup(request)
  }

  /** Ends the local session. Use logoutRedirect to end the Entra session as well. */
  public async signOut(): Promise<void> {
    this.#generation += 1
    this.#session = undefined
    this.#restoreError = undefined
    this.#active = false
    if (this.#storageKey !== undefined) {
      globalThis.sessionStorage.removeItem(this.#storageKey)
    }
    clearInteraction(this.#endpoint)
  }

  public async logoutRedirect(request: EndSessionRequest = {}): Promise<void> {
    if (
      request.account !== undefined &&
      request.account !== null &&
      this.getAccount(request.account) === null
    ) {
      throw new InteractionRequiredAuthError('no_account_error')
    }
    const redirect =
      request.postLogoutRedirectUri === undefined
        ? this.#auth.postLogoutRedirectUri
        : request.postLogoutRedirectUri
    const url = new URL(`${this.#endpoint.authority}/oauth2/v2.0/logout`)
    if (redirect !== null) {
      url.searchParams.set(
        'post_logout_redirect_uri',
        localRedirect(redirect ?? this.#endpoint.redirectUri),
      )
    }
    const logoutHint =
      request.logoutHint ?? (request.account ? this.#session?.account.loginHint : undefined)
    if (logoutHint !== undefined) {
      url.searchParams.set('logout_hint', logoutHint)
    }
    if (request.state !== undefined) {
      url.searchParams.set('state', request.state)
    }
    await this.signOut()
    globalThis.location.assign(url)
  }

  public async acquireTokenSilent(request: SilentRequest): Promise<AuthenticationResult> {
    return await this.#silent(request)
  }

  public async getToken(
    scopes: string | string[],
    options: GetTokenOptions = {},
  ): Promise<AccessToken> {
    const { abortSignal, claims, tenantId, enableCae } = options
    if (abortSignal?.aborted === true) {
      throw abortReason(abortSignal)
    }
    const result = await waitForToken(
      this.#silent({ scopes: resolveRequiredScopes(scopes), claims }, enableCae, tenantId),
      abortSignal,
    )
    return {
      token: result.accessToken,
      expiresOnTimestamp: result.expiresOn.getTime(),
      tokenType: 'Bearer',
    }
  }

  #options(request?: RedirectRequest): AuthorizationOptions {
    const { authority, redirectUri } = this.#endpoint
    if (
      (request?.authority !== undefined && normalizeAuthority(request.authority) !== authority) ||
      (request?.redirectUri !== undefined && localRedirect(request.redirectUri) !== redirectUri)
    ) {
      throw new TypeError('Use the configured authority and redirect URI')
    }
    return {
      ...this.#endpoint,
      scopes: resourceScopes(request?.scopes ?? []),
      claims: tokenRequestClaims(parseClaims(request?.claims), this.#capabilities),
      correlationId: request?.correlationId ?? crypto.randomUUID(),
      state: request?.state,
      prompt: request?.prompt,
      loginHint: request?.loginHint ?? request?.account?.username,
      domainHint: request?.domainHint,
    }
  }

  async #post(form: Record<string, string>, request: AuthorizationOptions): Promise<unknown> {
    try {
      // A custom header would force a CORS preflight on every browser token exchange.
      const url = new URL(`${this.#endpoint.authority}/oauth2/v2.0/token`)
      url.searchParams.set('client-request-id', request.correlationId)
      return await postTokenForm(
        url.href,
        { client_id: this.#endpoint.clientId, client_info: '1', ...form },
        [...request.scopes, ...oidc],
        { retryOptions: { maxRetries: 0 } },
        undefined,
        request.claims,
      )
    } catch (error) {
      if (
        error instanceof TokenRequestError &&
        error.errorCode !== undefined &&
        interactiveErrors.has(error.errorCode)
      ) {
        throw new InteractionRequiredAuthError(error.errorCode, error.claims ?? request.claims)
      }
      throw error
    }
  }

  async #redeem(request: AuthorizationCode, generation: number): Promise<AuthenticationResult> {
    const payload = await this.#post(
      {
        grant_type: 'authorization_code',
        code: request.code,
        code_verifier: request.verifier,
        redirect_uri: request.redirectUri,
      },
      request,
    )
    return this.#startSession(payload, request, request.nonce, generation)
  }

  async #restore(key: string, generation: number): Promise<void> {
    const saved = readSession(key)
    if (saved === undefined) {
      return
    }
    const request = this.#options({ scopes: saved.scopes })
    let received = false
    try {
      const payload = await this.#post(
        { grant_type: 'refresh_token', refresh_token: saved.refreshToken },
        request,
      )
      received = true
      this.#startSession(payload, request, saved.nonce, generation, saved)
    } catch (error) {
      if (generation !== this.#generation) {
        return
      }
      // Only a transport failure can be retried. Never reuse a grant after a bad token response.
      if (received || !transientFailure(error)) {
        globalThis.sessionStorage.removeItem(key)
      }
      this.#restoreError = error instanceof Error ? error : new InteractionRequiredAuthError()
    }
  }

  #save(session: Session, scopes: string[]): void {
    if (this.#storageKey === undefined) {
      return
    }
    const { refreshToken, nonce } = session
    if (refreshToken === undefined || refreshToken === '') {
      globalThis.sessionStorage.removeItem(this.#storageKey)
      return
    }
    const saved: SavedSession = { ...accountBinding(session), refreshToken, nonce, scopes }
    globalThis.sessionStorage.setItem(this.#storageKey, JSON.stringify(saved))
  }

  #startSession(
    payload: unknown,
    request: AuthorizationOptions,
    nonce: string,
    generation: number,
    saved?: SavedSession,
  ): AuthenticationResult {
    const token = browserToken(payload, request.scopes)
    const identity = readIdentity(payload, request.authority, request.clientId, nonce, saved)
    if (generation !== this.#generation) {
      throw new InteractionRequiredAuthError()
    }
    this.#generation += 1
    this.#session = {
      ...identity,
      nonce,
      refreshToken: readString(payload, 'refresh_token') ?? saved?.refreshToken,
      tokens: new Map([[cacheKey(request.scopes, false), token]]),
    }
    this.#active = true
    this.#restoreError = undefined
    this.#save(this.#session, request.scopes)
    return tokenResult(identity, token, request, false)
  }

  async #silent(
    request: SilentRequest,
    enableCae = false,
    tenantId?: string,
  ): Promise<AuthenticationResult> {
    if (this.#session === undefined && this.#storageKey !== undefined) {
      await (this.#redirect ?? this.#resume())
      if (this.#restoreError !== undefined) {
        throw this.#restoreError
      }
    }
    const session = this.#session
    if (
      session === undefined ||
      (tenantId !== undefined && session.account.tenantId !== tenantId) ||
      (request.account === undefined ? !this.#active : this.getAccount(request.account) === null)
    ) {
      throw new InteractionRequiredAuthError('no_account_error', request.claims)
    }
    const options = this.#options(request)
    if (enableCae && !this.#capabilities.includes('CP1')) {
      options.claims = tokenRequestClaims(options.claims, [...this.#capabilities, 'CP1'])
    }
    // Serialize across scopes because every refresh may rotate the one refresh token.
    const pending = this.#refresh(
      session,
      options,
      enableCae,
      request.forceRefresh === true || parseClaims(request.claims) !== undefined,
    )
    session.pending = pending
    try {
      return await pending
    } finally {
      if (pending === session.pending) {
        session.pending = undefined
      }
    }
  }

  async #refresh(
    session: Session,
    options: AuthorizationOptions,
    cae: boolean,
    force: boolean,
  ): Promise<AuthenticationResult> {
    await session.pending?.catch(() => null)
    if (this.#session !== session) {
      throw new InteractionRequiredAuthError()
    }
    const key = cacheKey(options.scopes, cae)
    const cached = session.tokens.get(key)
    const usable = !force && cached !== undefined && Date.now() < cached.expiresOnTimestamp
    const refreshToken = session.refreshToken ?? ''
    if (usable && (!refreshToken || !isDueForRefresh(cached, Date.now()))) {
      return tokenResult(session, cached, options, true)
    }
    if (force) {
      session.tokens.delete(key)
    }
    if (!refreshToken) {
      throw new InteractionRequiredAuthError('interaction_required', options.claims)
    }
    let payload: unknown
    try {
      payload = await this.#post(
        { grant_type: 'refresh_token', refresh_token: refreshToken },
        options,
      )
    } catch (error) {
      if (
        transientFailure(error) &&
        usable &&
        this.#session === session &&
        Date.now() < cached.expiresOnTimestamp
      ) {
        return tokenResult(session, cached, options, true)
      }
      throw error
    }
    if (this.#session !== session) {
      throw new InteractionRequiredAuthError()
    }
    const token = browserToken(payload, options.scopes)
    if (readString(payload, 'id_token') !== undefined) {
      const identity = readIdentity(
        payload,
        options.authority,
        options.clientId,
        session.nonce,
        accountBinding(session),
      )
      Object.assign(session, identity)
    }
    session.refreshToken = readString(payload, 'refresh_token') ?? session.refreshToken
    session.tokens.set(key, token)
    this.#save(session, options.scopes)
    return tokenResult(session, token, options, false)
  }
}
