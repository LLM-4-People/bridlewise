---
layout: default
title: Shipping and releases
description: What the build produces, how to verify it, and what a preview release contains.
permalink: /shipping/
---

# Shipping and releases

> [!WARNING]
> Every release is a developer preview. Do not deploy it for a team, expose it beyond loopback, or point it at a sensitive codebase.

## Build outputs

| Output | Command | Path | Purpose |
|---|---|---|---|
| Cockpit | `npm run build` | `dist/client/` | Static SPA bundle |
| Engine bundle | `npm --prefix engine run build:bundle` | `engine/dist/bundle.js` | Guardian payload and engine entry |
| Guardian | `make -C engine/guardian all` | `engine/guardian/build/harness-landlock-guardian` | Linux Landlock confinement |
| Process supervisor | `make -C engine/guardian test_process_supervisor` | `engine/guardian/build/` | Long-task supervision |

The build output is not committed. The source archive is the release artifact; `engine/dist/bundle.js` and `dist/client` are attached separately so they can be verified without a rebuild.

## Verify before shipping

```bash
npm ci
npm --prefix engine ci
chmod 600 engine/bridlewise.config.json
npm run typecheck
npm --prefix engine run typecheck
npm run check:secrets
npm run test:public
npm run build
npm --prefix engine run build:bundle
make -C engine/guardian all
make -C engine/guardian test
```

Or:

```bash
make check
make build
make guardian
```

The `release.yml` workflow repeats this gate on a `v*` tag, then publishes:

- The `bridlewise-<tag>-source.tar.gz` archive contains the tracked source tree.
- The `bridlewise-<tag>-cockpit.tar.gz` archive contains the built static cockpit.
- The `bridlewise-<tag>-engine-bundle.js` file contains the esbuild bundle.
- The `bridlewise-<tag>-sbom-web.spdx.json` file contains the SPDX SBOM for the root package.
- The `bridlewise-<tag>-sbom-engine.spdx.json` file contains the SPDX SBOM for the engine package.
- The `bridlewise-<tag>-promotion-receipt.json` file contains the gate receipt.
- The `SHA256SUMS` file lists checksums for all assets.

From `v0.0.2-preview`, the workflow also attests the release assets with
`actions/attest`. The attestation is a GitHub-hosted build-provenance record,
not an OS package signature. Verify an asset with:

```bash
gh attestation verify bridlewise-v0.0.3-preview-source.tar.gz \
  --repo LLM-4-People/bridlewise
sha256sum -c SHA256SUMS --ignore-missing
```

A release is not a production endorsement. The notes must repeat the developer-preview warning.

## Install from a checkout

```bash
npm ci
npm --prefix engine ci
chmod 600 engine/bridlewise.config.json
node scripts/sd.mjs start
```

Open <http://127.0.0.1:5173/>. Create the first account; it owns the local harness. Add a provider in Settings before starting a chat run.

## Link the CLI

```bash
npm link
bridlewise --help
bridlewise preflight
```

The launcher runs the TypeScript CLI with Node 24's type stripping. There is no separate CLI build.

## What is not shipped

- The private development history and tags.
- The private evidence corpus, frozen records, and internal trackers.
- The full test corpus and its 4.1 GB fixture root.
- A hosted demo or a production reverse proxy.
- Provider credentials, database keys, or local state.

## Rollback

To restore an earlier source version, check out the tag for a release you have verified. Reinstall its dependencies and rebuild before running it. The published tags are protected against deletion. Maintainers can publish a correction under a new tag. Before upgrading, back up the key home and SQLite databases and verify that both can be restored.
