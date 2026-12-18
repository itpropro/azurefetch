# TM-04 Storage access

Summary: A storage request uses the account key, SAS or bearer credential for the resource the app chose.

## Requirements

TM-04-R1: Authorize the intended account, service and resource. Keep the account path and SAS query when building a child request.

TM-04-R2: Keep every batch operation within its account. Preserve the app's selection of rows and blobs across pages.

Context: The app chooses the service URL or connection string and enforces per-customer access. Check that the account name on a shared key belongs to that endpoint. Treat the full URL with a shared access signature as a credential.

Observed behavior: Blob and Table clients accept account hosts and path-style emulator URLs. Without an explicit credential the storage transport adds no authorization header. A SAS can supply authorization in the query. The convenience helpers delegate authorization to `AzureClient`.

## Architecture

Asset: Account keys, SAS URLs, bearer tokens, blob contents and table entities.

Zones: The app, storage transport, Azure Storage and local Azurite.

| From              | To                | Channel                     | Authority                            |
| ----------------- | ----------------- | --------------------------- | ------------------------------------ |
| App               | Storage transport | Client or connection string | Account endpoint and credential      |
| Storage transport | Blob service      | Blob REST                   | Shared Key, SAS or bearer token      |
| Storage transport | Table service     | Table REST                  | Shared Key Lite, SAS or bearer token |
| Storage transport | Azurite           | Local HTTP                  | Development account key or SAS       |

## Threats and controls

TM-04-T1: A signature could authorize a different resource or grant more access than intended.

TM-04-C1: Blob Shared Key signs the method, selected headers, account path and sorted query with HMAC-SHA256. Table Shared Key Lite signs the date, account path and optional `comp`. Account SAS generation requires a shared key and signs the account, permissions, services, resource types, expiry, protocol and version. Bearer requests require HTTPS and use `https://storage.azure.com/.default`.

TM-04-V1: Check signatures for repeated query fields, upload lengths and account SAS in `test/blob.test.ts`. Check Shared Key Lite and SAS paths in `test/table.test.ts`. Check the HTTPS guard and scope in `storageAuthorization` in `src/internal/storage-request.ts`.

TM-04-T2: A batch or continuation could change which customer's data the app reads or deletes.

TM-04-C2: Blob batch deletes check the origin and account path before sending. Shared Key signs the envelope and each delete separately. Table requests escape entity keys and reuse the filter and projection. Only the next partition and row keys come from the continuation token.

TM-04-V2: Check foreign batch URLs, dot segments, per-path signatures and reuse of one bearer token for a batch in `test/blob.test.ts`. Check escaped keys, filter continuity and failed changesets in `test/table.test.ts`.

TM-04-V3: The `storage-integration` job runs `test/storage.integration.test.ts` with `bun run test:storage:azurite`. Look for a usable Blob SAS, Table SAS queries, stale etag rejection and rollback after a conflicting create. This job uses the development account, so it doesn't verify Azure role assignments.

TM-04-V4: Compare each unresolved call with the original storage paths below. Check the URL builder and the request that uses its result. Check the individual calls even when the count stays the same.

## Storage paths at `7f248df`

Threatmap 0.6.1 reported six unresolved calls to `appendUrlPath` in the default graph. These calls build URLs. The graph doesn't verify the eventual request method or authorization.

| Caller                                 | Path added to the service or container URL   |
| -------------------------------------- | -------------------------------------------- |
| `BlobServiceClient.getContainerClient` | Encoded container name                       |
| `ContainerClient.getBlockBlobClient`   | Blob name encoded one segment at a time      |
| `TableServiceClient.getTableClient`    | Encoded table name                           |
| `createTable`                          | `Tables` for the create request              |
| `deleteTable`                          | `Tables('name')` with the escaped table name |
| `TableClient.submitTransaction`        | `$batch` for the changeset                   |

The count alone is insufficient for sign-off. Independent review of these six calls is still pending. Review any new call separately.

## Risk

Impact: A request could read, overwrite or delete another customer's data. Rating TBD.

Likelihood: Check which accounts share credentials and who selects resource names, query filters and SAS permissions. Rating TBD.

Residual risk: TBD

## Mappings

Code: `src/*blob*.ts`, `src/container-client.ts`, `src/storage-shared-key-credential.ts`, `src/table*.ts`, `src/internal/storage*.ts`, `src/internal/table*.ts`, `src/internal/blob*.ts`, `src/internal/url.ts`, `src/convenience.ts`, `.github/workflows/ci.yml`

Tests: `test/storage.integration.test.ts`, `test/table.test.ts`, `test/blob.test.ts`, `test/helpers.ts`, `vitest.config.ts`, `test/convenience.test.ts`, `test/codecs.test.ts`

## Review

Status: draft

Owner: TBD

Reviewed: TBD

Review by: TBD

Triggers: Changes to connection strings, path encoding, signing, SAS fields, paging, batch operations or the Azurite job.

Standards: Azure Storage REST 2024-11-04, Shared Key, Shared Key Lite and account SAS string-to-sign rules. RFC 6750 section 2.1 for bearer tokens.

<!-- threatmap:start -->

## Visualization

```mermaid
flowchart LR
    n0["App"]
    n1["Storage transport"]
    n0 -->|"Client or connection string"| n1
    n2["Blob service"]
    n1 -->|"Blob REST"| n2
    n3["Table service"]
    n1 -->|"Table REST"| n3
    n4["Azurite"]
    n1 -->|"Local HTTP"| n4
```

<!-- threatmap:end -->
