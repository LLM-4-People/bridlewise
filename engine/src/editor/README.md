# Editor

The model calls `edit(path, oldString, newString)` to change a file in its write set. For a partial edit, supply enough old text to identify the passage. The [tool handler](edit-tools.ts) resolves that text to a UTF-8 byte range and hashes the entire file it read. The [transactional editor](transactional-editor.ts) checks that hash against the current contents and refuses the edit if they differ.

Use `<all>` as the old string to replace a whole file. An empty old string creates a file at a missing path. The tool refuses an empty old string on an existing file. If an exact match occurs more than once, include surrounding text to identify the intended occurrence.

## What each file does

- `edit-feedback.ts` builds structured failure reports with the path, error type and retry guidance. Syntax failures include parser diagnostics.
- `edit-operations.ts` computes the new content and its expected hash for whole-file replacements, unified patches, insertions, deletions and range replacements.
- `edit-resolve.ts` locates the old text and returns byte offsets. It tries an exact match first. With recovery enabled, it then tries whitespace normalization, escape repair and fuzzy matching.
- `edit-tools.ts` defines the model-facing tool, handles creation and whole-file replacement, and sends resolved edits to the transactional editor.
- `monotone-complexity-guard-config.ts` provides defaults and validates overrides for the duplicate detector’s similarity threshold, minimum body size and minimum token count.
- `monotone-complexity-guard.ts` compares a proposed function body with other sources. It rejects a duplicate when the edited function’s estimated complexity stays the same or decreases.
- `syntax-validator.ts` selects a parser by file extension and returns syntax diagnostics. Its registry lets callers supply validators for additional extensions.
- `transactional-editor.ts` checks the write set and file hash, validates syntax when enabled, then writes atomically and verifies the result. If the written content has an unexpected hash, it attempts to restore the previous content and reports whether that succeeded.

## Where it lives and what consumes it

<!-- consumers:generated -->

The folder lives at `engine/src/editor/`.

- `edit-feedback.ts` is consumed by `engine/src/editor/transactional-editor.ts`.
- `edit-operations.ts` is consumed by `engine/src/editor/edit-resolve.ts`, `engine/src/editor/transactional-editor.ts`, `server/blocks/editor.ts`, `server/intelligence/auto-heal.ts`, `server/tools/tool-executor.ts`.
- `edit-resolve.ts` is consumed by `engine/src/editor/edit-tools.ts`, `server/blocks/editor.ts`, `server/tools/tool-executor.ts`.
- `edit-tools.ts` is consumed by `server/tools/tool-executor.ts`, `server/tools/tools-bridge.ts`.
- `monotone-complexity-guard-config.ts` is consumed by `engine/src/editor/monotone-complexity-guard.ts`.
- `monotone-complexity-guard.ts` is consumed by nothing yet.
- `syntax-validator.ts` is consumed by `engine/src/editor/edit-feedback.ts`, `engine/src/editor/edit-tools.ts`, `engine/src/editor/transactional-editor.ts`, `engine/src/quality-packs/typescript-pack.ts`.
- `transactional-editor.ts` is consumed by `engine/scripts/exp/exp444-benchmark.mjs`, `engine/src/editor/edit-tools.ts`, `engine/src/index.ts`, `engine/src/shared/exposure/registrations/editor.ts`.

<!-- /consumers:generated -->
