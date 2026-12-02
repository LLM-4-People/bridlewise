---
layout: default
title: Refusal reference
description: Look up a model provider setup refusal, its cause, and the action that clears it.
permalink: /refusals/
search_content: true
---

# Refusal reference

Use the code to find the action to take. This first section covers model provider setup. Preflight, configuration loading, and tool execution have additional refusal families.

## Model provider setup

The server checks the saved providers for the signed-in account before sending a request to a model. The table shows four reproduced results from `resolveProviderCredential` in `server/llm/providers.ts`. The provider named `example` and the model names are fixture values. Substitute your own provider and model.

<!-- BEGIN GENERATED: provider setup refusals -->

| Code | Trigger | Resolver message and remedy |
|---|---|---|
| `provider_not_configured` | The account has no saved provider. | No model provider is saved for this account, so there is nothing to send this run to. Open Settings and add a model provider: a name for it, the address of its API, your API key, and at least one model name it serves. |
| `model_not_chosen` | The run has no selected model and the account has no default. | No model was chosen for this run and no default model is saved. Pick a model for this conversation, or set a default one in Settings. |
| `model_not_configured` | The selected model is absent from all saved providers. | The model "other-model" is not served by any provider you have saved. Either pick a model one of your providers serves, or add "other-model" to a provider. Open Settings and add a model provider: a name for it, the address of its API, your API key, and at least one model name it serves. |
| `provider_key_missing` | The selected model belongs to a provider with no saved key. | The provider "example" has no API key saved, so its requests would be rejected before they reached the model. Open Settings and give "example" its API key. |

<!-- END GENERATED: provider setup refusals -->

Each entry is a `ProviderNotConfiguredError` from `server/kernel/errors.ts`. Its `code` and `message` are the strings shown above. All four carry numeric `statusCode: 428` and boolean `retryable: false`. For an empty account, the run-start HTTP route returns status `200` and puts the refusal in `refusal.code`, `refusal.message`, and `refusal.status` in the response body. A `428` there means the user must finish setup. Repeating the request with the same settings leaves the refusal in place.

### Reproduce or contribute a case

Follow the [development contributor guide](https://bridlewise.llm4people.dev/floor/help/) for the development repository. With dependencies installed, run the provider cases from its root. They use in-memory provider settings and require no API key or model call.

```bash
npm run test:raw -- tests/unit/models-route.test.ts -t 'provider refusal reference'
```

The empty-account HTTP response is covered in `tests/prevention/model-selection-reaches-provider.test.ts`. To document another provider setup case, add its trigger and input to the named provider reference test. Run the same command with `--update` to regenerate the table, review the Markdown diff, then run the command again to check it. Each row uses the message and remedy thrown by the resolver.

See the [CLI reference](cli.md) for command-line diagnostics.
