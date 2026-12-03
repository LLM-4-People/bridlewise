import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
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

test("Only a changed development repository or pin needs a proposed writing checkout", t => {
  const directory = mkdtempSync(join(tmpdir(), "writing-source-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const git = (...args) => execFileSync("git", ["-C", directory, ...args], { encoding: "utf8" }).trim();
  git("init", "--quiet");
  mkdirSync(join(directory, ".github"));
  mkdirSync(join(directory, "scripts"));
  writeFileSync(join(directory, "scripts/check-writing.mjs"), "throw Error('Candidate selector ran');\n");
  const commit = changes => {
    writeFileSync(join(directory, declarationPath), JSON.stringify({ ...declaration, ...changes }));
    git("add", "--", declarationPath, "scripts/check-writing.mjs");
    git("-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "--quiet", "--allow-empty", "-m", "Fixture");
    return git("rev-parse", "HEAD");
  };
  const base = commit({});
  const select = () => execFileSync(process.execPath, [join(root, "scripts/check-writing.mjs"), "--ci-source", base],
    { cwd: directory, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  const active = "base=" + base + "\nrepository=" + current.development.fullName + "\nrevision=" + declaration.writingPolicyCommit + "\n";
  assert.equal(select(), active);
  commit({ preview: "renamed-preview", development: declaration.development.toUpperCase() });
  assert.equal(select(), active);
  const next = "1".repeat(40);
  commit({ writingPolicyCommit: next });
  assert.equal(select(), active + "proposedUrl=" + current.development.url + "\nproposedRevision=" + next + "\n");
  commit({ development: "renamed-development" });
  assert.equal(select(), active + "proposedUrl=https://github.com/" + declaration.owner + "/renamed-development\nproposedRevision=" + declaration.writingPolicyCommit + "\n");
  commit({ writingPolicyCommit: undefined });
  assert.throws(select, /full development commit/u);
});

test("A whole-tree writing audit uses the product remote's policy on a clean or edited checkout", t => {
  const scratch = mkdtempSync(join(tmpdir(), "writing-audit-"));
  t.after(() => rmSync(scratch, { recursive: true, force: true }));
  const product = join(scratch, "product");
  const floor = join(scratch, "floor");
  const git = (cwd, ...args) => execFileSync("git", ["-C", cwd, ...args], { encoding: "utf8" }).trim();
  for (const directory of [floor, product]) {
    mkdirSync(directory);
    git(directory, "init", "--quiet");
    git(directory, "config", "user.name", "Fixture");
    git(directory, "config", "user.email", "fixture@example.invalid");
  }
  const entry = "engine/scripts/verification/writing-sources.ts";
  mkdirSync(dirname(join(floor, entry)), { recursive: true });
  writeFileSync(join(floor, entry), "console.log(JSON.stringify(process.argv.slice(2)));\n");
  git(floor, "add", "--", entry);
  git(floor, "commit", "--quiet", "-m", "Record arguments");
  const selected = git(floor, "rev-parse", "HEAD");
  mkdirSync(join(product, ".github"));
  mkdirSync(join(product, "scripts"));
  for (const name of ["repository-coordinates.mjs", "check-writing.mjs", "setup-writing.mjs", "writing-dependencies.mjs"]) {
    writeFileSync(join(product, "scripts", name), readFileSync(join(root, "scripts", name)));
  }
  function declare(revision) {
    writeFileSync(join(product, declarationPath), JSON.stringify({ ...declaration, writingPolicyCommit: revision }));
    git(product, "add", "--", declarationPath, "scripts");
    git(product, "commit", "--quiet", "-m", "Select a policy");
    return git(product, "rev-parse", "HEAD");
  }
  const base = declare(selected);
  git(product, "remote", "add", "upstream", current.preview.url);
  git(product, "update-ref", "refs/remotes/upstream/main", base);
  const audit = (...extra) => execFileSync(process.execPath, [join(product, "scripts/check-writing.mjs"), "--audit", "--floor", floor, ...extra],
    { cwd: product, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  assert.deepEqual(JSON.parse(audit()), ["--root", product, "--writing-audit", base]);
  const head = declare("1".repeat(40));
  writeFileSync(join(product, "pending.md"), "Staged writing\n");
  git(product, "add", "--", "pending.md");
  assert.deepEqual(JSON.parse(audit()), ["--root", product, "--writing-audit", head]);
  // An unused cache setting must not break the existing offline sibling checkout.
  symlinkSync(floor, join(scratch, "bridlewise-public-testing"), "dir");
  const absent = join("/tmp", "bridlewise-writing-absent-" + scratch.split("/").at(-1));
  assert.equal(existsSync(absent), false);
  const env = { ...process.env, XDG_CACHE_HOME: absent };
  delete env.BRIDLEWISE_WRITING_FLOOR;
  const legacy = execFileSync(process.execPath, [join(product, "scripts/check-writing.mjs"), "--audit"],
    { cwd: product, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  assert.deepEqual(JSON.parse(legacy), ["--root", product, "--writing-audit", head]);
  assert.equal(existsSync(absent), false);
  for (const extra of [["--staged"], ["--range", base + ".." + head], ["--policy-source"]]) {
    assert.throws(() => audit(...extra), /Choose --audit/u);
  }
});


function writingSetupFixture(t, brokenLock = false) {
  // Production setup refuses /tmp; positive fixtures must not depend on a caller's TMPDIR.
  const fixtureRoot = join(homedir(), ".cache", "bridlewise-writing-tests");
  mkdirSync(fixtureRoot, { recursive: true, mode: 0o700 });
  const scratch = mkdtempSync(join(fixtureRoot, "setup-"));
  t.after(() => rmSync(scratch, { recursive: true, force: true }));
  const product = join(scratch, "product");
  const source = join(scratch, "source");
  const cache = join(scratch, "cache");
  const git = (directory, ...args) => execFileSync("git", ["-C", directory, ...args], { encoding: "utf8" }).trim();
  for (const directory of [source, product]) {
    mkdirSync(directory);
    git(directory, "init", "--quiet");
    git(directory, "config", "user.name", "Fixture");
    git(directory, "config", "user.email", "fixture@example.invalid");
  }
  const entry = "engine/scripts/verification/writing-sources.ts";
  mkdirSync(dirname(join(source, entry)), { recursive: true });
  writeFileSync(join(source, entry), "console.log(JSON.stringify(process.argv.slice(2)));\n");
  for (const directory of [source, join(source, "engine")]) {
    mkdirSync(join(directory, "dependency"));
    writeFileSync(join(directory, "dependency/package.json"), JSON.stringify({ name: "fixture-dependency", version: "1.0.0" }));
    const pkg = { name: "writing-fixture", version: "1.0.0", dependencies: { "fixture-dependency": "file:dependency" }, scripts: {
      postinstall: "node -e \"require('node:fs').writeFileSync('install-script-ran','unexpected')\"",
    } };
    writeFileSync(join(directory, "package.json"), JSON.stringify(pkg));
    const lock = { name: pkg.name, version: pkg.version, lockfileVersion: 3, packages: {
      "": pkg, dependency: { name: "fixture-dependency", version: "1.0.0" },
      "node_modules/fixture-dependency": { resolved: "dependency", link: true },
    } };
    writeFileSync(join(directory, "package-lock.json"), JSON.stringify(lock));
  }
  if (brokenLock) writeFileSync(join(source, "package.json"), JSON.stringify({
    name: "writing-fixture", version: "1.0.0", dependencies: { "missing-fixture": "file:../does-not-exist" },
  }));
  git(source, "add", "--", ".");
  git(source, "commit", "--quiet", "-m", "Record a local writing fixture");
  const selected = git(source, "rev-parse", "HEAD");
  mkdirSync(join(product, "scripts"));
  mkdirSync(join(product, ".github"));
  for (const name of ["repository-coordinates.mjs", "check-writing.mjs", "setup-writing.mjs", "writing-dependencies.mjs"]) {
    writeFileSync(join(product, "scripts", name), readFileSync(join(root, "scripts", name)));
  }
  const declare = revision => {
    writeFileSync(join(product, declarationPath), JSON.stringify({ ...declaration, writingPolicyCommit: revision }));
    git(product, "add", "--", ".github", "scripts");
    git(product, "commit", "--quiet", "-m", "Select a local policy fixture");
    return git(product, "rev-parse", "HEAD");
  };
  const base = declare(selected);
  git(product, "remote", "add", "upstream", current.preview.url);
  git(product, "update-ref", "refs/remotes/upstream/main", base);
  // The candidate's declaration must not replace the policy selected by product main.
  declare("1".repeat(40));
  const config = join(scratch, "gitconfig");
  execFileSync("git", ["config", "--file", config, "url.file://" + source + ".insteadOf", current.development.url]);
  const env = { ...process.env, GIT_CONFIG_GLOBAL: config, GIT_CONFIG_NOSYSTEM: "1", XDG_CACHE_HOME: cache,
    BRIDLEWISE_WRITING_FLOOR: "", npm_config_cache: join(cache, "npm") };
  delete env.BRIDLEWISE_WRITING_FLOOR;
  const run = (...args) => spawnSync(process.execPath, [join(product, "scripts/check-writing.mjs"), ...args],
    { cwd: product, env, encoding: "utf8" });
  const directory = join(cache, "bridlewise", "writing", current.development.fullName.toLowerCase().replace("/", "--"),
    selected, process.platform + "-" + process.arch + "-node" + process.versions.modules);
  return { run, git, source, product, directory, cache, env, selected, base };
}

test("Local setup fetches the base-selected policy once and reuses it offline without reinstalling", t => {
  const fixture = writingSetupFixture(t);
  const first = fixture.run("--setup");
  assert.equal(first.status, 0, first.stderr);
  assert.match(first.stdout, /Prepared the writing policy/u);
  assert.equal(fixture.git(fixture.directory, "rev-parse", "HEAD"), fixture.selected);
  for (const subdirectory of [".", "engine"]) assert.equal(existsSync(join(fixture.directory, subdirectory, "install-script-ran")), false);
  const installed = ["node_modules", "engine/node_modules"].map(path => statSync(join(fixture.directory, path)).ino);
  const fetch = readFileSync(join(fixture.directory, ".git/FETCH_HEAD"));
  renameSync(fixture.source, fixture.source + "-offline");
  const warm = fixture.run("--setup");
  assert.equal(warm.status, 0, warm.stderr);
  assert.match(warm.stdout, /Reused the writing policy/u);
  assert.deepEqual(["node_modules", "engine/node_modules"].map(path => statSync(join(fixture.directory, path)).ino), installed);
  assert.deepEqual(readFileSync(join(fixture.directory, ".git/FETCH_HEAD")), fetch);
  const explicit = fixture.run("--setup", "--floor", fixture.directory);
  assert.equal(explicit.status, 0, explicit.stderr);
  assert.match(explicit.stdout, /Reused the writing policy/u);
  const audit = fixture.run("--audit");
  assert.equal(audit.status, 0, audit.stderr);
  assert.deepEqual(JSON.parse(audit.stdout), ["--root", fixture.product, "--writing-audit", fixture.git(fixture.product, "rev-parse", "HEAD")]);
  writeFileSync(join(fixture.directory, "package.json"), "edited source\n");
  const edited = fixture.run("--setup");
  assert.equal(edited.status, 1);
  assert.match(edited.stderr, /clean checkout.*existing files were preserved/su);
  assert.equal(readFileSync(join(fixture.directory, "package.json"), "utf8"), "edited source\n");
});

test("Setup never overwrites an existing unrecognized checkout or creates an explicit floor", t => {
  const fixture = writingSetupFixture(t);
  mkdirSync(fixture.directory, { recursive: true });
  const owned = join(fixture.directory, "my-work.txt");
  writeFileSync(owned, "preserve this\n");
  const refused = fixture.run("--setup");
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /incomplete or belongs to another setup/u);
  assert.equal(readFileSync(owned, "utf8"), "preserve this\n");
  assert.equal(existsSync(join(fixture.directory, ".git")), false);
  const absent = fixture.directory + "-user";
  const explicit = fixture.run("--setup", "--floor", absent);
  assert.equal(explicit.status, 1);
  assert.match(explicit.stderr, /will not create or overwrite/u);
  assert.equal(existsSync(absent), false);
});

test("A failed locked install stays incomplete and cannot become the offline checker", t => {
  const fixture = writingSetupFixture(t, true);
  const failed = fixture.run("--setup");
  assert.equal(failed.status, 1, failed.stderr);
  assert.match(failed.stderr, /npm error code EUSAGE/u);
  assert.match(failed.stderr, /incomplete checkout was preserved/u);
  assert.equal(fixture.git(fixture.directory, "rev-parse", "HEAD"), fixture.selected);
  assert.equal(existsSync(join(fixture.directory, ".git/writing-setup.json")), false);
  const again = fixture.run("--setup");
  assert.equal(again.status, 1);
  assert.match(again.stderr, /incomplete or belongs to another setup/u);
  const audit = fixture.run("--audit");
  assert.equal(audit.status, 1);
  assert.match(audit.stderr, /writing cache is incomplete or incompatible/u);
});


test("Setup refuses cache children that physically resolve into /tmp", t => {
  for (const child of ["tmp", "npm"]) {
    const fixture = writingSetupFixture(t);
    const cache = join(fixture.cache, "bridlewise", "writing");
    mkdirSync(cache, { recursive: true });
    symlinkSync("/tmp", join(cache, child), "dir");
    const refused = fixture.run("--setup");
    assert.equal(refused.status, 1);
    assert.match(refused.stderr, /user cache outside \/tmp/u);
    assert.equal(existsSync(fixture.directory), false);
  }
});


test("The CI selection step takes its dependency installer from the product base, not the candidate", t => {
  const fixture = writingSetupFixture(t);
  writeFileSync(join(fixture.product, "scripts/writing-dependencies.mjs"), "throw Error('Candidate installer ran');\n");
  const workflow = readFileSync(join(root, ".github/workflows/ci.yml"), "utf8");
  const selection = workflow.split("      - name: Select the writing policy from the product base\n")[1]
    .split("      - name: Check out the development writing policy\n")[0].split("        run: |\n")[1];
  const script = selection.split("\n").map(line => line.slice(10)).join("\n");
  const output = join(fixture.product, "outputs");
  writeFileSync(output, "");
  const result = spawnSync("bash", ["-e", "-c", script], { cwd: fixture.product, encoding: "utf8", env: {
    ...fixture.env, EVENT_BASE: fixture.base, GITHUB_OUTPUT: output, RUNNER_TEMP: dirname(fixture.product),
  } });
  assert.equal(result.status, 0, result.stderr);
  const fields = Object.fromEntries(readFileSync(output, "utf8").trim().split("\n").map(row => {
    const separator = row.indexOf("=");
    return [row.slice(0, separator), row.slice(separator + 1)];
  }));
  assert.equal(fields.revision, fixture.selected);
  assert.equal(readFileSync(fields.dependencies, "utf8"), fixture.git(fixture.product, "show", fixture.base + ":scripts/writing-dependencies.mjs") + "\n");
  const install = spawnSync(process.execPath, [fields.dependencies, fixture.source], { env: fixture.env, encoding: "utf8" });
  assert.equal(install.status, 0, install.stderr);
  for (const subdirectory of [".", "engine"]) assert.equal(existsSync(join(fixture.source, subdirectory, "install-script-ran")), false);
});
