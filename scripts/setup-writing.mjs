// Explicit local setup; ordinary writing checks never fetch or install.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, relative, resolve, sep } from "node:path";
import { prepareWritingDependencies, writingDependencyRecipe } from "./writing-dependencies.mjs";

export function writingCacheRoot() {
  return resolve(process.env.XDG_CACHE_HOME || join(homedir(), ".cache"), "bridlewise", "writing");
}

export function writingCacheFloor(selection) {
  return join(writingCacheRoot(), selection.repository.toLowerCase().replace("/", "--"),
    selection.revision, process.platform + "-" + process.arch + "-node" + process.versions.modules);
}

function outsideTmp(path) {
  let ancestor = path;
  while (!existsSync(ancestor)) ancestor = dirname(ancestor);
  const physical = resolve(realpathSync(ancestor), relative(ancestor, path));
  if (physical === "/tmp" || physical.startsWith("/tmp" + sep)) {
    throw new Error("Choose a user cache outside /tmp with XDG_CACHE_HOME.");
  }
}

function setupIdentity(selection) {
  return { selection, recipe: writingDependencyRecipe, platform: process.platform,
    architecture: process.arch, nodeAbi: process.versions.modules };
}

export function preparedWritingCacheFloor(selection) {
  const directory = writingCacheFloor(selection);
  if (!existsSync(directory)) return undefined;
  outsideTmp(directory);
  const receipt = join(directory, ".git", "writing-setup.json");
  if (!existsSync(receipt) || JSON.stringify(JSON.parse(readFileSync(receipt, "utf8"))) !== JSON.stringify(setupIdentity(selection))) {
    throw new Error("The writing cache is incomplete or incompatible. Run npm run setup:writing to inspect it.");
  }
  return directory;
}

export function setupWritingPolicy({ selection, floor, git, entry }) {
  const cache = writingCacheRoot();
  outsideTmp(cache);
  const directory = resolve(floor ?? writingCacheFloor(selection));
  outsideTmp(directory);
  const managed = floor === undefined;
  const receipt = join(directory, ".git", "writing-setup.json");
  const identity = setupIdentity(selection);
  const temp = join(cache, "tmp");
  const npmCache = join(cache, "npm");
  for (const path of [temp, npmCache]) {
    outsideTmp(path);
    mkdirSync(path, { recursive: true, mode: 0o700 });
  }
  const env = { ...process.env, TMPDIR: temp, TMP: temp, TEMP: temp, npm_config_cache: npmCache };
  const ownedGit = (...args) => execFileSync("git", ["-C", directory, ...args], { env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  const verifySource = () => {
    if (git(directory, "rev-parse", "HEAD") !== selection.revision ||
        git(directory, "status", "--porcelain", "--untracked-files=no")) {
      throw new Error("Setup needs a clean checkout of the selected writing policy; existing files were preserved.");
    }
    git(directory, "cat-file", "-e", selection.revision + ":" + entry);
  };
  if (existsSync(directory)) {
    // A marker is required only in the directory this command owns. User checkouts are read-only.
    if (managed && (!existsSync(receipt) || JSON.stringify(JSON.parse(readFileSync(receipt, "utf8"))) !== JSON.stringify(identity))) {
      throw new Error("The writing cache is incomplete or belongs to another setup. Existing files were preserved: " + directory);
    }
    verifySource();
    prepareWritingDependencies(directory, { verify: true, env });
    return { directory, reused: true };
  }
  if (!managed) throw new Error("The selected --floor checkout does not exist; setup will not create or overwrite it.");
  mkdirSync(dirname(directory), { recursive: true, mode: 0o700 });
  // Exclusive creation refuses another setup or any existing checkout; no reset, clean or automatic retry.
  mkdirSync(directory, { mode: 0o700 });
  try {
    ownedGit("init", "--quiet");
    ownedGit("fetch", "--no-tags", "--depth=1", selection.url, selection.revision);
    ownedGit("switch", "--quiet", "--detach", selection.revision);
    verifySource();
    prepareWritingDependencies(directory, { env });
    prepareWritingDependencies(directory, { verify: true, env });
    verifySource();
    writeFileSync(receipt, JSON.stringify(identity), { flag: "wx", mode: 0o600 });
  } catch (error) {
    console.error("Setup stopped. The incomplete checkout was preserved at " + directory);
    throw error;
  }
  return { directory, reused: false };
}
