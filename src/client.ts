import type { DefaultAzureCredential } from './default-azure-credential'
import {
  defaultFetch,
  getAuthorizationHeader,
  sendWithRetry,
  storageOAuthScope,
} from './internal/request-core'
import type {
  AzureRequestCredential,
  RequestSigningCredential,
  RetryOptions,
} from './internal/request-core'
import { requireHttpsUrl } from './internal/url'

export type AzureClientCredential = AzureRequestCredential | RequestSigningCredential

export interface AzureRequestOverrides {
  scope?: string | string[]
  credential?: AzureClientCredential
  authorityHost?: string
  /** Retries of the request; token requests use the options of their credential. */
  retryOptions?: RetryOptions
}

export interface AzureClientOptions extends AzureRequestOverrides {
  fetch?: typeof globalThis.fetch
}

export interface AzureRequestInit extends RequestInit {
  azure?: AzureRequestOverrides
}

export class AzureClient {
  private readonly options: AzureClientOptions
  private readonly fetcher: typeof globalThis.fetch
  private readonly defaultCredentials = new Map<string | undefined, DefaultAzureCredential>()

  public constructor(options: AzureClientOptions = {}) {
    if (options.authorityHost !== undefined) {
      requireHttpsUrl(options.authorityHost, 'authorityHost')
    }
    this.options = options
    this.fetcher = options.fetch ?? defaultFetch
  }

  public async fetch(input: RequestInfo | URL, init: AzureRequestInit = {}): Promise<Response> {
    const { azure = {}, ...requestInit } = init
    // `Request` turns every body into a stream, so replayability is decided on the original body.
    const body = requestInit.body ?? (input instanceof Request ? input.body : null)
    // A nonempty RequestInit resets navigation state even when its values match the input.
    const inheritReferrer =
      input instanceof Request && (input.mode !== 'navigate' || Object.keys(requestInit).length > 0)
    const request = new Request(
      input,
      inheritReferrer
        ? {
            ...requestInit,
            referrer: requestInit.referrer ?? input.referrer,
            referrerPolicy: requestInit.referrerPolicy ?? input.referrerPolicy,
          }
        : requestInit,
    )
    const credential =
      azure.credential ??
      this.options.credential ??
      (await this.getDefaultCredential(azure.authorityHost ?? this.options.authorityHost))
    const signsRequest = 'signRequest' in credential
    if (!signsRequest) {
      requireHttpsUrl(request.url, 'Azure request URL')
    }
    const scope = azure.scope ?? this.options.scope ?? storageOAuthScope

    if (signsRequest) {
      await credential.signRequest(request)
    } else {
      const signal =
        requestInit.signal !== undefined || input instanceof Request ? request.signal : undefined
      request.headers.set('Authorization', await getAuthorizationHeader(credential, scope, signal))
    }

    return await sendWithRetry(
      async (canRetry) => await this.fetcher(canRetry ? request.clone() : request),
      { ...this.options.retryOptions, ...azure.retryOptions, signal: request.signal, body },
    )
  }

  private async getDefaultCredential(
    authorityHost: string | undefined,
  ): Promise<DefaultAzureCredential> {
    // Look up the cache after loading, so simultaneous first requests share one credential.
    const { DefaultAzureCredential } = await import('./default-azure-credential')
    let credential = this.defaultCredentials.get(authorityHost)
    if (credential === undefined) {
      credential = new DefaultAzureCredential({
        authorityHost,
        retryOptions: this.options.retryOptions,
        fetch: this.fetcher,
      })
      this.defaultCredentials.set(authorityHost, credential)
    }

    return credential
  }
}
