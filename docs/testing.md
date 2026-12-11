---
layout: default
title: Testing
description: Run the public tests, check a contribution and find the development suites.
permalink: /testing/
---

# Testing

Test this developer preview on a disposable copy of a project. Keep sensitive and production code out of the checkout. The public tests run without a model provider or a private test corpus.

## Two layers

Use the [product repository]({{ site.repository_url }}) to check the preview you downloaded. To change shared code or run the full engine, web or browser suites, use the [development repository]({{ site.testing_url }}). Each repository has its own package scripts.

## Public smoke tests

From the product root, use Node.js 24.18 or later in the 24 series. Install both sets of dependencies. The memory test loads the server and the engine.

```bash
npm ci
npm --prefix engine ci
chmod 600 engine/bridlewise.config.json
npm run test:public
```

To check just the memory change, run a single file from the same directory.

```bash
node --test tests/public/memory-recall.test.mjs
```

The test saves two memories for one account and a closer text match for another. It checks which entry ranks first, how the result limit applies and whether the other account’s entry stays out of the results.

## Development-floor setup

Follow the [development setup instructions]({{ site.testing_url }}/blob/main/docs/testing.md#development-floor-setup) in a separate checkout. They cover the native guardian, engine bundle, browser, corpus subset and performance profile. Each suite lists the prerequisites it uses.

## Commands

For a product pull request, fetch the product repository’s `main` branch first. Run the following commands from the product root after installing dependencies.

```bash
npm run setup:writing
npm run verify
```

The first command prepares the pinned writing checker. Later runs reuse the installation. See [how to check your writing]({{ site.repository_url }}/blob/main/CONTRIBUTING.md#check-your-writing) for offline use and forks.

The [verification script]({{ site.repository_url }}/blob/main/package.json) checks changed writing, typechecks the client and server, scans for secrets, runs the public tests and builds the cockpit. For documentation changes, run `npm run docs:links` to check local links and headings.

### Root web suite

Use the [web test commands]({{ site.testing_url }}/blob/main/docs/testing.md#root-web-suite) in the development checkout for component, integration and browser tests.

### Engine suite

For the product engine, run these from the product root.

```bash
npm --prefix engine run typecheck
npm --prefix engine run build:bundle
```

The [engine test commands]({{ site.testing_url }}/blob/main/docs/testing.md#engine-suite) run in the development checkout. Choose the suite that covers your change. Live provider tests require explicit setup.

### Guardian

On Linux with a C compiler and Make, run these from the product root.

```bash
make -C engine/guardian all
make -C engine/guardian test
```

If the runner skips a check because Landlock is unavailable, report which check it skipped. See the [guardian build targets]({{ site.repository_url }}/blob/main/engine/guardian/Makefile).

## Test map

The [public test directory]({{ site.repository_url }}/tree/main/tests/public) contains runnable examples.

| Test | What it checks |
|---|---|
| [Command line]({{ site.repository_url }}/blob/main/tests/public/cli.test.mjs) | Help, version, missing commands and the capabilities denied by preflight |
| [Memory recall]({{ site.repository_url }}/blob/main/tests/public/memory-recall.test.mjs) | Search ranking, account boundaries and empty queries |
| [Secret scan]({{ site.repository_url }}/blob/main/tests/public/check-secrets.test.mjs) | Detection of sensitive values and private paths without printing them |
| [Documentation]({{ site.repository_url }}/blob/main/tests/public/docs.test.mjs) | Safety warnings, required guides, source links and heading anchors |
| [Repository settings]({{ site.repository_url }}/blob/main/tests/public/repository-coordinates.test.mjs) | Repository renames, documentation sync and writing checker setup |

## Adding a test

For a product regression, put a focused `*.test.mjs` file in `tests/public/` and use Node’s built-in test runner. Show that the old behavior fails the assertion. Make the same test pass with the fix, then run the public suite. Use disposable data and clean it up when the test ends.

For shared code, follow the [development test map]({{ site.testing_url }}/blob/main/docs/testing.md#test-map) and [test guidelines]({{ site.testing_url }}/blob/main/docs/testing.md#adding-a-test). Link the relevant results in your pull request.

## CI

The [product workflow]({{ site.repository_url }}/blob/main/.github/workflows/ci.yml) also checks the engine, builds its bundle and tests the guardian. The [documentation workflow]({{ site.repository_url }}/blob/main/.github/workflows/docs-links.yml) compares shared pages with their development sources and renders the site on pull requests.

For a development change, inspect the [checks on the development repository]({{ site.testing_url }}/actions). Open the run for your commit and check which jobs finished, failed or skipped.

## Flakiness

Keep the first failing result. Record the test, commit, command and conditions, then reproduce the failure before changing the cause. Remove credentials, private paths and project content from any report.

## What is not covered

The public suite leaves provider compatibility, platform support and isolation between mutually untrusted users for separate evaluation. Read [Security and limits](security.md) before trying the preview.
