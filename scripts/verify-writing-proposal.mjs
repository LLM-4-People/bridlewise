// Verify a proposed public checkout without running its writing policy.
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, lstatSync, mkdtempSync, readFileSync, realpathSync, symlinkSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { writingDependencyArgs, writingDependencyRecipe } from "./writing-dependencies.mjs";

function trackedFile(directory, path, git) {
  const file = join(directory, path);
  const row = git(directory, "ls-tree", "HEAD", "--", path);
  if (!/^100(?:644|755) blob /u.test(row) || realpathSync(file) !== file || !lstatSync(file).isFile()) {
    throw new Error("Expected a regular tracked file inside the proposed checkout: " + path);
  }
  return file;
}

// Link the proposed entry and its imports as data. The protected floor supplies the compiler.
export function verifyProposedCheckout({ directory, proposal, floor, entry, git }) {
  if (git(directory, "rev-parse", "HEAD") !== proposal.revision ||
      git(directory, "remote", "get-url", "origin") !== proposal.url + ".git") {
    throw new Error("The proposed checkout must match the declared public repository and commit.");
  }
  const source = trackedFile(directory, entry, git);
  if (lstatSync(source).size === 0) throw new Error("The proposed writing entry must be a nonempty source file.");
  execFileSync(process.execPath, ["--check", source], { cwd: directory, stdio: "inherit" });
  const dependencyRoots = [];
  for (const subdirectory of [".", "engine"]) {
    const proposed = join(directory, subdirectory);
    const trusted = join(floor, subdirectory);
    // Identical package inputs can use the dependencies prepared by the existing build.
    const manifests = ["package.json", "package-lock.json"].map(name => ({
      name, file: trackedFile(directory, join(subdirectory, name), git),
    }));
    const compatible = manifests.every(({ name, file }) => readFileSync(file).equals(readFileSync(join(trusted, name))));
    let dependencies = trusted;
    if (!compatible) {
      // npm reads only the proposed manifests. Repository scripts and npm configuration stay outside this install.
      dependencies = mkdtempSync(join(directory, ".git", "writing-dependencies-"));
      for (const { name, file } of manifests) copyFileSync(file, join(dependencies, name));
      execFileSync("npm", writingDependencyArgs(writingDependencyRecipe.find(step => step.directory === subdirectory)),
        { cwd: dependencies, stdio: "inherit" });
    }
    const modules = join(dependencies, "node_modules");
    if (existsSync(modules)) {
      dependencyRoots.push(realpathSync(modules));
      symlinkSync(modules, join(proposed, "node_modules"), "dir");
    }
  }
  const metadata = join(directory, ".git", "writing-inputs.json");
  execFileSync(join(directory, ".git/writing-compiler/node_modules/.bin/esbuild"),
    [source, "--bundle", "--platform=node", "--format=esm", "--tsconfig-raw={}", "--metafile=" + metadata,
      "--outfile=" + join(directory, ".git", "writing-link.mjs")],
    { cwd: directory, stdio: ["ignore", "ignore", "inherit"] });
  const tracked = new Set(git(directory, "ls-tree", "-rz", "HEAD").split("\0")
    .filter(row => /^100(?:644|755) blob /u.test(row)).map(row => row.slice(row.indexOf("\t") + 1)));
  for (const input of Object.keys(JSON.parse(readFileSync(metadata, "utf8")).inputs)) {
    const file = realpathSync(resolve(directory, input));
    if (!tracked.has(relative(directory, file)) && !dependencyRoots.some(root => file.startsWith(root + sep))) {
      throw new Error("A linked writing source is outside the proposed commit and its installed dependencies.");
    }
  }
}
