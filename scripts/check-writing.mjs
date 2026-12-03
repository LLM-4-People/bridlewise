// Check product changes with the development repository's writing policy.
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, realpathSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { declarationPath, repositoryCoordinates } from "./repository-coordinates.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const git = (directory, ...args) => execFileSync("git", ["-C", directory, ...args], { encoding: "utf8" }).trim();
const entry = "engine/scripts/verification/writing-sources.ts";
const firstPolicyCommit = "43f8a4d50a05d33ff701757843c2dd381addbac8";
const isRevision = value => typeof value === "string" && /^[0-9a-f]{40}$/u.test(value);

function selectWritingPolicy(directory, base, fallback = firstPolicyCommit) {
  const declaration = JSON.parse(git(directory, "show", base + ":" + declarationPath));
  const { development } = repositoryCoordinates(declaration);
  const revision = Object.hasOwn(declaration, "writingPolicyCommit") ? declaration.writingPolicyCommit : fallback;
  if (!isRevision(revision)) throw new Error("The product writing policy needs a full development commit.");
  return { repository: development.fullName, url: development.url, revision };
}

function proposedPolicy(directory, base) {
  const current = selectWritingPolicy(directory, base);
  const next = selectWritingPolicy(directory, "HEAD", null);
  const changed = current.repository.toLowerCase() !== next.repository.toLowerCase() || current.revision !== next.revision;
  return { current, proposal: changed ? next : undefined };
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

async function run() {
  const { values } = parseArgs({ options: {
    audit: { type: "boolean" }, floor: { type: "string" }, range: { type: "string" }, staged: { type: "boolean" },
    "policy-source": { type: "boolean" }, setup: { type: "boolean" }, "ci-source": { type: "string" }, "verify-proposal": { type: "string" },
  } });
  if (values.audit && (values.range !== undefined || values.staged || values["ci-source"] !== undefined ||
      values["policy-source"] || values.setup || values["verify-proposal"] !== undefined)) throw new Error("Choose --audit on its own or with --floor.");
  if (values.setup) {
    if (values.audit || values.range || values.staged || values["policy-source"] || values["ci-source"] || values["verify-proposal"]) {
      throw new Error("Choose --setup on its own or with --floor.");
    }
    const selection = selectWritingPolicy(root, productMain(root));
    const { setupWritingPolicy } = await import("./setup-writing.mjs");
    try {
      const result = setupWritingPolicy({ selection, floor: values.floor ?? process.env.BRIDLEWISE_WRITING_FLOOR, git, entry });
      console.log((result.reused ? "Reused" : "Prepared") + " the writing policy at " + result.directory);
      return 0;
    } catch (error) {
      console.error(error.message);
      return error.status ?? 1;
    }
  }
  if (values["ci-source"] !== undefined) {
    const base = values["ci-source"];
    if (!isRevision(base) || values.range || values.staged || values["policy-source"] ||
        Boolean(values.floor) !== Boolean(values["verify-proposal"])) throw new Error("CI needs one full product base commit.");
    const directory = process.cwd();
    const { current: { repository, revision }, proposal } = proposedPolicy(directory, base);
    if (values["verify-proposal"]) {
      if (!proposal) throw new Error("The proposed policy must differ from the product base.");
      const floor = resolve(values.floor);
      if (git(floor, "rev-parse", "HEAD") !== revision) throw new Error("The compiler must come from the product base's writing policy checkout.");
      const { verifyProposedCheckout } = await import("./verify-writing-proposal.mjs");
      verifyProposedCheckout({ directory: realpathSync(values["verify-proposal"]), proposal, floor, entry, git });
      return 0;
    }
    git(directory, "cat-file", "-e", "HEAD:scripts/check-writing.mjs");
    const outputs = { base, repository, revision };
    if (proposal) Object.assign(outputs, { proposedUrl: proposal.url, proposedRevision: proposal.revision });
    for (const [key, value] of Object.entries(outputs)) {
      process.stdout.write(key + "=" + value + "\n");
    }
    return 0;
  }
  if (values["verify-proposal"]) throw new Error("Checking a proposed policy requires its product base.");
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
    base = values.audit ? head : git(root, "merge-base", policyBase, head);
  }
  const selections = values.audit ? [["--writing-audit", head]] : [];
  if (!values.staged && base !== end) selections.push(["--range", base + ".." + end]);
  if (!values.audit && values.range === undefined) {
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
  let selectedFloor = values.floor ?? process.env.BRIDLEWISE_WRITING_FLOOR;
  if (selectedFloor === undefined) {
    const { preparedWritingCacheFloor } = await import("./setup-writing.mjs");
    selectedFloor = preparedWritingCacheFloor(selectWritingPolicy(root, policyBase));
  }
  const floor = resolve(selectedFloor ?? join(root, "..", "bridlewise-public-testing"));
  if (!existsSync(join(floor, ".git")) || git(floor, "rev-parse", "HEAD") !== expected) {
    throw new Error("Prepare the development writing checker at " + expected + " using npm run setup:writing, or select its checkout with --floor.");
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

process.exitCode = await run();
