# TM-05 Configuration and secrets

Summary: Keep paged reads on the selected store or vault and limit what the app receives in results and errors.

## Requirements

TM-05-R1: Send each request to the configured HTTPS service. A continuation must stay on the original listing.

TM-05-R2: Keep secret values out of metadata updates, property listings and JSON parse errors for vault responses.

Context: The app selects the store, vault and credential. The default public cloud scopes are `https://appconfig.azure.com/.default` and `https://vault.azure.net/.default`. A prefix qualifies individual settings and supplies a default list filter. An explicit `keyFilter` replaces that filter across the store. Use Azure permissions for access control.

Observed behavior: Both clients keep the endpoint's path and default to manual redirects. A setting can include its value, label and tags. Vault reads can return the secret value and version. Both clients' service errors can include the request URL, status, code and service message. Check these fields before logging them.

## Architecture

Asset: App Configuration access keys, settings, secret names and values.

Zones: The app, App Configuration and Key Vault.

| From              | To                | Channel                             | Authority                           |
| ----------------- | ----------------- | ----------------------------------- | ----------------------------------- |
| AzureClient       | App Configuration | HTTPS settings request              | Store access key signature or token |
| AzureClient       | Key Vault         | HTTPS secret request                | Vault token or supplied header      |
| App Configuration | App               | Setting or service error            | Requested key, label or list filter |
| Key Vault         | App               | Secret, properties or service error | Requested operation and version     |

## Threats and controls

TM-05-T1: A continuation link or a changed key could send an authorized request to the wrong resource.

TM-05-C1: The clients encode setting keys, secret names and versions as path segments. App Configuration takes only the `after` value from a next link and rebuilds the query. Key Vault checks both the vault origin and the listing path before fetching another page.

TM-05-V1: Check encoded keys, filters and continuation requests in `test/app-configuration.test.ts`. Check relative links and rejection of a different origin or secret in `test/keyvault-secrets.test.ts`. Both suites check that the clients reject HTTP endpoints.

TM-05-T2: A write could use a signature for the wrong content, or a diagnostic could expose a secret.

TM-05-C2: With a connection string, App Configuration signs the method, path, query, date, host and SHA-256 body hash. The client keeps the highest sync sequence per ID. Key Vault sends only metadata on a properties update, parses property lists separately and replaces JSON syntax errors with a message that omits the body.

TM-05-V2: Check the independent HMAC calculation, public and US Government scopes, sync tokens and problem details in `test/app-configuration.test.ts`. Check the vault scope, versioned read, metadata-only update and malformed success body in `test/keyvault-secrets.test.ts`. Leave the live integration suites disabled for this review.

Impact: The wrong app could receive a setting or a secret could appear in logs. Rating TBD.

Likelihood: Check which callers can set filters, override redirects or read service errors. Rating TBD.

Residual risk: TBD

## Mappings

Code: `src/app-configuration.ts`, `src/internal/app-configuration-credential.ts`, `src/keyvault-secrets.ts`, `src/internal/url.ts`, `src/internal/json.ts`, `src/internal/request-error.ts`, `src/internal/paging.ts`, `src/internal/storage-encoding.ts`

Tests: `test/app-configuration*.ts`, `test/keyvault*.ts`, `test/helpers.ts`, `vitest.config.ts`

## Review

Status: draft

Owner: TBD

Reviewed: TBD

Review by: TBD

Triggers: Changes to endpoints, scopes, connection string signing, prefixes, sync tokens, pagination, returned fields or errors.

Standards: App Configuration REST 2023-11-01 HMAC-SHA256 authentication. Key Vault REST 7.6 secret operations. RFC 6750 section 2.1 for bearer tokens.

<!-- threatmap:start -->

## Visualization

```mermaid
flowchart LR
    n0["AzureClient"]
    n1["App Configuration"]
    n0 -->|"HTTPS settings request"| n1
    n2["Key Vault"]
    n0 -->|"HTTPS secret request"| n2
    n3["App"]
    n1 -->|"Setting or service error"| n3
    n2 -->|"Secret, properties or service error"| n3
```

<!-- threatmap:end -->
