// Project the repository names and the shared workflow pin into the formats GitHub,
// Jekyll and npm consume. Run with --check or --write after changing the declaration.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
export const declarationPath = ".github/repository-coordinates.json";

export function repositoryCoordinates(declaration) {
  const { owner, preview, development, workflowCommit } = declaration;
  for (const name of [owner, preview, development]) {
    if (typeof name !== "string" || !/^[a-z\d][a-z\d._-]*$/iu.test(name)) throw new Error("Invalid GitHub owner or repository name");
  }
  if (preview.toLowerCase() === development.toLowerCase()) throw new Error("Preview and development must have distinct repository names");
  if (typeof workflowCommit !== "string" || !/^[a-f\d]{40}$/u.test(workflowCommit)) throw new Error("The shared workflow requires a full commit SHA");
  const pagesOrigin = `https://${owner.toLowerCase()}.github.io`;
  const repository = (name, override) => {
    const fullName = `${owner}/${name}`;
    const defaultPath = name.toLowerCase() === `${owner.toLowerCase()}.github.io` ? "" : `/${name}`;
    const published = new URL(override ?? pagesOrigin + defaultPath);
    if (published.protocol !== "https:" || published.username || published.password || published.search || published.hash) {
      throw new Error("A Pages location must be an HTTPS origin and optional base path");
    }
    const basePath = published.pathname.replace(/\/$/u, "");
    return { fullName, url: `https://github.com/${fullName}`, basePath, origin: published.origin, site: published.origin + basePath };
  };
  return { preview: repository(preview, declaration.previewSite), development: repository(development, declaration.developmentSite), workflowCommit };
}

export function readRepositoryCoordinates(directory = root, { floor } = {}) {
  const declaration = JSON.parse(readFileSync(join(directory, declarationPath), "utf8"));
  if (floor === undefined) return repositoryCoordinates(declaration);

  const identity = JSON.parse(readFileSync(join(floor, ".github/forge/repository-identity.json"), "utf8"));
  const declaredName = declaration.owner + "/" + declaration.development;
  if (typeof identity.fullName !== "string" || identity.fullName.toLowerCase() !== declaredName.toLowerCase() || typeof identity.pagesUrl !== "string") {
    throw new Error("The floor checkout must supply the declared development repository and its published Pages URL");
  }
  return repositoryCoordinates({ ...declaration, developmentSite: identity.pagesUrl });
}

// Whitespace separates a trailing YAML comment from the field value.
// A hash inside a URL belongs to the value and is replaced along with it.
function field(text, keyPattern, value) {
  const expression = new RegExp(`^(${keyPattern}:[ \\t]+)([^\\n]+?)([ \\t]+#[^\\n]*|[ \\t]*)$`, "gmu");
  let count = 0;
  const updated = text.replace(expression, (_match, prefix, _old, comment) => {
    count += 1;
    return prefix + value + comment;
  });
  if (count !== 1) throw new Error(`Expected one ${keyPattern} field, found ${count}`);
  return updated;
}

function fields(text, values) {
  for (const [key, value] of Object.entries(values)) text = field(text, key, value);
  return text;
}

function packageMetadata(text, preview) {
  const data = JSON.parse(text);
  const repository = preview.url + ".git", homepage = preview.site + "/", issues = preview.url + "/issues";
  if (data.repository.url === repository && data.homepage === homepage && data.bugs.url === issues) return text;
  data.repository.url = repository;
  data.homepage = homepage;
  data.bugs.url = issues;
  return JSON.stringify(data, null, 2) + "\n";
}

function reusableWorkflow(text, called, coordinates, suppliesCommit = false) {
  const target = `${coordinates.development.fullName}/.github/workflows/${called}.yml@${coordinates.workflowCommit}`;
  const rendered = field(text, "    uses", target);
  return suppliesCommit ? field(rendered, "      testing_sha", coordinates.workflowCommit) : rendered;
}

// This curated guide publishes its three repository coordinates explicitly. Rebase
// references to those exact URL roots in one pass, keeping all linked routes and prose.
function guideLinks(text, preview, development) {
  function declared(pattern) {
    const result = pattern.exec(text);
    if (!result) throw new Error("The guide is missing a repository coordinate");
    return result[1];
  }
  const targets = new Map([
    [declared(/^- Product: (https:\/\/[^\s]+)$/mu), preview.url],
    [declared(/^- Development floor: (https:\/\/[^\s]+)$/mu), development.url],
    [declared(/^- \[Landing page\]\((https:\/\/[^)\s]+?)\/\):/mu), preview.site],
  ]);
  if (targets.size !== 3) throw new Error("The guide must distinguish its public locations");
  const roots = [...targets.keys()].sort((a, b) => b.length - a.length).map(RegExp.escape);
  return text.replace(new RegExp(`(?:${roots.join("|")})(?=[/\\s)#?]|$)`, "gmu"), match => targets.get(match));
}

export function projectRepositoryFiles(directory, coordinates, { write = false } = {}) {
  const { preview, development } = coordinates;
  const security = preview.url + "/blob/main/SECURITY.md";
  const projections = new Map([
    ["CONTRIBUTING.md", text => field(text, "\\[development-guide\\]", development.url + "/blob/main/CONTRIBUTING.md#your-first-contribution")],
    [".github/workflows/promotion-check.yml", text => reusableWorkflow(text, "promotion-gate", coordinates, true)],
    [".github/workflows/release.yml", text => reusableWorkflow(text, "promotion-gate", coordinates, true)],
    [".github/workflows/workflow-failure-issue.yml", text => reusableWorkflow(text, "reusable-workflow-failure", coordinates)],
    [".github/workflows/docs-links.yml", text => field(text, "          repository", development.fullName)],
    ["docs/_config.yml", text => fields(text, {
      url: JSON.stringify(preview.origin), baseurl: JSON.stringify(preview.basePath),
      repository: JSON.stringify(preview.fullName), product_repository: JSON.stringify(preview.fullName),
      repository_url: JSON.stringify(preview.url), testing_url: JSON.stringify(development.url), security_url: JSON.stringify(security),
    })],
    ["CITATION.cff", text => fields(text, { "repository-code": JSON.stringify(preview.url), url: JSON.stringify(preview.site + "/") })],
    ["docs/.well-known/security.txt", text => fields(text, {
      Contact: preview.url + "/security/advisories/new", Canonical: preview.site + "/.well-known/security.txt", Policy: security,
    })],
    [".github/ISSUE_TEMPLATE/config.yml", text => fields(text, {
      "  - name: Security report\n    url": preview.url + "/security/advisories/new",
      "  - name: Questions and ideas\n    url": preview.url + "/discussions",
      "  - name: Documentation\n    url": preview.site + "/",
    })],
    ["docs/llms.txt", text => guideLinks(text, preview, development)],
    ["package.json", text => packageMetadata(text, preview)],
    ["engine/package.json", text => packageMetadata(text, preview)],
  ]);
  const changes = new Map();
  for (const [path, render] of projections) {
    const current = readFileSync(join(directory, path), "utf8");
    const projected = render(current);
    if (current !== projected) changes.set(path, projected);
  }
  if (write) for (const [path, text] of changes) writeFileSync(join(directory, path), text);
  return changes;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [mode, ...extra] = process.argv.slice(2);
  if (extra.length || !["--write", "--check"].includes(mode)) throw new Error("Use --check or --write");
  const changes = projectRepositoryFiles(root, readRepositoryCoordinates(), { write: mode === "--write" });
  if (changes.size) console.error([...changes.keys()].join("\n"));
  if (mode === "--check" && changes.size) process.exitCode = 1;
}
