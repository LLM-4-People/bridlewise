// The product's reduced, locked writing-checker installation recipe.
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const writingDependencyRecipe = Object.freeze([
  { directory: ".", omit: ["optional"] },
  { directory: "engine", omit: ["dev", "optional"] },
]);

export function writingDependencyArgs(step, command = "ci") {
  return [command, "--ignore-scripts", ...step.omit.map(kind => "--omit=" + kind), "--no-audit", "--no-fund",
    ...(command === "ls" ? ["--depth=0"] : [])];
}

export function prepareWritingDependencies(directory, { verify = false, env = process.env } = {}) {
  for (const step of writingDependencyRecipe) {
    const result = spawnSync("npm", writingDependencyArgs(step, verify ? "ls" : "ci"), {
      cwd: resolve(directory, step.directory), env, stdio: verify ? ["ignore", "ignore", "pipe"] : "inherit",
    });
    if (result.error) throw result.error;
    if (result.status !== 0) {
      const error = new Error("The writing checker's " + step.directory + " dependencies " +
        (verify ? "are incomplete or incompatible." : "could not be installed."));
      error.status = result.status ?? 1;
      throw error;
    }
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.length !== 3) throw new Error("Provide the trusted writing checkout.");
  try {
    prepareWritingDependencies(resolve(process.argv[2]));
  } catch (error) {
    console.error(error.message);
    process.exitCode = error.status ?? 1;
  }
}
