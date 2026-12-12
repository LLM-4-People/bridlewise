import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";

import { checkDocsLinks } from "../../scripts/check-docs-links.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const read = (path) => readFileSync(join(ROOT, path), "utf8");

test("the safety expectation is impossible to miss", () => {
  const readme = read("README.md");
  assert.match(readme, /developer preview/i);
  assert.match(readme, /not production-ready/i);
  assert.match(readme, /sensitive/i);
  assert.match(readme, /AGPL-3\.0/);
});

test("The primary demo link and embedded run follow the same Pages mount", () => {
  const layout = read("docs/_layouts/default.html");
  const home = read("docs/index.md");
  const nav = layout.match(/<nav\b[^>]*id="site-nav"[^>]*>([\s\S]*?)<\/nav>/u)?.[1];
  const demo = "{{ site.data.guided_demo.path | relative_url }}";
  assert.ok(nav?.includes(`href="${demo}"`), "Keep the guided demo in primary navigation");
  assert.ok(home.includes(`src="${demo}?view=embedded"`));
  assert.ok(home.includes(`href="${demo}"`), "Offer the full page outside the embedded view");
  assert.ok(home.includes("{{ '/quickstart/' | relative_url }}#setup-options"));
  assert.match(read("docs/_layouts/setup.html"), /id="setup-options"/u);
});

test("Both examples share page metadata and navigation after the skip link", () => {
  const meta = read("docs/_includes/example-meta.html");
  const nav = read("docs/_includes/example-nav.html");
  assert.ok(meta.includes("{% include page-title.html page=page %}"));
  assert.ok(meta.includes("<title>{{ example_title | escape }} · {{ site.title | escape }}</title>"));
  assert.ok(meta.includes('property="og:title" content="{{ example_title | escape }}"'));
  assert.ok(meta.includes('property="og:description" content="{{ page.description | escape }}"'));
  assert.ok(meta.includes('name="description" content="{{ page.description | escape }}"'));
  assert.ok(meta.includes('property="og:image" content="{{ page.image | absolute_url }}"'));
  assert.ok(nav.includes(`href="{{ '/' | relative_url }}"`));
  assert.ok(nav.includes('href="{{ site.data.guided_demo.path | relative_url }}">Try the demo</a>'));
  for (const example of ["policy-lab", "run"]) {
    const page = read(`docs/${example}/index.html`);
    assert.ok(page.includes("{% include example-meta.html %}"));
    assert.match(page, /<body[^>]*>\s*<a class="skip-link"[\s\S]*?\{% include example-nav\.html %\}/u);
    assert.ok(nav.includes(`href="{{ '/${example}/' | relative_url }}"`));
    assert.ok(nav.includes(`{% if page.url == '/${example}/' %}aria-current="page"{% endif %}`));
  }
});

test("The policy lab links the edit guide to the controls", () => {
  const lab = read("docs/policy-lab/index.html");
  const guide = lab.match(/<p class="lede">([\s\S]*?)<\/p>/u)?.[1];
  assert.ok(guide);
  const links = [...guide.matchAll(/<a href="#([^"]+)">([^<]+)<\/a>/gu)];
  assert.deepEqual(links.map(([, id]) => id), ["audit-switch", "mutation-switch", "try-edit"]);
  const buttons = [...lab.matchAll(/<button\b([^>]*)>[\s\S]*?<\/button>/gu)];
  for (const [, id, label] of links) {
    const control = buttons.find(([, attributes]) => attributes.includes(`id="${id}"`));
    assert.ok(control?.[0].includes(label), `The guide must name the control at #${id}`);
  }
});

function policyLab() {
  // Expose the page's private receipt functions only in this isolated test.
  const source = read("docs/policy-lab/policy-lab.js").replace(/\}\)\(\);\s*$/u,
    "return { buildReceipt, receiptView, compareReceipts, state, FLOOR_RULES }; })();");
  return runInNewContext(source, { TextEncoder, document: { readyState: "loading", addEventListener() {} } });
}

test("The receipt follows the gate model and highlights the actual changed lines", () => {
  const { buildReceipt, compareReceipts, state, FLOOR_RULES } = policyLab();
  const initial = buildReceipt();
  assert.equal(initial.receipt.floor.rules, Object.keys(FLOOR_RULES).length);
  assert.equal(initial.text, JSON.stringify(initial.receipt, null, 2));
  assert.equal(initial.lines.map(line => line.text).join("\n"), initial.text);
  state.caps.durableAudit = true;
  const next = buildReceipt();
  const changes = compareReceipts(initial, next);
  assert.deepEqual(Array.from(changes, change => change.label), [
    "stage", "durableAudit.decision", "durableAudit.refusalCode", "counts.allowed", "counts.denied", "receiptHash",
  ]);
  for (const change of changes) {
    assert.equal(next.text.split("\n")[change.index], change.newText);
  }
  state.caps.durableAudit = false;
  assert.equal(buildReceipt().text, initial.text);
});

test("New receipt fields retain their JSON types and distinct paths", () => {
  const { receiptView, compareReceipts } = policyLab();
  const before = { "a/b": true, a: { b: false }, nested: [null, {}, [], { note: 'a "quote"\nand a slash /' }] };
  const after = { ...before, "a/b": false, nested: [null, {}, [], { note: null }], extra: [] };
  const first = receiptView(before);
  const next = receiptView(after);
  assert.equal(first.lines.map(line => line.text).join("\n"), JSON.stringify(before, null, 2));
  assert.equal(compareReceipts(first, receiptView(JSON.parse(first.text))).length, 0);
  const changes = compareReceipts(first, next);
  assert.deepEqual(Array.from(changes, change => change.label), ['["a/b"]', "nested[3].note", "extra"]);
  assert.deepEqual(Array.from(next.lines[changes[1].index].path), ["nested", 3, "note"]);
  assert.equal(changes[2].oldText, null);
  const removed = compareReceipts(next, first).at(-1);
  assert.equal(removed.label, "extra");
  assert.equal(removed.index, -1);
  assert.equal(removed.newText, null);
});

test("The offline timeline and the downloadable record use the same data", () => {
  const source = read("docs/_data/run_record.json");
  const record = JSON.parse(source);
  assert.ok(record.schema && record.beats.length);
  assert.doesNotMatch(source, /Captured before dispatch.*\d+ words/u);

  const page = read("docs/run/index.html");
  assert.match(page, /^run_record: true$/mu);
  assert.match(page, /^title: Run record$/mu);
  const title = read("docs/_includes/page-title.html");
  assert.ok(title.includes("if include.page.run_record"));
  assert.ok(title.includes("Run {{ site.data.run_record.run.id }} · {{ site.data.run_record.run.title }}"));
  assert.ok(title.includes("{{ include.page.title }}"));
  const search = read("docs/search.html");
  assert.match(search, /^permalink: \/search\.json$/mu);
  assert.ok(search.includes("{% include page-title.html page=p %}"));
  assert.ok(search.includes('"title":{{ search_title | jsonify }}'));

  assert.ok(page.includes("{% assign record = site.data.run_record %}"));
  assert.ok(page.includes('<div hidden id="run-record">{{ record | jsonify | escape }}</div>'));
  assert.ok(page.includes("{{ record.schema | escape }}"));
  assert.ok(page.includes("{{ record.beats.size }}"));
  assert.match(page, /<a href="run-record\.json" download>Download/u);
  const download = read("docs/run/run-record.html");
  assert.match(download, /^permalink: \/run\/run-record\.json$/mu);
  assert.ok(download.trimEnd().endsWith("{{ site.data.run_record | jsonify }}"));

  const script = read("docs/run/run-demo.js");
  assert.ok(script.includes('JSON.parse(document.getElementById("run-record").textContent)'));
  assert.ok(!script.includes(record.schema));
  assert.doesNotMatch(script, /\bfetch\s*\(/u);
});

test("The run viewer rejects missing beats before rendering and escapes counts in markup", () => {
  const script = read("docs/run/run-demo.js");
  for (const beats of [[], { length: 2 }]) {
    const list = {};
    const record = { textContent: JSON.stringify({ beats }) };
    const errors = [];
    runInNewContext(script, {
      window: { matchMedia: () => ({}) },
      document: {
        getElementById: id => ({ "run-record": record, "beat-list": list })[id],
        querySelector: () => null,
      },
      console: { error: (_, error) => errors.push(error.message) },
    });
    assert.deepEqual(errors, ["The run record needs a nonempty array of beats."]);
    assert.match(list.innerHTML, /could not be rendered/u);
  }
  for (const count of ["pad(RECORD.beats.length, 2)", "pad(refusals, 2)", "pad(redactions, 2)", "effect.additions", "effect.deletions"]) {
    assert.ok(script.includes(`escapeHtml(${count})`), `Escape ${count} before inserting it into markup`);
  }
});

test("the shipped surfaces are documented", () => {
  for (const path of [
    "docs/cli.md",
    "docs/testing.md",
    "docs/extending.md",
    "docs/quickstart.md",
    "docs/architecture.md",
    "docs/security.md",
  ]) {
    assert.ok(read(path).length > 500, `${path} must contain real documentation`);
  }
});

test("the CLI reference names every top-level command and the harness verbs", () => {
  const cli = read("docs/cli.md");
  for (const token of ["preflight", "quality", "harness", "check", "new-module", "sync", "timeline", "metrics"]) {
    assert.ok(cli.includes(token), `docs/cli.md must mention ${token}`);
  }
});

test("the licence and community files exist", () => {
  assert.match(read("LICENSE"), /GNU AFFERO GENERAL PUBLIC LICENSE/);
  for (const path of ["SECURITY.md", "CONTRIBUTING.md", "CODE_OF_CONDUCT.md", "SUPPORT.md"]) {
    assert.ok(read(path).length > 200, `${path} must be substantive`);
  }
});

test("the docs link checker refuses an anchor no heading owns", () => {
  // The guard used to strip `#…` before checking the file, so a link to a
  // section that did not exist passed on the file's existence alone. This
  // plant names a real guide and a section it does not have.
  const root = mkdtempSync(join(tmpdir(), "bridlewise-docs-links-"));
  try {
    writeFileSync(join(root, "MERGE-GUIDE.md"), "# Merge and promotion guide\n\n## Real section\n");
    writeFileSync(
      join(root, "page.md"),
      "[good](MERGE-GUIDE.md#real-section) [bad](MERGE-GUIDE.md#no-such-section)\n",
    );
    const { missing } = checkDocsLinks({ root, files: ["page.md", "MERGE-GUIDE.md"] });
    assert.equal(missing.length, 1, `expected exactly the planted anchor to fail, got ${JSON.stringify(missing)}`);
    assert.match(missing[0], /MERGE-GUIDE\.md#no-such-section/u);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("Guide links to product source follow the repository root and survive a rename only when updated", (t) => {
  const root = mkdtempSync(join(tmpdir(), "bridlewise-guide-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const guide = "docs/testing.md";
  mkdirSync(join(root, "docs"));
  writeFileSync(join(root, "current.md"), "# Run locally\n");
  writeFileSync(join(root, guide), [
    "[Current file]({{ site.repository_url }}/blob/main/current.md#run-locally)",
    "[Old name]({{site.repository_url}}/blob/main/old.md)",
    "[Old heading]({{ site.repository_url }}/blob/HEAD/current.md#obsolete)",
    "[Test directory]({{ site.repository_url }}/tree/main/docs)",
    "[Wrong kind]({{ site.repository_url }}/blob/main/docs)",
    "[Other repository]({{ site.testing_url }}/blob/main/development.md)",
    "[Historical revision]({{ site.repository_url }}/blob/v1/old.md)",
  ].join("\n"));
  const { missing } = checkDocsLinks({ root, files: [guide] });
  assert.equal(missing.length, 3, JSON.stringify(missing));
  assert.match(missing[0], /old\.md.*missing target/u);
  assert.match(missing[1], /obsolete.*no heading/u);
  assert.match(missing[2], /docs.*expected a file/u);
});
