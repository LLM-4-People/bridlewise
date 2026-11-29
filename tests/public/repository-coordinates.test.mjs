import assert from "node:assert/strict";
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
  writeFileSync(join(directory, caller), workflow.replace(projected.development.fullName, "wrong-owner/wrong-repo"));
  assert.deepEqual([...projectRepositoryFiles(directory, projected).keys()], [caller]);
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
