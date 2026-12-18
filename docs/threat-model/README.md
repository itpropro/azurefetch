# azurefetch threat model

## Scope

I use these decisions to review changes to `azurefetch` and `azurefetch/browser`. They cover sign-in, credentials, the requests the library sends and the package you install.

Your app chooses which users can access which resources. It also chooses the endpoints, credentials and any custom `fetch` implementation. Azure checks the permissions on each request. The library can't tell which customer owns a row, a blob or a configuration key.

Please report security problems privately as described in [the security policy](../../SECURITY.md). Keep real tokens, connection strings and service data out of examples and reviews.

## Assets

- A browser account, the pending sign-in and the tokens the app can use on that account's behalf.
- Service credentials, private keys, workload assertions and access tokens for a particular tenant and resource.
- Storage account keys, URLs with shared access signatures, blob contents and table entities.
- Configuration settings, access keys, secret values and the names and versions in request URLs.
- The release tag, package contents, build inputs and permissions to publish reports, releases and packages.

## Architecture

A browser app starts sign-in with Microsoft Entra and supplies a credential to `AzureClient`. The root client can also get tokens through the host's Azure credentials. Both clients pass the authorized request to `fetch`.

Key Vault and App Configuration use `AzureClient`. Blob and Table clients have their own transport for storage signatures and bearer tokens. The convenience helpers send storage requests through the caller's `AzureClient`.

Pull requests run the Bun checks and exercise storage against Azurite. Release Please runs on `main`. A separate workflow builds the tagged package and stages it for approval on npm.

## Reviewing a change

Start with the [index](#threat-model-index). Check the affected requirements against the code and run the listed tests. A test change can remove evidence for a requirement even when the code stays the same. Update the decision or explain in the pull request why the requirement still holds.

Run `bun run check` for the package checks and unit tests. Record the results and any checks you skipped against the commit you reviewed. The browser tests use simulated browser APIs. The separate storage integration job uses local test data. This review needs no Azure account.

I keep a decision in draft until someone other than the author has checked it. `TBD` marks an open question about ownership, risk or review dates. Record the impact and likelihood ratings, remaining risk and next review date with the owner. Revisit the decision sooner if a listed trigger applies.

Run `threatmap model --repo . --sync` after editing a decision. Commit the updated diagrams and index with it. Run `threatmap model --repo . --json` to see which reviews are still open.

The daily Threatmap report lists open decisions and deadlines. Model gaps are advisory while the decisions are in draft. On pull requests it uses the target branch’s model to identify affected decisions. A new required finding fails the job. A change to a mapped file can still need review when the job passes.

<!-- threatmap:start -->

## Visualization

```mermaid
flowchart LR
    n0["Browser app"]
    n1["Entra"]
    n0 --> n1
    n1 --> n0
    n2["Tab storage"]
    n0 --> n2
    n3["AzureClient"]
    n0 --> n3
    n4["Host"]
    n5["Credential"]
    n4 --> n5
    n5 --> n1
    n6["Managed identity endpoint"]
    n5 --> n6
    n7["Developer tools"]
    n5 --> n7
    n5 --> n3
    n8["App"]
    n8 --> n3
    n3 --> n5
    n9["Service"]
    n3 --> n9
    n9 --> n3
    n10["Storage transport"]
    n8 --> n10
    n11["Blob service"]
    n10 --> n11
    n12["Table service"]
    n10 --> n12
    n13["Azurite"]
    n10 --> n13
    n14["App Configuration"]
    n3 --> n14
    n15["Key Vault"]
    n3 --> n15
    n14 --> n8
    n15 --> n8
    n16["Release Please"]
    n17["GitHub"]
    n16 --> n17
    n18["Package build"]
    n17 --> n18
    n19["Staging job"]
    n18 --> n19
    n20["npm"]
    n19 --> n20
    n21["Package maintainer"]
    n21 --> n20
    n20 --> n8
    n22["Pull request"]
    n23["CI"]
    n22 --> n23
    n24["Threatmap review"]
    n22 --> n24
    n23 --> n13
    n25["Coverage job"]
    n26["GitHub Pages"]
    n25 --> n26
    n27["Scorecard"]
    n27 --> n17
    n28["OpenSSF"]
    n27 --> n28
    n17 --> n16
    n29["Renovate and Dependabot"]
    n29 --> n22
```

## Threat model index

- [TM-01 Browser sign-in](TM-01-browser-sign-in.md) · [Diagram](TM-01-browser-sign-in.md#visualization) — Only the browser transaction that started sign-in can redeem the code and select the account.
- [TM-02 Identity and credential selection](TM-02-credential-selection.md) · [Diagram](TM-02-credential-selection.md#visualization) — Choose a credential for the requested tenant and scopes, and get a fresh token for a claims challenge.
- [TM-03 Request destinations and retries](TM-03-outbound-requests.md) · [Diagram](TM-03-outbound-requests.md#visualization) — The app chooses the destination and transport. A claims challenge can change the token once within the retry budget.
- [TM-04 Storage access](TM-04-storage-access.md) · [Diagram](TM-04-storage-access.md#visualization) — A storage request uses the account key, SAS or bearer credential for the resource the app chose.
- [TM-05 Configuration and secrets](TM-05-configuration-and-secrets.md) · [Diagram](TM-05-configuration-and-secrets.md#visualization) — Keep paged reads on the selected store or vault and limit what the app receives in results and errors.
- [TM-06 Package and publishing](TM-06-package-and-publishing.md) · [Diagram](TM-06-package-and-publishing.md#visualization) — Build both entry points from a release tag and check the same tarball again before npm approval.
- [TM-07 CI and dependency policy](TM-07-ci-and-dependencies.md) · [Diagram](TM-07-ci-and-dependencies.md#visualization) — Keep pull request checks separate from the jobs that publish reports and create releases.

<!-- threatmap:end -->
