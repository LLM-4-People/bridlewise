// Check product changes with the development repository's writing policy.
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { declarationPath, repositoryCoordinates } from "./repository-coordinates.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const git = (directory, ...args) => execFileSync("git", ["-C", directory, ...args], { encoding: "utf8" }).trim();
const firstPolicyCommit = "43f8a4d50a05d33ff701757843c2dd381addbac8";
const isRevision = value => typeof value === "string" && /^[0-9a-f]{40}$/u.test(value);

function selectWritingPolicy(directory, base) {
  const declaration = JSON.parse(git(directory, "show", base + ":" + declarationPath));
  const { development } = repositoryCoordinates(declaration);
  const revision = Object.hasOwn(declaration, "writingPolicyCommit") ? declaration.writingPolicyCommit : firstPolicyCommit;
  if (!isRevision(revision)) throw new Error("The product writing policy needs a full development commit.");
  return { repository: development.fullName, url: development.url, revision };
}

function productMain(directory) {
  const targets = new Set();
  for (const remote of git(directory, "remote").split("\n").filter(Boolean)) {
    const url = git(directory, "remote", "get-url", remote).toLowerCase()
      .replace(/^git@github\.com:/u, "https://github.com/")
      .replace(/^ssh:\/\/git@github\.com\//u, "https://github.com/")
      .replace(/\/$/u, "").replace(/\.git$/u, "");
    const ref = "refs/remotes/" + remote + "/main";
    const tip = git(directory, "for-each-ref", "--format=%(refname) %(objectname)", ref).split("\n")
      .find(row => row.startsWith(ref + " "));
    if (!tip) continue;
    const revision = tip.slice(ref.length + 1);
    if (!git(directory, "ls-tree", "--name-only", revision, "--", declarationPath)) continue;
    let preview;
    try {
      const declaration = JSON.parse(git(directory, "show", revision + ":" + declarationPath));
      preview = repositoryCoordinates(declaration).preview;
    } catch {
      continue;
    }
    if (url === preview.url.toLowerCase()) targets.add(revision);
  }
  if (targets.size !== 1) {
    throw new Error("Choose --range <base>..<head> when the local product remotes do not identify one main commit.");
  }
  return [...targets][0];
}

function run() {
  const { values } = parseArgs({ options: {
    floor: { type: "string" }, range: { type: "string" }, staged: { type: "boolean" },
    "policy-source": { type: "boolean" }, "ci-source": { type: "string" },
  } });
  if (values["ci-source"] !== undefined) {
    const base = values["ci-source"];
    if (!isRevision(base) || values.floor || values.range || values.staged || values["policy-source"]) throw new Error("CI needs one full product base commit.");
    const directory = process.cwd();
    const { repository, revision } = selectWritingPolicy(directory, base);
    const candidate = JSON.parse(git(directory, "show", "HEAD:" + declarationPath));
    if (!isRevision(candidate.writingPolicyCommit)) throw new Error("The product change must retain a full writing policy commit.");
    git(directory, "cat-file", "-e", "HEAD:scripts/check-writing.mjs");
    for (const [key, value] of Object.entries({ base, repository, revision })) {
      process.stdout.write(key + "=" + value + "\n");
    }
    return 0;
  }
  if (values["policy-source"]) {
    if (values.floor || values.range || values.staged) throw new Error("Choose the policy source or a writing check.");
    const { url, revision } = selectWritingPolicy(root, productMain(root));
    console.log(url, revision);
    return 0;
  }
  const commit = revision => git(root, "rev-parse", "--verify", "--end-of-options", revision + "^{commit}");
  const head = commit("HEAD");
  let base;
  let policyBase;
  let end = head;
  if (values.range !== undefined) {
    const parts = values.range.split("..");
    if (values.staged || parts.length !== 2 || parts.some(part => !part || part.startsWith("-"))) {
      throw new Error("Use --staged or --range <base>..<head>.");
    }
    [base, end] = parts.map(commit);
    policyBase = base;
  } else {
    policyBase = productMain(root);
    base = git(root, "merge-base", policyBase, head);
  }
  const selections = [];
  if (!values.staged && base !== end) selections.push(["--range", base + ".." + end]);
  if (values.range === undefined) {
    const staged = spawnSync("git", ["-C", root, "diff", "--quiet", "--no-ext-diff", "--cached", "HEAD", "--"]);
    if (staged.error) throw staged.error;
    if (staged.status === 1) selections.push(["--staged"]);
    else if (staged.status !== 0) throw new Error("Git could not read staged changes.");
  }
  if (!selections.length) {
    console.log("No product writing changes to check.");
    return 0;
  }

  const { revision: expected } = selectWritingPolicy(root, policyBase);
  const floor = resolve(values.floor ?? process.env.BRIDLEWISE_WRITING_FLOOR ?? join(root, "..", "bridlewise-public-testing"));
  const entry = "engine/scripts/verification/writing-sources.ts";
  if (!existsSync(join(floor, ".git")) || git(floor, "rev-parse", "HEAD") !== expected) {
    throw new Error("Prepare the development writing checker at " + expected + " using CONTRIBUTING.md, or select its checkout with --floor.");
  }
  if (git(floor, "status", "--porcelain", "--untracked-files=no")) {
    throw new Error("The writing checker has tracked changes. Use a clean checkout of the selected development commit.");
  }
  git(floor, "cat-file", "-e", expected + ":" + entry);
  for (const selection of selections) {
    const result = spawnSync(process.execPath, [join(floor, entry), "--root", root, ...selection], { cwd: floor, stdio: "inherit" });
    if (result.error) throw result.error;
    if (result.status !== 0) return result.status ?? 1;
  }
  return 0;
}

process.exitCode = run();
