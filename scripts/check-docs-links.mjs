#!/usr/bin/env node
/**
 * Check relative Markdown links without a network request.
 *
 * Absolute site URLs and http(s) links are the Pages deployment's concern; this
 * gate catches the common, local failures: a repository-relative link to a file
 * that no longer exists, and a `#fragment` that no heading in its target owns.
 * The fragment rule uses the heading slugs a Markdown renderer derives, so a
 * link to `MERGE-GUIDE.md#no-such-section` is refused instead of passing on the
 * file's existence alone. Run it from the repository root.
 */
import { execFileSync } from "node:child_process";
import { readFileSync, statSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// Jekyll expands this variable to the product repository. Historical revisions
// and links to the development repository have their own source trees.
const linkPattern = /\[[^\]]*\]\((?:\{\{\s*site\.repository_url\s*\}\}\/(blob|tree)\/(?:main|HEAD)\/)?([^)\s]+)(?:\s+"[^"]*")?\)/gu;

/**
 * The anchor a Markdown renderer derives from a heading (GitHub's slug rule:
 * lowercase, inline formatting removed, punctuation dropped, each whitespace
 * character replaced by one hyphen). The one derivation this checker uses.
 */
export function slugifyHeading(text) {
  return text
    .trim()
    .toLowerCase()
    .replace(/`([^`]*)`/gu, "$1")
    .replace(/\[([^\]]*)\]\([^)]*\)/gu, "$1")
    .replace(/[*_~]/gu, "")
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    // GitHub replaces each whitespace character with one hyphen; a removed
    // em dash therefore leaves the two hyphens its surrounding spaces made.
    .replace(/\s/gu, "-");
}

/** Every `#anchor` the Markdown headings in `markdown` declare. */
export function headingAnchors(markdown) {
  const anchors = new Set();
  const seen = new Map();
  let fenced = false;
  for (const line of markdown.split(/\r?\n/u)) {
    if (/^\s*(?:```|~~~)/u.test(line)) {
      fenced = !fenced;
      continue;
    }
    if (fenced) continue;
    const match = /^#{1,6}\s+(.+?)\s*#*\s*$/u.exec(line);
    if (match === null) continue;
    const slug = slugifyHeading(match[1]);
    if (slug.length === 0) continue;
    // A repeated heading gets GitHub's `-1`, `-2`, … suffix.
    const count = seen.get(slug) ?? 0;
    anchors.add(count === 0 ? slug : `${slug}-${count}`);
    seen.set(slug, count + 1);
  }
  return anchors;
}

function decodeFragment(fragment) {
  try {
    return decodeURIComponent(fragment);
  } catch {
    return fragment;
  }
}

/**
 * Every missing file or heading anchor in `files` (repository-relative to
 * `root`). `files` defaults to the tracked Markdown population; a caller may
 * pass an explicit list (the planted-link test does).
 */
export function checkDocsLinks({ root = process.cwd(), files } = {}) {
  const documents = files ?? execFileSync("git", ["ls-files", "*.md"], { cwd: root, encoding: "utf8" }).split("\n").filter(Boolean);
  const anchorCache = new Map();
  const anchorsOf = (absolute) => {
    let anchors = anchorCache.get(absolute);
    if (anchors === undefined) {
      anchors = headingAnchors(readFileSync(absolute, "utf8"));
      anchorCache.set(absolute, anchors);
    }
    return anchors;
  };
  const missing = [];
  for (const file of documents) {
    const text = readFileSync(resolve(root, file), "utf8");
    for (const match of text.matchAll(linkPattern)) {
      const [, kind, target] = match;
      if (["http://", "https://", "mailto:", "/", "{"].some((prefix) => target.startsWith(prefix))) continue;
      if (target.startsWith("#")) {
        const anchor = decodeFragment(target.slice(1));
        if (anchor.length > 0 && !anchorsOf(resolve(root, file)).has(anchor)) {
          missing.push(`${file}: ${target} (no heading in ${file} has that anchor)`);
        }
        continue;
      }
      const hash = target.indexOf("#");
      const fragment = hash === -1 ? "" : decodeFragment(target.slice(hash + 1));
      const path = (hash === -1 ? target : target.slice(0, hash)).split("?")[0];
      if (path.length === 0) continue;
      const localPath = kind ? decodeFragment(path) : path;
      if (kind && (localPath.startsWith("/") || localPath.split("/").includes(".."))) {
        missing.push(`${file}: ${target} (invalid repository path)`);
        continue;
      }
      const absolute = resolve(kind ? root : dirname(resolve(root, file)), localPath);
      const entry = statSync(absolute, { throwIfNoEntry: false });
      if (!entry) {
        missing.push(`${file}: ${target} (missing target)`);
        continue;
      }
      if (kind === "blob" && !entry.isFile()) {
        missing.push(`${file}: ${target} (expected a file)`);
        continue;
      }
      if (kind === "tree" && !entry.isDirectory()) {
        missing.push(`${file}: ${target} (expected a directory)`);
        continue;
      }
      if (fragment.length > 0 && entry.isFile() && localPath.endsWith(".md") && !anchorsOf(absolute).has(fragment)) {
        missing.push(`${file}: ${target} (no heading in ${path} has that anchor)`);
      }
    }
  }
  return { files: documents, missing };
}

const invokedDirectly = process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) {
  const { files, missing } = checkDocsLinks();
  if (missing.length === 0) {
    console.log(`docs links: clean (${files.length} Markdown files)`);
  } else {
    console.error(`docs links: ${missing.length} missing target(s)`);
    for (const entry of missing) console.error(`  ${entry}`);
    process.exitCode = 1;
  }
}
