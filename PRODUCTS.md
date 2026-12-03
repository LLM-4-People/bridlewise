# Products and surfaces

Bridlewise is a local development harness. The [quickstart](https://llm-4-people.github.io/bridlewise/quickstart/)
shows how to run the developer preview from a source checkout. To explore the
cockpit first, open the [guided replay](https://llm-4-people.github.io/bridlewise/run-preview/).

<a name="product-repository--bridlewise"></a>

## Product repository

| Component | Location | What it does |
|---|---|---|
| Cockpit | [`src/cockpit/`](src/cockpit/) | Flow shows run events, Sweep shows activity over time, and Desk shows the context and tool settings for the next turn. Horizon shows status across these views. |
| Client data and state | [`src/data/`](src/data/), [`src/state/`](src/state/) | Connects the cockpit to the local server and keeps the interface up to date. |
| Server | [`server/`](server/) | Handles accounts, sessions, event streams and tool requests over loopback. |
| Engine | [`engine/`](engine/README.md) | Contains agents, providers, editing and verification. Its preflight receipt reports `harnessReady: false` while interactive capabilities await admission. |
| Guardian | [`engine/guardian/`](engine/guardian/README.md) | Applies Linux Landlock restrictions to a child process and its descendants. Build the native executable on Linux. |
| Shared contracts | [`shared/`](shared/) | Defines routes, types and request schemas used by the client and server. |
| Local services | [`scripts/sd.mjs`](scripts/sd.mjs) | Starts, stops and restarts the development services and reports their status. |
| Static files | [`public/`](public/) | Contains the app manifest, service worker and icons. |
| Documentation | [`docs/`](docs/) | Contains the guides and the Jekyll site published on GitHub Pages. |

The [cockpit rooms](src/cockpit/rooms/) open Switch, Custody, Instruments,
Settings and Editor.

<a name="development-floor--bridlewise-testing"></a>

## Development repository

The [development repository](https://github.com/LLM-4-People/bridlewise-testing)
holds the product and engine test suites in `tests/` and `engine/test/`,
benchmarks in `bench/`, and design and decision records in `docs/design/` and
`docs/decisions/`. The [promotion profile](https://github.com/LLM-4-People/bridlewise-testing/blob/main/promotion/main-to-product.json)
describes which development files the projection selects. For the contributor
workflow and current checks, see [Contributing](CONTRIBUTING.md).

<a name="not-shipped"></a>

## Preview releases

The [published prereleases](https://github.com/LLM-4-People/bridlewise/releases)
include source archives, built cockpit assets, an engine JavaScript bundle
and SHA-256 checksums. See the [shipping guide](docs/shipping.md#build-outputs)
for the build outputs and the [security policy](SECURITY.md) before choosing
a repository for a trial. The guided replay runs in the browser. Your own tasks run on your machine
with the provider you configure. Bridlewise does not offer a hosted account
or a managed execution service.

## Repository links

- [Product source, documentation and releases](https://github.com/LLM-4-People/bridlewise)
- [Development source, tests and decisions](https://github.com/LLM-4-People/bridlewise-testing)
