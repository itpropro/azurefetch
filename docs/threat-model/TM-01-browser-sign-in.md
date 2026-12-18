# TM-01 Browser sign-in

Summary: Only the browser transaction that started sign-in can redeem the code and select the account.

## Requirements

TM-01-R1: Accept a callback once, for the client, authority and redirect URI that started sign-in.

TM-01-R2: Silent token requests and reloads must keep the selected account. A late response must never undo sign-out.

Context: Register the app's same-origin callback in Entra. Handle the redirect before the router changes the URL. Keep client secrets and private keys out of browser code.

Observed behavior: `PublicClientApplication` supports one account. Silent requests use the active account or a matching explicit account. Access tokens stay in memory, keyed by scopes and continuous access evaluation. A pending redirect uses `sessionStorage` even in memory mode. Refresh tokens stay in memory by default. With the optional session cache, scripts on the same origin can also read the saved refresh token.

## Architecture

Asset: The authorization code, PKCE verifier, account and refresh token.

Zones: The app's origin, tab storage and Microsoft Entra.

| From        | To          | Channel             | Authority                                        |
| ----------- | ----------- | ------------------- | ------------------------------------------------ |
| Browser app | Entra       | Redirect or popup   | Registered client and redirect URI, user consent |
| Entra       | Browser app | Callback URL        | Pending state and matching callback              |
| Browser app | Entra       | HTTPS token request | Code and verifier or refresh token               |
| Browser app | Tab storage | sessionStorage      | Same origin and tab                              |
| Browser app | AzureClient | Explicit credential | Selected account and scopes                      |

## Threats and controls

TM-01-T1: A callback for another sign-in could select the wrong account.

TM-01-C1: Each interaction gets fresh state, a nonce and an S256 PKCE challenge. The transaction expires after ten minutes. The redirect handler checks the client, authority, callback URL and state. It removes response fields and consumes the stored transaction before exchanging the code. Only the parent keeps the popup verifier.

TM-01-V1: In `test/browser-interaction.test.ts`, check the challenge against the verifier, rejection of wrong or expired state, duplicate codes and wrong routes, and which window consumes the popup response.

TM-01-T2: A refresh could switch accounts or restore a session after logout.

TM-01-C2: The client checks issuer, tenant, audience, timestamps and sign-in nonce in the direct HTTPS token response. On reload it matches the issuer and subject in a fresh response. It serializes refreshes so each uses the latest refresh token. Local sign-out clears the session and invalidates pending results.

TM-01-V2: In `test/browser.test.ts`, check that invalid claims leave no account, concurrent callbacks share one exchange, a reload uses the rotated token and a changed subject or late response leaves the app signed out.

TM-01-V3: In `test/browser.test.ts`, check the memory-only default, rejection of expired tokens during an outage and removal of a rejected saved grant.

Impact: The app could read or write data as a different user. Rating TBD.

Likelihood: Review which scripts run on the callback origin and whether the app keeps a session across reloads. Rating TBD.

Residual risk: TBD

## Mappings

Code: `src/browser.ts`, `src/browser/**`, `src/internal/oauth.ts`, `src/internal/claims.ts`, `src/internal/url.ts`

Tests: `test/browser*.test.ts`, `test/helpers.ts`, `vitest.config.ts`

## Review

Status: draft

Owner: TBD

Reviewed: TBD

Review by: TBD

Triggers: Changes to callback handling, ID token checks, account selection, session storage or logout.

Standards: RFC 7636 sections 4.1, 4.2 and 4.5 for PKCE. OpenID Connect Core 1.0 section 3.1.3.7 for ID tokens.

<!-- threatmap:start -->

## Visualization

```mermaid
flowchart LR
    n0["Browser app"]
    n1["Entra"]
    n0 -->|"Redirect or popup"| n1
    n1 -->|"Callback URL"| n0
    n0 -->|"HTTPS token request"| n1
    n2["Tab storage"]
    n0 -->|"sessionStorage"| n2
    n3["AzureClient"]
    n0 -->|"Explicit credential"| n3
```

<!-- threatmap:end -->
