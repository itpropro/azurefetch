import type { DefaultAzureCredential } from './default-azure-credential'
import { AzureClient as BaseClient } from './internal/azure-client'

export type {
  AzureClientCredential,
  AzureRequestInit,
  AzureClientOptions,
  AzureRequestOverrides,
} from './internal/azure-client'

export class AzureClient extends BaseClient {
  private readonly defaultCredentials = new Map<string | undefined, DefaultAzureCredential>()

  protected override async getDefaultCredential(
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
