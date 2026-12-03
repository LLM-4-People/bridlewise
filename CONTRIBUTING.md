# Contributing to Bridlewise

Thank you for looking at the machinery. Bridlewise is an experimental, pre-1.0 project. Contributions are welcome, but the bar for evidence is high and the product is explicitly not production-ready.

> [!WARNING]
> Do not use Bridlewise on sensitive, proprietary, regulated, or production codebases. Run it against disposable copies. Never include real credentials, private source, or personal data in an issue, test fixture, screenshot, or pull request.

## Where to open your pull request

The preview publishes a curated copy of the engine, server, cockpit and shared documentation. To change any of those, follow [Your first contribution on the development floor][development-guide] to fork the development repository and open your pull request there.

For a change specific to this preview, such as its [Pages home page](docs/index.md), fork this repository and open your pull request against its `main` branch.

[development-guide]: https://github.com/LLM-4-People/bridlewise-testing/blob/main/CONTRIBUTING.md#your-first-contribution

The preview and development repository names and the shared workflow commit are maintained in
[`.github/repository-coordinates.json`](.github/repository-coordinates.json). After a coordinated
rename or pin update, run `node scripts/repository-coordinates.mjs --write` and review the
generated workflow calls, Pages settings and package metadata. Run the same command with
`--check` to check for drift. The public test suite also checks these files. Optional
`previewSite` and `developmentSite` URLs select a custom HTTPS origin and base path for each site.

## Set up the preview locally

Requirements: Linux (Landlock is Linux-only), Node `>=24.18.0 <25.0.0`, npm, Git, and optionally a C compiler for the guardian.

Run these commands from the root of your local preview checkout.

```bash
npm ci
npm --prefix engine ci
chmod 600 engine/bridlewise.config.json
node scripts/sd.mjs start
```

Open <http://127.0.0.1:5173/>. The first account created owns the local harness. The API health endpoint is <http://127.0.0.1:5174/api/health>.

If the self-protection config mode is rejected, run `chmod 600 engine/bridlewise.config.json` again. Git does not preserve that mode.

## Before you open a pull request

Run the checks that apply to your change:

```bash
npm run typecheck
npm --prefix engine run typecheck
npm run check:secrets
npm run build
npm --prefix engine run build:bundle
```

For guardian changes:

```bash
make -C engine/guardian all
make -C engine/guardian test
```

The full test and verification suites live in the testing repository. If your change affects a suite there, link the corresponding run or explain why it could not be run.

### Check your writing

Use Node 24 and fetch the public product remote’s `main` branch. If you
already have a clean development checkout at the selected policy commit with
its dependencies installed, set `BRIDLEWISE_WRITING_FLOOR` to that checkout.

Otherwise, run this command from the product root:

```bash
npm run setup:writing
```

Setup selects the policy from the fetched product remote’s `main` branch. It
prepares a separate checkout under `$XDG_CACHE_HOME/bridlewise/writing` (or
`~/.cache/bridlewise/writing`) and installs the locked dependencies once, with
install scripts and optional packages disabled and engine development packages
omitted. Later setup calls verify and reuse that installation without fetching
or installing. Ordinary writing checks do neither, so they work offline after
setup. Keep the cache outside `/tmp`.

Setup never resets or installs into an existing user checkout. To verify and
reuse one, use `npm run setup:writing -- --floor /path/to/checkout`; continue
passing `--floor` to checks, or set `BRIDLEWISE_WRITING_FLOOR`. The existing
`../bridlewise-public-testing` default remains available when no managed cache
exists. A failed setup leaves its incomplete checkout and reports its path;
resolve the failure before choosing a fresh cache location. An incomplete or
edited cache is refused rather than overwritten.

Run `npm run check:writing` to check committed changes since the common ancestor
with the product remote’s main branch, along with staged edits. In a fork, fetch
the public product’s `main` branch through an upstream remote first, or use an
explicit range. Use `npm run check:writing -- --range BASE..HEAD` for committed
changes or `npm run check:writing -- --staged` for staged edits. Diagnostics
identify the source line and rule. The required **Build and verify** job runs
the same checker.

Run `npm run --silent check:writing -- --audit` to review the whole committed
product tree. The checker prints JSON with the path, line and rule for each
finding. Existing findings appear in the report and the audit exits successfully.


## What makes a good change

- Fix the cause, not the symptom. Do not add retries, silent fallbacks, or special cases to hide a failure.
- Keep one owner per fact or behavior. Reuse the canonical implementation instead of adding a parallel one.
- Validate at trust boundaries. Handle invalid input, failure paths, and cancellation.
- Preserve the governed-tool posture: typed refusals, explicit blockers, no silent success.
- Add a regression test when fixing a reproduced bug. If a test is impossible, say so explicitly.
- Keep documentation and examples consistent with the code.

## Commit and pull request style

- Use conventional subject prefixes: `feat:`, `fix:`, `docs:`, `test:`, `ci:`, `refactor:`, `chore:`.
- Keep each commit cohesive and explain the *why* in the body when it is not obvious.
- One logical change per pull request.
- Describe what changed, how it was verified, and any residual risk.
- Do not include generated build output, databases, logs, or secrets.
- By submitting a contribution, you agree that it is licensed under AGPL-3.0-only.

## AI-assisted contributions

AI-assisted work is welcome. You remain responsible for the result. Disclose material AI assistance in the pull request, verify every claim yourself, and do not paste unreviewed generated code into security-sensitive paths.

## Review and merge

Maintainers review for correctness, evidence, scope, and consistency with the project's design principles. A passing CI run is necessary but not sufficient. The project may decline changes that make the preview look more complete than it is.

## Code of conduct

Participation is covered by [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).
