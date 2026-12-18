# TM-02 Identity and credential selection

Summary: Choose a credential for the requested tenant and scopes, and get a fresh token for a claims challenge.

## Requirements

TM-02-R1: Use the identity the app selected. A failed configured credential must stop the chain.

TM-02-R2: Only reuse a token that covers this tenant, resource and client options. A claims challenge requires a new token.

Context: I use an explicit credential when the app must run as one particular identity. The default chain trusts the host's environment, credential files, metadata endpoints and signed-in developer tools.

Observed behavior: A credential on the request overrides the one on the client. If you omit both, the root `AzureClient` creates a default credential per authority host. The browser client requires an explicit credential. The developer-only helper tries Azure CLI and then Azure PowerShell.

## Architecture

Asset: Client secrets, signing keys, workload assertions and cached access tokens.

Zones: The app process, host, Azure identity service and Entra tenant.

| From       | To                        | Channel                   | Authority                                |
| ---------- | ------------------------- | ------------------------- | ---------------------------------------- |
| Host       | Credential                | Environment and files     | Process access to credential material    |
| Credential | Entra                     | HTTPS token request       | Secret, password or client assertion     |
| Credential | Managed identity endpoint | Platform metadata request | Host identity and optional selector      |
| Credential | Developer tools           | Local command             | Signed-in CLI or PowerShell account      |
| Credential | AzureClient               | Token or header           | Credential instance and requested scopes |

## Threats and controls

TM-02-T1: Falling through after a refusal could run a request under a different identity.

TM-02-C1: The default chain picks the first complete environment credential. It prefers a client secret, then a certificate, then a username and password. If none applies, it checks for a workload token file. If the selected credential fails, the chain stops.

TM-02-C2: Without an environment or workload credential, the chain can try managed identity. This requires one `/.default` scope, no challenge and no change to a configured tenant. When managed identity is unavailable, the chain tries Azure CLI and then PowerShell. For a claims challenge, it asks the developer to sign in again instead of calling those tools. Cancellation stops the chain.

TM-02-V1: Check request overrides in `test/client.test.ts`. Check selection order, rejected tenants, missing workload files, cancellation and malformed CLI output in `test/default-credential.test.ts`. Check the App Service, Cloud Shell and IMDS requests and selector limits in `test/managed-identity.test.ts`.

TM-02-T2: A client assertion or cached token could serve a different tenant or request.

TM-02-C3: `ClientSecretCredential` and the default chain check overrides against the configured tenant and allowed tenants. A wildcard allows any tenant. With `AZURE_IDENTITY_DISABLE_MULTITENANTAUTH` set, these credentials ignore the override. `ConfidentialClientApplication` accepts a tenant override on the configured HTTPS origin. Certificate authentication signs a ten-minute PS256 assertion for the token endpoint. The private key stays local.

TM-02-V2: Check the token form and authority in `test/service-principal.test.ts`. Check the assertion audience, certificate thumbprint, optional chain and signature in `test/client-certificate.test.ts`. Run the certificate tests on Bun with `bun run test:bun` too.

TM-02-C4: Default and client secret credentials cache by scopes, effective tenant and continuous access evaluation setting. Application tokens can cover a subset of scopes within the same tenant, client claims and `fmiPath`. A one-off assertion uses a separate cache. A challenge bypasses reuse. An ordinary failed refresh can reuse an unexpired token and defers the next refresh for up to 30 seconds.

TM-02-V3: Check tenant isolation and token replacement on a claims challenge in `test/client-secret-credential.test.ts`, scope subsets and one-off assertions in `test/confidential-client-application.test.ts`, and concurrent refreshes, cooldown and expiry in `test/token.test.ts`.

Impact: The request could use another identity's Azure permissions. Rating TBD.

Likelihood: Check which credentials coexist on the host and which tenants callers can select. Rating TBD.

Residual risk: TBD

## Mappings

Code: `src/client-secret-credential.ts`, `src/default*credential.ts`, `src/confidential-client-application.ts`, `src/managed-identity.ts`, `src/service-principal.ts`, `src/internal/credential-source.ts`, `src/internal/client-certificate.ts`, `src/internal/oauth.ts`, `src/internal/token*.ts`, `src/token-*.ts`, `src/client.ts`, `src/internal/azure-client.ts`, `src/internal/claims.ts`, `src/internal/runtime.ts`

Tests: `test/default-credential.test.ts`, `test/client-*.test.ts`, `test/confidential-client-application.test.ts`, `test/managed-identity.test.ts`, `test/service-principal.test.ts`, `test/token.test.ts`, `test/fixtures/certificates/**`, `test/helpers.ts`, `vitest.config.ts`, `test/client.test.ts`

## Review

Status: draft

Owner: TBD

Reviewed: TBD

Review by: TBD

Triggers: Changes to credential order, host inputs, tenant selection, certificate signing, claims, cache keys or refresh timing.

Standards: RFC 7523 sections 2.2 and 3 for client assertions.

<!-- threatmap:start -->

## Visualization

```mermaid
flowchart LR
    n0["Host"]
    n1["Credential"]
    n0 -->|"Environment and files"| n1
    n2["Entra"]
    n1 -->|"HTTPS token request"| n2
    n3["Managed identity endpoint"]
    n1 -->|"Platform metadata request"| n3
    n4["Developer tools"]
    n1 -->|"Local command"| n4
    n5["AzureClient"]
    n1 -->|"Token or header"| n5
```

<!-- threatmap:end -->
