# TM-06 Package and publishing

Summary: Build both entry points from a release tag and check the same tarball again before npm approval.

## Requirements

TM-06-R1: Keep the server credential chain out of `azurefetch/browser` and browser sign-in out of `azurefetch`.

TM-06-R2: Only stage a package if its version matches the tag and `main` contains the tagged commit. Leave publication to an authorized npm maintainer.

Context: The release workflow delegates version PRs and GitHub releases to a commit-pinned `visorian/public-workflows` job. Only this job receives the release App key. It creates a token scoped to this repository. The publish workflow starts when a release is published or someone dispatches it for an existing tag.

Observed behavior: The package exports ES modules and declarations for `.` and `./browser`. The build job checks out the tag, runs tests and packs the result. A separate job stages it on npm with provenance. The local `stage:npm` script can also stage a supplied tarball with the caller's npm credentials.

## Architecture

Asset: Public entry points, release tag, version, tarball and publication rights.

Zones: GitHub, separate build and staging runners, npm and package consumers.

| From               | To            | Channel                       | Authority                                     |
| ------------------ | ------------- | ----------------------------- | --------------------------------------------- |
| Release Please     | GitHub        | Release pull request and tag  | Release App token                             |
| GitHub             | Package build | Tag checkout                  | Read-only contents                            |
| Package build      | Staging job   | Actions artifact              | Artifact ID and build digests                 |
| Staging job        | npm           | Staged tarball and provenance | GitHub OIDC identity                          |
| Package maintainer | npm           | Staged release approval       | npm permissions and two-factor authentication |
| npm                | App           | Package install               | Published version and export map              |

## Threats and controls

TM-06-T1: A new import could include server credential code in the browser entry point.

TM-06-C1: `build.config.ts` defines separate entries for the root and browser clients. The root client loads default credentials on demand.

TM-06-V1: After `bun run build`, run `bun run test:edge-smoke`. It scans built modules for Node imports and exercises the root service clients without global `process` or `Buffer`. Run `bun run test:bundles` to check representative imports from both exports for server or browser code in the wrong bundle.

TM-06-T2: A different commit or tarball could reach npm under the intended version.

TM-06-C2: The build checks tag syntax, commit ancestry and the package version. It limits package files to `dist/`, `package.json`, `README.md` and `LICENSE`. The staging job downloads by artifact ID, checks the artifact digest, then verifies the tarball's SHA-256, entries, name and version before staging with scripts disabled.

TM-06-V2: Compare the release pull request, Release Please manifest, tag and `package.json` version. Before approving on npm, check the staged metadata and compare the SHA-256 of the downloaded tarball with the workflow summary. Check the trusted publisher and maintainer permissions in npm separately.

Impact: Consumers could install code with access to their app's credentials. Rating TBD.

Likelihood: Check who can change the tagged source, run staging and approve a release on npm. Rating TBD.

Residual risk: TBD

## Mappings

Code: `src/index.ts`, `src/browser.ts`, `src/types.ts`, `build.config.ts`, `package.json`, `.github/workflows/publish-npm.yml`, `.github/workflows/release-please.yml`, `README.md`, `bun.lock`, `tsconfig.json`, `release-please-config.json`, `.release-please-manifest.json`

Tests: `test/edge-runtime-smoke.ts`, `scripts/bundle-size.ts`, `scripts/tsconfig.json`

## Review

Status: draft

Owner: TBD

Reviewed: TBD

Review by: TBD

Triggers: Changes to exports, build entries, package files, release metadata, artifact verification, staging or npm permissions.

Standards: NIST SSDF 1.1 PS.2.1 for release integrity verification.

<!-- threatmap:start -->

## Visualization

```mermaid
flowchart LR
    n0["Release Please"]
    n1["GitHub"]
    n0 -->|"Release pull request and tag"| n1
    n2["Package build"]
    n1 -->|"Tag checkout"| n2
    n3["Staging job"]
    n2 -->|"Actions artifact"| n3
    n4["npm"]
    n3 -->|"Staged tarball and provenance"| n4
    n5["Package maintainer"]
    n5 -->|"Staged release approval"| n4
    n6["App"]
    n4 -->|"Package install"| n6
```

<!-- threatmap:end -->
