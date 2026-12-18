# TM-03 Request destinations and retries

Summary: The app chooses the destination and transport. A claims challenge can change the token once within the retry budget.

## Requirements

TM-03-R1: Send authorization only to an endpoint the app trusts for the chosen resource. A challenge must keep the original authority and scope.

TM-03-R2: Respect cancellation and retry limits. Never replay a stream.

TM-03-R3: Keep malformed token and secret response bodies out of parse errors.

Context: I treat the URL, redirect policy, injected `fetch`, signer and retry hooks as trusted app configuration. A scope tells the credential which token to request. It doesn't restrict the destination host.

Observed behavior: Direct `AzureClient.fetch` calls use the redirect mode of the request or its options. OAuth, managed identity and storage requests use manual redirects. Key Vault and App Configuration default to manual redirects but accept overrides.

## Architecture

Asset: Authorization headers, request bodies, claims and response data.

Zones: The app, credential provider, fetch implementation and destination service.

| From        | To          | Channel               | Authority                                  |
| ----------- | ----------- | --------------------- | ------------------------------------------ |
| App         | AzureClient | Request and options   | Caller chooses URL, scope and transport    |
| AzureClient | Credential  | Authorization request | Request override or client credential      |
| AzureClient | Service     | fetch                 | Authorization header or request signature  |
| Service     | AzureClient | HTTP response         | Status, retry hints and optional challenge |

## Threats and controls

TM-03-T1: A new URL or challenge could redirect a token request or expose an authorization header.

TM-03-C1: `AzureClient` checks HTTPS before asking for a token or authorization header. A custom `signRequest` credential handles the complete request. For a 401, the client can use `getToken` once for a Bearer `insufficient_claims` challenge. It ignores authority hints and skips challenges on redirected responses.

TM-03-V1: Check HTTPS rejection before credential use, request overrides, malformed challenges and replay with the original scopes in `test/client.test.ts`. Inspect `src/internal/claims-challenge.ts` for the redirect check and each service client for its redirect mode.

TM-03-T2: A retry could repeat a write or run after cancellation.

TM-03-C2: `sendWithRetry` defaults to three retries on network errors and 408, 429, 500, 502, 503 or 504. The default policy stops at a wait hint above 60 seconds. A challenge uses the same budget. Streams get one attempt. The client checks for cancellation before each attempt and during backoff. Set `maxRetries: 0` for operations you can't repeat.

TM-03-V2: Check attempt counts, long hints, stream bodies and cancellation during backoff in `test/retry.test.ts`. The failed upload in `test/convenience.test.ts` should send exactly twice with one retry.

TM-03-T3: A parse error could copy response data into logs.

TM-03-C3: `parseSensitiveJson` replaces syntax errors for token and vault responses. Service errors can include URLs and service messages. The app decides what to log.

TM-03-V3: Check malformed response errors in `test/service-principal.test.ts` and `test/keyvault-secrets.test.ts`. Neither error should quote the test secret.

Impact: Another service could receive a token, or a service could apply a write twice. Rating TBD.

Likelihood: Check who supplies URLs and fetch options and which writes the app retries. Rating TBD.

Residual risk: TBD

## Mappings

Code: `src/client.ts`, `src/internal/azure-client.ts`, `src/convenience.ts`, `src/internal/request*.ts`, `src/internal/claims*.ts`, `src/internal/url.ts`, `src/internal/runtime.ts`, `src/internal/json.ts`, `src/internal/text.ts`, `src/internal/paging.ts`, `src/errors.ts`, `src/azure-request-error.ts`, `src/internal/oauth.ts`

Tests: `test/client.test.ts`, `test/retry.test.ts`, `test/convenience.test.ts`, `test/codecs.test.ts`, `test/helpers.ts`, `vitest.config.ts`, `test/service-principal.test.ts`, `test/keyvault-secrets.test.ts`

## Review

Status: draft

Owner: TBD

Reviewed: TBD

Review by: TBD

Triggers: Changes to URL handling, credentials, redirect defaults, challenges, cancellation, retry policy or error construction.

Standards: RFC 6750 sections 2.1 and 5.2 for bearer headers and transport.

<!-- threatmap:start -->

## Visualization

```mermaid
flowchart LR
    n0["App"]
    n1["AzureClient"]
    n0 -->|"Request and options"| n1
    n2["Credential"]
    n1 -->|"Authorization request"| n2
    n3["Service"]
    n1 -->|"fetch"| n3
    n3 -->|"HTTP response"| n1
```

<!-- threatmap:end -->
