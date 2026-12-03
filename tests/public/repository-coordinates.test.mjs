import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { declarationPath, projectRepositoryFiles, readRepositoryCoordinates, repositoryCoordinates } from "../../scripts/repository-coordinates.mjs";

const root = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const declaration = JSON.parse(readFileSync(join(root, declarationPath), "utf8"));
const current = readRepositoryCoordinates(root);

test("published repository links and reusable workflow calls match their declaration", () => {
  assert.deepEqual([...projectRepositoryFiles(root, current).keys()], [], "Run node scripts/repository-coordinates.mjs --write to update the listed files");
});

test("a coordinated name change retargets each role while retaining the workflow commit", () => {
  const changed = repositoryCoordinates({ ...declaration, preview: declaration.preview + "-archive", development: declaration.preview });
  const outputs = projectRepositoryFiles(root, changed);
  assert.ok(outputs.get("CONTRIBUTING.md").split("\n").includes("[development-guide]: " + changed.development.url + "/blob/main/CONTRIBUTING.md#your-first-contribution"));
  const workflow = name => outputs.get(".github/workflows/" + name + ".yml");
  for (const [caller, target] of [
    ["promotion-check", "promotion-gate"], ["release", "promotion-gate"], ["workflow-failure-issue", "reusable-workflow-failure"],
  ]) {
    assert.ok(workflow(caller).includes(`uses: ${changed.development.fullName}/.github/workflows/${target}.yml@${current.workflowCommit}`));
    if (target === "promotion-gate") assert.ok(workflow(caller).includes("testing_sha: " + current.workflowCommit));
  }
  assert.ok(workflow("docs-links").includes("repository: " + changed.development.fullName));
  const config = outputs.get("docs/_config.yml");
  assert.ok(config.includes("baseurl: " + JSON.stringify(changed.preview.basePath)));
  assert.ok(config.split("\n").includes("repository: " + JSON.stringify(changed.preview.fullName)));
  assert.ok(config.split("\n").includes("product_repository: " + JSON.stringify(changed.preview.fullName)));
  assert.ok(config.includes("testing_url: " + JSON.stringify(changed.development.url)));
  for (const path of ["package.json", "engine/package.json"]) {
    const pkg = JSON.parse(outputs.get(path));
    assert.equal(pkg.repository.url, changed.preview.url + ".git");
    assert.equal(pkg.bugs.url, changed.preview.url + "/issues");
    assert.equal(pkg.homepage, changed.preview.site + "/");
  }
  assert.ok(outputs.get(".github/ISSUE_TEMPLATE/config.yml").includes(changed.preview.url + "/discussions"));
  assert.ok(outputs.get("docs/llms.txt").includes(changed.preview.site + "/run/"));
  assert.ok(outputs.get("docs/llms.txt").includes("- Development floor: " + changed.development.url));
  assert.ok(outputs.get("CITATION.cff").includes(changed.preview.url));
  assert.ok(outputs.get("docs/.well-known/security.txt").includes(changed.preview.site + "/.well-known/security.txt"));
});

test("a shared workflow must remain pinned and the repositories must remain distinct", () => {
  assert.throws(() => repositoryCoordinates({ ...declaration, workflowCommit: "main" }), /full commit SHA/u);
  assert.throws(() => repositoryCoordinates({ ...declaration, preview: declaration.development }), /distinct/u);
});

test("the writer updates stale files and converges without changing caller-owned metadata", t => {
  const directory = mkdtempSync(join(tmpdir(), "preview-coordinates-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const projected = repositoryCoordinates({ ...declaration, preview: "historical-preview", development: "product",
    previewSite: "https://preview.example.invalid/releases/", developmentSite: "https://product.example.invalid/" });
  const expected = projectRepositoryFiles(root, projected);
  for (const path of expected.keys()) {
    mkdirSync(dirname(join(directory, path)), { recursive: true });
    writeFileSync(join(directory, path), readFileSync(join(root, path)));
  }
  const pkgPath = join(directory, "package.json");
  const pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
  pkg.description = "Contributor-authored fixture metadata";
  writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + "\n");
  assert.ok(projectRepositoryFiles(directory, projected, { write: true }).has("package.json"));
  assert.equal(JSON.parse(readFileSync(pkgPath, "utf8")).description, pkg.description);
  assert.ok(readFileSync(join(directory, "docs/_config.yml"), "utf8").includes('baseurl: "/releases"'));
  assert.equal(projected.development.site, "https://product.example.invalid");
  assert.deepEqual([...projectRepositoryFiles(directory, projected).keys()], []);

  const caller = ".github/workflows/promotion-check.yml";
  const workflow = readFileSync(join(directory, caller), "utf8");
  const edited = workflow.replace(projected.development.fullName, "wrong-owner/wrong-repo")
    .replace(projected.workflowCommit, projected.workflowCommit + " # keep this workflow comment");
  writeFileSync(join(directory, caller), edited);
  const repair = projectRepositoryFiles(directory, projected);
  assert.deepEqual([...repair.keys()], [caller]);
  assert.ok(repair.get(caller).includes(projected.workflowCommit + " # keep this workflow comment"));
  const call = workflow.split("\n").find(line => line.startsWith("    uses:"));
  assert.ok(call);
  for (const replacement of ["", call + "\n" + call]) {
    writeFileSync(join(directory, caller), workflow.replace(call, replacement));
    assert.throws(() => projectRepositoryFiles(directory, projected), /Expected one .*uses field/u);
  }
  writeFileSync(join(directory, caller), workflow);
  const guide = "docs/llms.txt";
  writeFileSync(join(directory, guide), readFileSync(join(root, guide)));
  assert.deepEqual([...projectRepositoryFiles(directory, projected).keys()], [guide]);
});

function projectionFixture(t) {
  const directory = mkdtempSync(join(tmpdir(), "bridlewise-floor-links-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const product = join(directory, "preview");
  const floor = join(directory, "development");
  function write(base, file, text) {
    mkdirSync(dirname(join(base, file)), { recursive: true });
    writeFileSync(join(base, file), text);
  }
  write(product, declarationPath, JSON.stringify(declaration));
  const identity = { fullName: current.development.fullName, pagesUrl: "https://floor.example.invalid/sandbox/" };
  const identityPath = ".github/forge/repository-identity.json";
  write(floor, identityPath, JSON.stringify(identity));
  const sync = (mode) => execFileSync(process.execPath, [join(root, "scripts/sync-docs.mjs"), "--floor", floor, mode], {
    cwd: product, stdio: "pipe",
  });
  write(floor, "docs/humans.txt", "Project contacts\n");
  write(product, "docs/humans.txt", "Project contacts\n");
  return { product, floor, write, identity, identityPath, sync };
}

test("projected floor links follow the checked-out repository's published site and page", (t) => {
  const { product, floor, write, identity, identityPath, sync } = projectionFixture(t);
  write(product, "docs/guide.md", "# Guide\n");
  write(floor, "docs/guide.md", [
    "# Guide", "", "[go](floor/index.md#details)", "[hidden](trackers/private.md#history)",
    "[source](floor/undeclared.md#more)", "",
  ].join("\n"));
  write(floor, "docs/floor/index.md", '---\npermalink: "/handbook/" # public route\n---\n# Details\n');
  write(floor, "docs/trackers/private.md", "---\npublished: false # retained as source\npermalink: /private/\n---\n# History\n");
  write(floor, "docs/floor/undeclared.md", "# More\n");
  sync("--write");
  const projected = readFileSync(join(product, "docs/guide.md"), "utf8");
  assert.ok(projected.includes("[go](https://floor.example.invalid/sandbox/handbook/#details)"));
  assert.ok(projected.includes("[hidden](" + current.development.url + "/blob/main/docs/trackers/private.md#history)"));
  assert.ok(projected.includes("[source](" + current.development.url + "/blob/main/docs/floor/undeclared.md#more)"));
  sync("--check");
  for (const route of ["/../outside/", "/%2e%2e/outside/", "/part%2Fpart/", "/has whitespace/"]) {
    write(floor, "docs/floor/index.md", '---\npermalink: "' + route + '"\n---\n# Details\n');
    assert.throws(() => sync("--check"), /Invalid permalink/u);
  }
  write(floor, identityPath, JSON.stringify({ ...identity, fullName: current.preview.fullName }));
  assert.throws(() => sync("--check"), /declared development repository/u);
});

test("published routes pair renamed pages and preserve product adaptations", t => {
  const { product, floor, write, sync } = projectionFixture(t);
  const page = (route, body) => `---\npermalink: ${route}\n---\n\n${body}\n`;
  write(floor, "docs/guide.md", "[Chapter](chapters/old.md#read) [Security](policy.md#tools)\n");
  write(product, "docs/guide.md", "Stale guide\n");
  write(floor, "docs/chapters/old.md", page("/chapter/", '[Guide](../guide.md#back) ![Preview](../assets/preview.png?size=1#view "Product image")'));
  const front = "---\ntitle: Product chapter\npermalink: '/chapter/' # retained\n---\n";
  write(product, "docs/reader/deep/new.md", front + "\nStale chapter\n");
  write(floor, "docs/policy.md", page("/security/", "Development policy"));
  const security = page("/security/", "Product controls and reporting");
  write(product, "docs/security.md", security);
  write(floor, "docs/cli.md", page("/cli/", "Development commands"));
  const cli = page("/cli/", "Product commands");
  write(product, "docs/reference/commands.md", cli);
  write(floor, "docs/index.md", page("/", "Development homepage"));
  const home = page("/", "Product homepage");
  write(product, "docs/welcome.md", home);
  write(floor, "docs/archive.md", "---\npublished: false\npermalink: /chapter/\n---\nArchive\n");
  sync("--write");
  assert.equal(readFileSync(join(product, "docs/guide.md"), "utf8"),
    "[Chapter](reader/deep/new.md#read) [Security](security.md#tools)\n");
  assert.equal(readFileSync(join(product, "docs/reader/deep/new.md"), "utf8"), front + '\n[Guide](../../guide.md#back) ![Preview](../../assets/preview.png?size=1#view "Product image")\n');
  assert.equal(readFileSync(join(product, "docs/security.md"), "utf8"), security);
  assert.equal(readFileSync(join(product, "docs/reference/commands.md"), "utf8"), cli);
  assert.equal(readFileSync(join(product, "docs/welcome.md"), "utf8"), home);
  const summary = sync("--check").toString();
  assert.match(summary, /adapts security\.md.*policy\.md/u);
  assert.match(summary, /adapts reference\/commands\.md.*cli\.md/u);
});

test("ambiguous page identities stop projection before the first write", t => {
  const { product, floor, write, sync } = projectionFixture(t);
  const route = "---\npermalink: /guide/\n---\n\n";
  write(floor, "docs/a.md", "New prose\n");
  write(product, "docs/a.md", "Keep until validated\n");
  write(floor, "docs/source.md", route + "Source\n");
  write(product, "docs/destination.md", route + "Product\n");
  for (const [base, file, contents] of [
    [floor, "duplicate.md", route],
    [product, "duplicate.md", route],
    [product, "source.md", "Different product page\n"],
    [floor, "destination.md", "Different floor page\n"],
  ]) {
    write(base, "docs/" + file, contents);
    assert.throws(() => sync("--write"), /Ambiguous/u);
    assert.equal(readFileSync(join(product, "docs/a.md"), "utf8"), "Keep until validated\n");
    rmSync(join(base, "docs", file));
  }
});

test("the contributor directory follows its development source and renders its contact field", t => {
  const { product, floor, write, sync } = projectionFixture(t);
  const file = "docs/humans.txt";
  const contact = "Contact: {{ site.repository_url }}/support\n";
  const source = "---\nlayout: none\n---\n" + contact;
  write(floor, file, source);
  write(product, file, "Old contacts\n");
  assert.throws(() => sync("--check"), /humans\.txt/u);
  sync("--write");
  assert.equal(readFileSync(join(product, file), "utf8"), source);
  sync("--check");

  write(floor, "docs/a.md", "New guide\n");
  write(product, "docs/a.md", "Keep until validated\n");
  for (const invalid of [contact, "---invalid\nlayout: none\n---\n" + contact]) {
    write(floor, file, invalid);
    assert.throws(() => sync("--write"), /humans\.txt.*front matter/u);
    assert.equal(readFileSync(join(product, file), "utf8"), source);
    assert.equal(readFileSync(join(product, "docs/a.md"), "utf8"), "Keep until validated\n");
  }
  for (const layout of ["null", "false", "contributor-text"]) {
    const otherTemplate = `---\nlayout: ${layout}\n---\n${contact}`;
    write(floor, file, otherTemplate);
    sync("--write");
    assert.equal(readFileSync(join(product, file), "utf8"), otherTemplate);
  }
  const explicitEnd = "---\nlayout: none\n...\n" + contact;
  write(floor, file, explicitEnd);
  sync("--write");
  assert.equal(readFileSync(join(product, file), "utf8"), explicitEnd);
  const staticContact = "Contact: https://example.test/support\nExample: `{{ site.repository_url }}`\n";
  write(floor, file, staticContact);
  sync("--write");
  assert.equal(readFileSync(join(product, file), "utf8"), staticContact);
});

test("a renamed demo checkout verifies the repository recorded at the pinned commit", (t) => {
  const directory = mkdtempSync(join(tmpdir(), "guided-demo-origin-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  function write(path, content) {
    const target = join(directory, path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, content);
  }
  for (const path of ["scripts/guided-demo.mjs", "scripts/repository-coordinates.mjs"]) {
    write(path, readFileSync(join(root, path)));
  }
  const renamed = { ...declaration, preview: "archived-preview", development: "renamed-development" };
  const { preview, development } = repositoryCoordinates(renamed);
  write(declarationPath, JSON.stringify(renamed));
  const pin = { sourceRepository: "fixture/historical-name", commit: "a".repeat(40), path: "/demo/" };
  write("docs/_data/guided_demo.json", JSON.stringify(pin));
  const output = join(directory, "outputs");
  function run(mode) {
    return execFileSync(process.execPath, ["scripts/guided-demo.mjs", mode], {
      cwd: directory, env: { ...process.env, GITHUB_OUTPUT: output }, stdio: "pipe",
    });
  }
  run("inputs");
  const inputs = readFileSync(output, "utf8").split("\n");
  assert.ok(inputs.includes("repository=" + development.fullName));
  assert.ok(inputs.includes("commit=" + pin.commit));
  const fixture = "{}";
  const manifest = {
    source: { repository: pin.sourceRepository, commit: pin.commit, dirty: false },
    entry: "index.html", connections: "none",
    fixture: { path: "public-replay.json", sha256: createHash("sha256").update(fixture).digest("hex") },
  };
  write("docs/demo/public-replay.json", fixture);
  write("docs/demo/replay-manifest.json", JSON.stringify(manifest));
  write("docs/demo/module-manifest.json", JSON.stringify({ "index.html": { isEntry: true, file: "assets/demo.js" } }));
  write("docs/demo/assets/demo.js", "");
  write("docs/demo/index.html", '<script src="' + preview.basePath + '/demo/assets/demo.js"></script>');
  run("verify");
  manifest.source.repository = development.fullName;
  write("docs/demo/replay-manifest.json", JSON.stringify(manifest));
  assert.throws(() => run("verify"), /selected clean source and fixture/u);
});
