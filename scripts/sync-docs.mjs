#!/usr/bin/env node
/**
 * Project the development floor's documentation into this product tree.
 *
 * The floor is the source of record for every shared document. The product is
 * a projection, and a projection that is edited by hand drifts silently — the
 * roadmap count is the classic case. This script owns the copy:
 *
 *   node scripts/sync-docs.mjs --floor ../bridlewise-public-testing --check
 *   node scripts/sync-docs.mjs --floor ../bridlewise-public-testing --write
 *
 * What it does for each document the floor and the product share:
 *   - takes the floor's PROSE (the product keeps its own Jekyll front matter);
 *   - rewrites relative Markdown links to the product site URL the reader will
 *     land on (a raw `.md` link is correct on GitHub and a 404 on the site);
 *   - leaves a document the product does not publish pointing at the floor.
 *
 * Product-only documents are untouched, and a shared document whose prose
 * already matches is not rewritten.
 */
import { readRepositoryCoordinates } from "./repository-coordinates.mjs";
import { existsSync, readFileSync, writeFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";

const args = process.argv.slice(2);
const value = (flag) => { const i = args.indexOf(flag); return i >= 0 ? args[i + 1] : undefined; };
const floor = resolve(value("--floor") ?? "../bridlewise-public-testing");
const write = args.includes("--write");
const check = args.includes("--check") || !write;
const root = process.cwd();
const floorDocs = join(floor, "docs");
const productDocs = join(root, "docs");

if (!existsSync(floorDocs)) {
  console.error(`sync-docs: the floor tree was not found at ${floorDocs}`);
  process.exit(2);
}

const repositories = readRepositoryCoordinates(root, { floor });

const walk = (dir, out = []) => {
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) walk(path, out);
    else if (entry.endsWith(".md")) out.push(path);
  }
  return out;
};
const stripFrontMatter = (text) => {
  const opening = /^---[ \t]*\r?\n/u.exec(text);
  if (!opening) return { front: "", body: text };
  const delimiter = /^---[ \t]*\r?(?:\n|$)/gmu;
  delimiter.lastIndex = opening[0].length;
  if (!delimiter.exec(text)) return { front: "", body: text };
  return { front: text.slice(0, delimiter.lastIndex), body: text.slice(delimiter.lastIndex).replace(/^(?:\r?\n)+/u, "") };
};

function scalar(front, name, targetRel) {
  const matches = [...front.matchAll(new RegExp("^" + name + ":[ \\t]*(.*)$", "gmu"))];
  if (matches.length > 1) throw new Error("Duplicate " + name + " in " + targetRel);
  if (matches.length === 0) return undefined;
  // Page controls are single scalar values. A YAML comment begins after
  // whitespace; unsupported quoting or a multiline value cannot supply a URL.
  const value = /^(?:"([^"\\\s#]+)"|'([^'\\\s#]+)'|([^\s#"'\\]+))(?:[ \t]+#.*)?$/u.exec(matches[0][1].trim());
  if (!value) throw new Error("Invalid " + name + " in " + targetRel);
  return value[1] ?? value[2] ?? value[3];
}

function publishedPermalink(front, targetRel) {
  const published = scalar(front, "published", targetRel)?.toLowerCase();
  if (published === "false") return undefined;
  if (published !== undefined && published !== "true") throw new Error("Invalid published flag in " + targetRel);
  const permalink = scalar(front, "permalink", targetRel);
  if (permalink === undefined) return undefined;
  const unsafeSegment = permalink.split("/").some(segment => {
    const decoded = decodeURIComponent(segment);
    return decoded === "." || decoded === ".." || /[/\\]/u.test(decoded);
  });
  if (!/^\/(?!\/)[^\s?#\\]*$/u.test(permalink) || unsafeSegment) throw new Error("Invalid permalink in " + targetRel);
  return permalink;
}

function readPages(directory) {
  const pages = new Map();
  const routes = new Map();
  for (const file of walk(directory)) {
    const name = relative(directory, file).split(sep).join("/");
    const { front, body } = stripFrontMatter(readFileSync(file, "utf8"));
    const route = publishedPermalink(front, name);
    if (route !== undefined) {
      if (routes.has(route)) throw new Error(`Ambiguous permalink ${route} in ${routes.get(route)} and ${name}`);
      routes.set(route, name);
    }
    pages.set(name, { front, body, route });
  }
  return { pages, routes };
}

const floorPages = readPages(floorDocs).pages;
const product = readPages(productDocs);
function productPage(name, route) {
  const sameName = product.pages.has(name) ? name : undefined;
  const sameRoute = product.routes.get(route);
  if (sameName && sameRoute && sameName !== sameRoute) {
    throw new Error(`Ambiguous product pages for ${name}: ${sameName} by name and ${sameRoute} by permalink`);
  }
  return sameName ?? sameRoute;
}

const destinations = new Map();
const sources = new Map();
for (const [source, page] of floorPages) {
  const dest = productPage(source, page.route);
  if (!dest) continue;
  if (sources.has(dest)) throw new Error(`Ambiguous floor pages for ${dest}: ${sources.get(dest)} and ${source}`);
  destinations.set(source, dest);
  sources.set(dest, source);
}

// Floor and tracker pages with a published permalink are readable on the development site.
function floorTarget(name) {
  if (name.startsWith("floor/") || name.startsWith("trackers/")) {
    const page = floorPages.get(name);
    if (!page) throw new Error(`Missing floor document ${name}`);
    if (page.route) return repositories.development.site + page.route;
  }
  return `${repositories.development.url}/blob/main/docs/${name}`;
}

const productHome = productPage("index.md", "/");
// These pages describe tools, policies or release steps specific to the product.
const adaptations = [
  ["cli.md", "/cli/", "the product's CLI reference names only commands it ships"],
  ["testing.md", "/testing/", "the product's test prerequisites differ (no perf profile)"],
  ["shipping.md", "/shipping/", "the product's release workflow differs from the floor's"],
  ["security.md", "/security/", "the product documents its commit tools, reporting policy and roadmap"],
];
const productAdapted = new Map(adaptations.map(([name, route, reason]) => [productPage(name, route) ?? name, reason]));

// Copy the whole contributor template so Jekyll uses this site's own coordinates.
const contributorFile = "humans.txt";
const contributorTemplate = readFileSync(join(floorDocs, contributorFile), "utf8");
const contributorTarget = join(productDocs, contributorFile);
const contributorPage = stripFrontMatter(contributorTemplate);
if (/^[ \t]*Contact:[ \t]*\{\{-?[ \t]*site\./mu.test(contributorPage.body)
    && scalar(contributorPage.front, "layout", contributorFile) !== "none") {
  throw new Error("The templated contact in humans.txt needs Jekyll front matter with layout: none.");
}

const drift = [];
function projectChanged(name, text) {
  drift.push(name);
  if (write) writeFileSync(join(productDocs, name), text);
}

if (!existsSync(contributorTarget) || readFileSync(contributorTarget, "utf8") !== contributorTemplate) {
  projectChanged(contributorFile, contributorTemplate);
}
for (const [source, dest] of destinations) {
  if (dest === productHome || productAdapted.has(dest)) continue;
  const file = join(floorDocs, source);
  const target = join(productDocs, dest);
  const { front, body } = product.pages.get(dest);
  // Jekyll resolves Markdown links from the destination document's location.
  const floorBody = floorPages.get(source).body.replace(
    /(\]\()([^\s)#?]+)([?#][^\s)]*)?(?=\s+["']|\))/gu,
    (whole, open, href, suffix = "") => {
      if (/^(?:[a-z][a-z0-9+.-]*:|\/|<|\{)/iu.test(href)) return whole;
      const targetRel = relative(floorDocs, resolve(dirname(file), href)).split(sep).join("/");
      const productName = destinations.get(targetRel) ?? targetRel;
      if (href.endsWith(".md") && !product.pages.has(productName)) return `${open}${floorTarget(targetRel)}${suffix}`;
      const productFile = resolve(productDocs, productName);
      if (resolve(dirname(target), href) === productFile) return whole;
      const link = relative(dirname(target), productFile).split(sep).join("/") || ".";
      return `${open}${link}${href.endsWith("/") ? "/" : ""}${suffix}`;
    },
  );
  if (floorBody.trimEnd() === body.trimEnd()) continue;
  projectChanged(dest, `${front}${front === "" ? "" : "\n"}${floorBody.trimEnd()}\n`);
}
if (check) {
  for (const [dest, why] of productAdapted) {
    const source = sources.get(dest);
    const origin = source && source !== dest ? ` (development source ${source})` : "";
    console.log(`The product adapts ${dest} because ${why}${origin}`);
  }
  if (drift.length === 0) console.log(`Checked ${product.pages.size} product pages and the contributor directory, 0 drifted`);
  else {
    console.error(`sync-docs: ${drift.length} document(s) drifted from the floor:`);
    for (const rel of drift) console.error(`  ${rel}`);
    process.exit(1);
  }
} else {
  console.log(`Projected ${drift.length} ${drift.length === 1 ? "document" : "documents"} from the development floor.`);
}
