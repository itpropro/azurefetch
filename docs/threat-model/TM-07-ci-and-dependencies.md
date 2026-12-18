# TM-07 CI and dependency policy

Summary: Keep pull request checks separate from the jobs that publish reports and create releases.

## Requirements

TM-07-R1: Pull request checks must run without Azure credentials, release keys or publication rights. Limit each write permission to the job that needs it.

TM-07-R2: Review changes to build inputs, including grouped dependency updates and workflow pins.

Context: I check the event, checkout ref and permissions together. A pull request can change a workflow as well as the code it runs.

Observed behavior: CI checks the package and runs storage tests against Azurite. A separate job checks the pull request title. Coverage publishes on pushes to `main` or manual runs. Scorecard runs on `main` pushes, branch protection changes and a weekly schedule.

## Architecture

Asset: Build inputs, report artifacts, repository write access and release permissions.

Zones: Pull requests, hosted runners, local Azurite, GitHub services, OpenSSF and dependency update services.

| From                    | To               | Channel                          | Authority                                |
| ----------------------- | ---------------- | -------------------------------- | ---------------------------------------- |
| Pull request            | CI               | Actions checkout                 | Read-only contents                       |
| Pull request            | Threatmap review | Git history and model            | Read-only contents and target model      |
| CI                      | Azurite          | Local Blob and Table requests    | Development account                      |
| Coverage job            | GitHub Pages     | Coverage artifact and deployment | Deploy job with Pages and ID token write |
| Scorecard               | GitHub           | SARIF artifact and code scanning | Security events write                    |
| Scorecard               | OpenSSF          | Published results                | ID token write                           |
| GitHub                  | Release Please   | Push to main                     | Release App installation token           |
| Renovate and Dependabot | Pull request     | Dependency updates               | Bot access to propose changes            |

## Threats and controls

TM-07-T1: Code in a pull request could run with the authority to publish a report or create a release.

TM-07-C1: CI and title checks use read-only contents, disable persisted checkout credentials and install with `--frozen-lockfile --ignore-scripts`. The coverage report job hands an artifact to a separate Pages deploy job. Release Please uses a GitHub App token with write access to contents, issues and pull requests. TM-06 covers npm staging.

TM-07-V1: Compare the workflow triggers, job permissions and secret references in `.github/workflows/`. Check that only the release job uses the release App key and that CI starts the pinned Azurite image. Check the coverage artifact path and Scorecard's SARIF and OpenSSF destinations.

TM-07-V2: Check the Threatmap review on a pull request from this repository and one from a fork. Confirm read-only contents, a verified binary, the target branch's model and no package install, secret or pull request script execution. A successful run alone doesn't establish independent approval.

TM-07-T2: A grouped update could change a tool, action or dependency without the corresponding review.

TM-07-C2: Renovate schedules weekly updates with a seven-day minimum age by default. It groups minor and patch Bun dependencies and requests dashboard approval for majors. Workflow pins have a separate group. Dependabot handles security updates for Bun and Actions.

TM-07-V3: Compare the grouped diff against `renovate.json` and `.github/dependabot.yml`. Check the age exceptions for digest pins, Git refs, runners and `@visorian/code-standards`. Compare action SHAs, the Bun version in workflows and `package.json`, and the resolved versions in `bun.lock`. Check the Bun and Azurite results for that revision.

Impact: A change could alter the package build, publish unintended files or create a release. Rating TBD.

Likelihood: Check which events run changed code, which jobs can write and which updates bypass the default waiting period. Rating TBD.

Residual risk: TBD

## Mappings

Code: `.github/**`, `renovate.json`, `bun.lock`, `lefthook.yml`, `commitlint.config.ts`, `oxlint.config.ts`, `oxfmt.config.ts`, `SECURITY.md`, `package.json`

Tests: `vitest.config.ts`, `test/helpers.ts`

## Review

Status: draft

Owner: TBD

Reviewed: TBD

Review by: TBD

Triggers: Changes to workflow events, permissions, service containers, report destinations, release automation, review policy, workflow pins or dependency rules.

Standards: NIST SSDF 1.1 PO.5.1 for separate environments and PW.4.4 for third-party components.

<!-- threatmap:start -->

## Visualization

```mermaid
flowchart LR
    n0["Pull request"]
    n1["CI"]
    n0 -->|"Actions checkout"| n1
    n2["Threatmap review"]
    n0 -->|"Git history and model"| n2
    n3["Azurite"]
    n1 -->|"Local Blob and Table requests"| n3
    n4["Coverage job"]
    n5["GitHub Pages"]
    n4 -->|"Coverage artifact and deployment"| n5
    n6["Scorecard"]
    n7["GitHub"]
    n6 -->|"SARIF artifact and code scanning"| n7
    n8["OpenSSF"]
    n6 -->|"Published results"| n8
    n9["Release Please"]
    n7 -->|"Push to main"| n9
    n10["Renovate and Dependabot"]
    n10 -->|"Dependency updates"| n0
```

<!-- threatmap:end -->
