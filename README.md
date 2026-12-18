# azurefetch

[![npm version](https://img.shields.io/npm/v/azurefetch?labelColor=334155&color=0369A1)](https://www.npmjs.com/package/azurefetch)
[![Monthly downloads on npmx](https://npmx.dev/api/registry/badge/downloads/azurefetch?style=shieldsio&label=npmx%20downloads%2Fmo&labelColor=334155&color=0F766E)](https://npmx.dev/package/azurefetch)
[![Runtime dependencies](https://npmx.dev/api/registry/badge/dependencies/azurefetch?style=shieldsio&labelColor=334155&color=047857)](https://www.npmjs.com/package/azurefetch?activeTab=dependencies)
[![Line coverage](https://img.shields.io/endpoint?url=https%3A%2F%2Fitpropro.github.io%2Fazurefetch%2Fbadge.json&labelColor=334155&color=047857)](https://itpropro.github.io/azurefetch/)
[![OpenSSF Scorecard](https://img.shields.io/ossf-scorecard/github.com/itpropro/azurefetch?label=OpenSSF%20Scorecard&labelColor=334155&color=0369A1)](https://scorecard.dev/viewer/?uri=github.com/itpropro/azurefetch)

Fetch-first Azure utilities for modern runtimes.

`azurefetch` is a dependency-free TypeScript library for a focused subset of Azure Storage, Key Vault secrets, and App Configuration. It uses the platform `fetch`, `Request`, `Response`, and Web Crypto APIs, so the same package works in browsers, workers, Bun, Deno, and Node.

## Why azurefetch?

- Zero runtime dependencies
- Fetch-first API that fits modern runtimes
- Worker-compatible and browser-friendly by default
- Easy auth story with explicit credentials or a default credential chain
- Small, focused client surfaces for Blob, Table, Key Vault secrets, and App Configuration keys
- Tree-shakeable ESM exports with a simple root API

## Current status

Azurefetch ships ES2022 modules with TypeScript declarations and zero runtime dependencies.

| Area              | Implemented operations                                                                                                                         |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Authentication    | Service principal, workload identity, managed identity, Azure CLI, Azure PowerShell, token credentials, header credentials                     |
| Blob Storage      | Connection strings; container create, delete, existence, and listing; blob upload, download, properties, and delete; batch delete; account SAS |
| Table Storage     | Connection strings; table create and delete; entity create, get, update, upsert, delete, and queries; etags; EDM types; transactions           |
| Key Vault secrets | Secret set, get, update, delete, recover, and purge; secret, deleted secret, and version listing                                               |
| App Configuration | Key-value get, set, delete, and listing; prefixes, labels, filters, connection strings, and sync tokens                                        |

This is a focused client library, not a drop-in replacement for the full Azure SDK packages.

### Default protocol versions

| Service or protocol           | Version      |
| ----------------------------- | ------------ |
| Azure Blob and Table REST     | `2024-11-04` |
| Azure Tables OData headers    | `3.0;NetFx`  |
| Azure App Configuration       | `2023-11-01` |
| Azure Key Vault               | `7.6`        |
| Managed identity, App Service | `2019-08-01` |
| Managed identity, Cloud Shell | `2017-09-01` |
| Managed identity, IMDS        | `2018-02-01` |

App Configuration accepts an `apiVersion` override. The other values are the defaults used by the current implementation.

## Installation

```bash
# bun
bun add azurefetch

# npm
npm install azurefetch

# pnpm
pnpm add azurefetch
```

## Usage

### Core fetch client

Import the generic fetch helpers from the root entrypoint:

```ts
import {
  AzureClient,
  downloadJson,
  downloadText,
  getEntity,
  listEntitiesPage,
  uploadText,
  upsertEntity,
} from 'azurefetch'
```

`AzureClient` is the main entrypoint for standard request flows. It resolves Azure auth headers and delegates the actual request to `fetch`.

```ts
import { AzureClient } from 'azurefetch'

const client = new AzureClient({
  scope: 'https://storage.azure.com/.default',
  authorityHost: 'https://login.microsoftonline.com',
})

const response = await client.fetch('https://example.blob.core.windows.net/container/hello.txt', {
  method: 'GET',
  headers: {
    'x-ms-version': '2024-11-04',
  },
})

console.log(response.status)
```

### Convenience helpers

Use the tiny helpers for common blob and table operations:

```ts
import {
  AzureClient,
  downloadJson,
  downloadText,
  getEntity,
  listEntitiesPage,
  upsertEntity,
  uploadText,
} from 'azurefetch'

const client = new AzureClient({
  scope: 'https://storage.azure.com/.default',
})

await uploadText(client, 'https://myaccount.blob.core.windows.net/container/hello.txt', 'hello')

const textResult = await downloadText(
  client,
  'https://myaccount.blob.core.windows.net/container/hello.txt',
)
console.log(textResult.text)

const config = await downloadJson(
  client,
  'https://myaccount.blob.core.windows.net/container/config.json',
  (value) => value as { mode: string },
)
console.log(config.value.mode)

const entity = await getEntity(
  client,
  'https://myaccount.table.core.windows.net/my-table',
  'pk',
  'rk',
)
console.log(entity.entity?.rowKey)

await upsertEntity(client, 'https://myaccount.table.core.windows.net/my-table', {
  partitionKey: 'pk',
  rowKey: 'rk',
  value: 1,
})

for await (const page of listEntitiesPage(
  client,
  'https://myaccount.table.core.windows.net/my-table',
  {
    maxPageSize: 100,
  },
)) {
  console.log(page.entities.length)
}
```

### App Configuration

Import `AppConfigurationClient` and `DefaultAzureCredential` from the main package:

```ts
import { AppConfigurationClient } from 'azurefetch'
import { DefaultAzureCredential } from 'azurefetch'

const client = new AppConfigurationClient(
  'https://my-app-config.azconfig.io',
  new DefaultAzureCredential(),
  {
    prefix: 'my-app',
    label: 'production',
  },
)

await client.setConfigurationSetting('api-url', 'https://example.com', {
  contentType: 'text/plain',
  tags: { service: 'frontend' },
})

const setting = await client.getConfigurationSetting('api-url')
console.log(setting.value)

for await (const page of client.listConfigurationSettings().byPage()) {
  console.log(page.value.map((item) => item.key))
}
```

`prefix` qualifies single-key operations and supplies the default listing filter.
An explicit `keyFilter` replaces that filter and applies to full keys across the
store. Use Azure permissions for access control.

### Blob, Table, and Key Vault clients

Import service clients from the main package:

```ts
import {
  BlobServiceClient,
  DefaultAzureCredential,
  KeyVaultSecretClient,
  StorageSharedKeyCredential,
  TableServiceClient,
} from 'azurefetch'

const blobService = new BlobServiceClient(
  'https://myaccount.blob.core.windows.net',
  new DefaultAzureCredential(),
)

const container = blobService.getContainerClient('my-container')
const blobClient = container.getBlockBlobClient('greeting.txt')
await blobClient.upload('hello')

const tableService = new TableServiceClient(
  'https://myaccount.table.core.windows.net',
  new StorageSharedKeyCredential('myaccount', '<storage-key>'),
)

const table = tableService.getTableClient('my-table')
await table.createIfNotExists()

const secretClient = new KeyVaultSecretClient(
  'https://my-vault.vault.azure.net',
  new DefaultAzureCredential(),
)

const secret = await secretClient.getSecret('my-secret')
console.log(secret.value)
```

Account SAS generation requires a shared-key credential and is asynchronous because signing uses Web Crypto:

```ts
const sharedKey = new StorageSharedKeyCredential('myaccount', '<storage-key>')
const blobServiceWithSharedKey = new BlobServiceClient(
  'https://myaccount.blob.core.windows.net',
  sharedKey,
)
const accountSasUrl = await blobServiceWithSharedKey.generateAccountSasUrl(
  new Date(Date.now() + 60 * 60 * 1000),
  {
    permissions: 'rl',
  },
)
```

Table reads return the entity's `etag` and its `timestamp` string. `Date`, `bigint` and `Uint8Array` values are written as `Edm.DateTime`, `Edm.Int64` and `Edm.Binary`; any EDM type can also be set explicitly as `{ value, type }`. Reads decode those three types back and return Guids as `{ value, type: 'Guid' }`. Writes return the new `etag`. `updateEntity` and `deleteEntity` send an etag as `If-Match` and fail with 412 when it is stale; without one they match any version. `upsertEntity` and transaction upserts replace by default and merge with `'Merge'`.

```ts
import { odata } from 'azurefetch'

const { etag } = await table.createEntity({
  partitionKey: 'pk',
  rowKey: 'rk',
  createdOn: new Date(),
  size: 1n,
})
await table.updateEntity({ partitionKey: 'pk', rowKey: 'rk', size: 2n }, 'Merge', { etag })

const query = { filter: odata`PartitionKey eq ${'pk'}`, select: ['rowKey', 'size'] }
for await (const page of table.listEntities(query).byPage()) {
  console.log(page.value)
}
```

In an `odata` template, write property names in the template itself, as with
`PartitionKey` above. Interpolated strings are quoted values, including at the
start of the template. Interpolated `bigint` values use the OData Int64 format.

## Credentials

`AzureClient` accepts credentials implementing one of:

- `getAuthorizationHeader(scope?)`
- `getToken(scopes, options?)`, the `TokenCredential` shape of `@azure/core-auth`
- `acquireTokenByClientCredential({ scopes })`, the application token method of `@azure/msal-node`

The root client uses `DefaultAzureCredential` when you omit the credential. The browser client requires an explicit credential.

`DefaultAzureCredential` and `ClientSecretCredential` are `TokenCredential`s, so Azure SDK clients can use them. Their `getToken` honors these options:

- `abortSignal` cancels only that caller; a shared token request stops once every caller has aborted.
- `tenantId` requests a token from another tenant if it is the configured tenant or listed in `additionallyAllowedTenants` (`*` allows any). Set `AZURE_IDENTITY_DISABLE_MULTITENANTAUTH` to ignore it.
- `claims` answers a claims challenge with a new token. Azure CLI and Azure PowerShell can't, so their error contains the `az login` and `Connect-AzAccount` command to run.
- `enableCae` requests a token for continuous access evaluation.

Tokens are cached per scope, tenant and CAE setting. When a refresh fails, the cached token is used until it expires, and the next refresh waits 30 s.

Custom authority hosts, Key Vault URLs, and App Configuration endpoints must use HTTPS.
Requests using token credentials also require HTTPS. OAuth, managed identity, and
the storage transport handle redirects manually. Key Vault and App Configuration
requests default to manual redirects. Direct `AzureClient.fetch` calls use the
redirect policy of the supplied request or request options.

### Browser sign-in with PKCE

Import both clients from `azurefetch/browser` in a single-page app. Register
the exact redirect URI as a **Single-page application** in Microsoft Entra
and grant the delegated permissions the app uses. Use HTTPS or localhost.
Keep client secrets and private keys out of the app.

```ts
import {
  AzureClient,
  InteractionRequiredAuthError,
  PublicClientApplication,
} from 'azurefetch/browser'

const scopes = ['https://management.azure.com/user_impersonation']
const app = new PublicClientApplication({
  auth: {
    clientId: 'your-application-id',
    authority: 'https://login.microsoftonline.com/your-tenant-id',
    redirectUri: new URL('/callback', location.origin).href,
  },
})

await app.initialize()
await app.handleRedirectPromise() // Run before your router processes the URL.

const arm = new AzureClient({ credential: app, scope: scopes })

async function loadSubscriptions() {
  try {
    const response = await arm.fetch(
      'https://management.azure.com/subscriptions?api-version=2022-12-01',
    )
    if (!response.ok) throw new Error(`ARM returned ${response.status}`)
    return await response.json()
  } catch (error) {
    if (!(error instanceof InteractionRequiredAuthError)) throw error
    await app.loginRedirect({ scopes, claims: error.claims })
  }
}
```

Serve the app at `/callback` too. On return, `handleRedirectPromise()` checks
state, removes OAuth response fields from the URL, exchanges the code once
and checks the ID token's issuer, audience, timestamps and nonce. It accepts
identity data only from the configured HTTPS token endpoint. The app can read
`app.getActiveAccount()?.username`, `.tenantId` and `.idTokenClaims`.
By default, `handleRedirectPromise()` restores the original same-origin URL
with the History API before the router starts. Pass
`{ navigateToLoginRequestUrl: false }` to stay on the callback route.

For popup-only sign-in, register a blank callback page so a router can't erase
the response before the opener reads it. Call `app.loginPopup({ scopes })` from
a user gesture. Use a redirect if the browser blocks popups or the page's
opener policy prevents communication. `acquireTokenSilent({ scopes })` and Azure
SDK `getToken` never open a window. An interaction error lets the UI request
sign-in or MFA. Show an error or a sign-in button if interaction fails again.

The client supports one active account. By default tokens stay in memory and
only pending redirects use session storage. To keep a session across reloads,
add `cache: { cacheLocation: 'sessionStorage' }` alongside `auth`. This makes
the rotating refresh token readable by scripts on the same origin. On reload,
`initialize()` requests fresh tokens and checks that the account still matches.
If that fails, the app starts without an active account. The next silent token
request retries a temporary failure or reports the error, including any claims
challenge. A rejected grant is removed from storage.
`BrowserCredential` is an alias for `PublicClientApplication`. `signIn` opens a
popup and `signOut` clears the local session. Use `logoutRedirect({ account })`
to sign out of Entra with the account's login hint when available.

Both `AzureClient` entry points can replay a request once for a Bearer
`insufficient_claims` challenge. This uses the existing retry budget and requires
a replayable body and a credential with `getToken`. A cross-origin API needs to
expose `WWW-Authenticate` in its CORS response. If the credential can't
satisfy the challenge, `fetch` rejects with the credential's error instead
of returning the original 401 response.

### MSAL Node client credentials

For service principals, you can import `ConfidentialClientApplication` from
`azurefetch` and keep the MSAL Node constructor and client-credentials call.
You can also pass either implementation to Azurefetch clients.

```ts
import { ConfidentialClientApplication, KeyVaultSecretClient } from 'azurefetch'

const app = new ConfidentialClientApplication({
  auth: {
    authority: 'https://login.microsoftonline.com/your-tenant-id',
    clientId: 'your-application-id',
    clientSecret: process.env.AZURE_CLIENT_SECRET,
  },
})

const result = await app.acquireTokenByClientCredential({
  scopes: ['https://vault.azure.net/.default'],
})

const vault = new KeyVaultSecretClient('https://my-vault.vault.azure.net', app)
```

Supply one `clientSecret`, `clientAssertion` (a string or async callback), or
`clientCertificate` with a PEM private key, a hexadecimal `thumbprintSha256`
and an optional PEM chain in `x5c`. Use a tenant-specific HTTPS authority.
A request can select another tenant on the same origin. The application caches
tokens in memory. A nonempty `claims` challenge or `skipCache: true` requests a
fresh token. Use `claimsFromClient` for stable application claims. They get a
separate cache entry and take precedence over matching challenge fields.

Azurefetch rejects malformed claims and requires each nonempty claims string
to encode a JSON object. It omits MSAL's default optional `id_token` claims.
Passing a `clientAssertion` on a single request leaves the application's cached
tokens untouched.

Cancelling a service request stops its wait for an application token. The token
request can still finish and populate the cache for other callers.

The wrapper covers bearer tokens for applications. It returns `accessToken`,
`expiresOn`, `fromCache` and the other application result fields. It uses
Azurefetch errors and retries. Use MSAL Node for persistent cache plugins, authority discovery and other server flows. Keep
client secrets and private keys on the server.

### Default credential chain

`getDefaultAzureCredentialToken` tries credentials in this order:

1. environment credential with `AZURE_TENANT_ID` and `AZURE_CLIENT_ID`, using the first of:
   - a client secret in `AZURE_CLIENT_SECRET`
   - a PEM certificate with its private key in `AZURE_CLIENT_CERTIFICATE_PATH`. `AZURE_CLIENT_CERTIFICATE_PASSWORD` decrypts the key on Node, Bun and Deno; `AZURE_CLIENT_SEND_CERTIFICATE_CHAIN=true` sends the chain for subject name and issuer authentication.
   - a username and password in `AZURE_USERNAME` and `AZURE_PASSWORD`, which fails for accounts that require MFA

   Its failures stop the chain. `AZURE_ADDITIONALLY_ALLOWED_TENANTS` lists further tenants, separated by semicolons, unless `additionallyAllowedTenants` is set.

2. AKS workload identity (`AZURE_TENANT_ID`, `AZURE_CLIENT_ID`, `AZURE_FEDERATED_TOKEN_FILE`); a configured workload identity stops the chain on failure
3. managed identity (`/.default` scope), using `managedIdentityClientId` or else `AZURE_CLIENT_ID`. A claims challenge skips this step. If the credential was constructed with a `tenantId`, a tenant override that changes it also skips this step.
4. Azure CLI (`az account get-access-token`) when command execution is available
5. Azure PowerShell (`Get-AzAccessToken` via `pwsh` or `powershell`) when command execution is available

The `tenantId` option selects the tenant for workload identity, Azure CLI and Azure PowerShell. For an explicit service principal, use `new ClientSecretCredential(tenantId, clientId, clientSecret)`.
The chain requests CAE from environment and workload identity credentials. Managed
identity and developer credentials can still supply tokens when `enableCae` is set.

```ts
import { getDefaultAzureCredentialToken } from 'azurefetch'

const token = await getDefaultAzureCredentialToken({
  scope: 'https://management.azure.com/.default',
})

console.log(token.token)
```

Provide an explicit `fetch` implementation if you are running outside globals:

```ts
import { getDefaultAzureCredentialToken } from 'azurefetch'

const token = await getDefaultAzureCredentialToken({
  scope: 'https://graph.microsoft.com/.default',
  fetch: globalThis.fetch,
  authorityHost: 'https://login.microsoftonline.com',
})
```

`globalThis.fetch` is required for managed identity and service principal flows. CLI and PowerShell are only attempted where `node:child_process` is available: Node, Bun, and Deno 2.

### Retries

Token and service requests retry network errors and 408, 429, 500, 502, 503 and 504 responses up to 3 times. The wait doubles from 1 s up to 60 s, or follows the service's `retry-after-ms`, `x-ms-retry-after-ms` or `Retry-After` header; a hint above the maximum wait returns the response without retrying. Managed identity on IMDS retries 5 times from 800 ms and also retries 404 and 410. Azure CLI and Azure PowerShell don't retry, and stream bodies are sent once.

Credentials, `AzureClient` and the service clients accept `retryOptions`, and an `AzureClient` request can override them:

```ts
import { AzureClient } from 'azurefetch'

const client = new AzureClient({ retryOptions: { maxRetries: 5, maxRetryDelayInMs: 30_000 } })
const response = await client.fetch('https://myaccount.blob.core.windows.net/container/blob', {
  azure: { retryOptions: { maxRetries: 0 } },
})
```

`retryOptions` also takes `retryDelayInMs`, `retryableStatuses`, and `shouldRetry(context)` and `retryDelay(context)` hooks that return `undefined` to keep the default.

### Developer credential flow

`getDeveloperAzureCredentialToken` is a narrower alternative that only tries Azure CLI, then Azure PowerShell when CLI credentials are unavailable. It does not read service-principal environment variables or probe managed identity.

```ts
import { getDeveloperAzureCredentialToken } from 'azurefetch'

const controller = new AbortController()
const token = await getDeveloperAzureCredentialToken({
  scope: 'https://management.azure.com/.default',
  abortSignal: controller.signal,
})
```

Malformed CLI output and cancellation are terminal. Azure PowerShell is not attempted in either case.

## Bundle size

With code splitting, a browser bundle can defer the default credential chain
until a request needs it. Supplying a credential avoids that download. Importing
`DefaultAzureCredential` directly includes that chain in the initial bundle.
Run `bun run check` to see the initial and total gzipped sizes for representative
browser imports. The total includes any deferred chunks.

## Public entrypoints

| Entry point          | Purpose                                                                                                                             |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `azurefetch/browser` | Browser-only MSAL client, Azure SDK token credential and HTTP client without the server credential chain                            |
| `azurefetch`         | Main public API: fetch helpers, Blob, Table, Key Vault, App Configuration, shared credentials, and default Azure credential helpers |

## Threat model

I keep the [security decisions and their tests](docs/threat-model/README.md) with the code. If you change a boundary, please include the reason and the test that covers it in your pull request.

## License

[MIT](LICENSE)
