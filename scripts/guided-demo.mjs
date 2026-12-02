// The product publishes the development floor's recorded example at its own Pages prefix.
import { createHash } from "node:crypto";
import { appendFileSync, lstatSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { readRepositoryCoordinates } from "./repository-coordinates.mjs";

const { preview, development } = readRepositoryCoordinates();
const { commit, path, sourceRepository } = JSON.parse(readFileSync("docs/_data/guided_demo.json", "utf8"));
if (!/^[0-9a-f]{40}$/u.test(commit) || !/^\/[a-z][a-z0-9-]*\/$/u.test(path)) {
  throw new Error("The guided demo needs an immutable commit and a single Pages directory");
}
// The pinned producer records its repository name at that commit, even after a rename.
if (typeof sourceRepository !== "string" || !/^[a-z0-9][a-z0-9.-]*\/[a-z0-9][a-z0-9._-]*$/iu.test(sourceRepository)) {
  throw new Error("The guided demo needs the producing commit's recorded owner/repository");
}
const directory = join("docs", path.slice(1, -1));
const prefix = preview.basePath + path;
const [mode] = process.argv.slice(2);

if (mode === "inputs") {
  if (lstatSync(directory, { throwIfNoEntry: false })) throw new Error(`The guided demo would overwrite ${directory}`);
  // Hash the URL and coordinates so the Actions cache key contains no path separators.
  const mount = createHash("sha256").update(JSON.stringify([development.fullName, prefix])).digest("hex");
  const values = { repository: development.fullName, commit, directory, prefix, mount };
  appendFileSync(process.env.GITHUB_OUTPUT, Object.entries(values).map(([k, v]) => `${k}=${v}\n`).join(""));
} else if (mode === "verify") {
  const manifest = JSON.parse(readFileSync(join(directory, "replay-manifest.json"), "utf8"));
  const fixture = readFileSync(join(directory, "public-replay.json"));
  const digest = createHash("sha256").update(fixture).digest("hex");
  if (manifest.source?.repository !== sourceRepository || manifest.source?.commit !== commit ||
      manifest.source?.dirty !== false || manifest.connections !== "none" ||
      manifest.entry !== "index.html" || manifest.fixture?.path !== "public-replay.json" ||
      manifest.fixture?.sha256 !== digest) {
    throw new Error("The built replay does not match the selected clean source and fixture");
  }
  const modules = JSON.parse(readFileSync(join(directory, "module-manifest.json"), "utf8"));
  const html = readFileSync(join(directory, "index.html"), "utf8");
  if (!modules["index.html"]?.isEntry || !html.includes(`src="${prefix}${modules["index.html"].file}"`)) {
    throw new Error("The replay entry does not load from its public Pages path");
  }
  for (const { file, css = [], assets = [] } of Object.values(modules)) {
    for (const asset of [file, ...css, ...assets]) {
      if (!asset.startsWith("assets/") || asset.split("/").includes("..") ||
          !lstatSync(join(directory, asset)).isFile()) throw new Error(`Missing replay asset: ${asset}`);
    }
  }
} else {
  throw new Error("Use inputs or verify");
}
