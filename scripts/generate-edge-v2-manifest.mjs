#!/usr/bin/env node
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { lstatSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const v1ManifestPath = join(root, "deploy/takoform-edge-v1/artifacts/assets-manifest.json");
const v1AssetsRoot = join(root, "deploy/takoform-edge-v1/artifacts/assets");
const v2AssetsRoot = join(root, "deploy/takoform-edge-v2/artifacts/assets");
const defaultOutput = join(root, "deploy/takoform-edge-v2/artifacts/assets-manifest.json");
const v1Commit = "ccb704b317336175d09ebf0310495f65f010dd1f";
const args = process.argv.slice(2);
const valueOptions = new Set(["--plan-output", "--asset-commit", "--built-root", "--output"]);
const seenOptions = new Set();
for (let index = 0; index < args.length; index += 1) {
  const name = args[index];
  if (seenOptions.has(name) || (name !== "--check-only" && !valueOptions.has(name))) {
    throw new Error(`unknown or duplicate option: ${name}`);
  }
  seenOptions.add(name);
  if (valueOptions.has(name)) {
    if (!args[index + 1] || args[index + 1].startsWith("--")) throw new Error(`${name} requires a value`);
    index += 1;
  }
}

function argument(name) {
  const index = args.indexOf(name);
  if (index < 0) return undefined;
  const value = args[index + 1];
  if (!value || value.startsWith("--")) throw new Error(`${name} requires a value`);
  return value;
}

const planOutput = argument("--plan-output");
const assetCommit = argument("--asset-commit");
const builtRoot = resolve(argument("--built-root") ?? join(root, "dist"));
const outputPath = resolve(argument("--output") ?? defaultOutput);
const checkOnly = args.includes("--check-only");
if ((!planOutput && !/^[0-9a-f]{40}$/.test(assetCommit ?? "")) || (planOutput && (assetCommit || checkOnly))) {
  throw new Error(
    "usage: --plan-output <path> [--built-root <path>] OR --asset-commit <sha> [--built-root <path>] [--output <path>] [--check-only]",
  );
}
if (planOutput && args.includes("--output")) throw new Error("--output applies only to a committed manifest");
if (planOutput && resolve(planOutput).startsWith(`${join(root, "deploy")}${sep}`)) {
  throw new Error("a preview plan must be written outside deploy/");
}

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const mediaType = (path) => {
  if (path.endsWith(".html")) return "text/html";
  if (path.endsWith(".css")) return "text/css";
  if (path.endsWith(".js") || path.endsWith(".mjs")) return "application/javascript";
  if (path.endsWith(".json")) return "application/json";
  if (path.endsWith(".ttf")) return "font/ttf";
  if (path.endsWith(".txt") || path.endsWith(".d.ts")) return "text/plain";
  if (path.endsWith(".png")) return "image/png";
  if (path.endsWith(".svg")) return "image/svg+xml";
  if (path.endsWith(".csv")) return "text/csv";
  if (path.endsWith(".arrow")) return "application/vnd.apache.arrow.file";
  if (path.endsWith(".parquet")) return "application/vnd.apache.parquet";
  if (path.endsWith(".tsv")) return "text/tab-separated-values";
  return "application/octet-stream";
};

function localFile(base, assetPath) {
  const fullPath = resolve(base, assetPath);
  if (!fullPath.startsWith(`${resolve(base)}${sep}`)) throw new Error(`unsafe asset path: ${assetPath}`);
  if (lstatSync(fullPath).isSymbolicLink() || !statSync(fullPath).isFile()) {
    throw new Error(`asset is not a regular file: ${assetPath}`);
  }
  return readFileSync(fullPath);
}

function listFiles(directory, base) {
  const result = [];
  for (const entry of readdirSync(directory, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const fullPath = join(directory, entry.name);
    if (entry.isSymbolicLink()) throw new Error(`symlink is not allowed in static assets: ${fullPath}`);
    if (entry.isDirectory()) result.push(...listFiles(fullPath, base));
    else if (entry.isFile()) result.push(relative(base, fullPath).split(sep).join("/"));
    else throw new Error(`unsupported static asset entry: ${fullPath}`);
  }
  return result;
}

function menuNames(value, names = new Set()) {
  if (Array.isArray(value)) {
    for (const entry of value) {
      if (entry && typeof entry.name === "string") names.add(entry.name);
      else menuNames(entry, names);
    }
  } else if (value && typeof value === "object") {
    for (const entry of Object.values(value)) menuNames(entry, names);
  }
  return names;
}

// Select the files the application actually requests. Individual example specs
// are stored in two exact-text catalogs; every menu thumbnail remains separate.
const selectedPaths = [
  "index.html",
  ...listFiles(join(builtRoot, "assets"), builtRoot),
  ...listFiles(join(builtRoot, "licenses"), builtRoot),
  ...listFiles(join(builtRoot, "data"), builtRoot),
];
const missingOldExamples = {};
const v1 = JSON.parse(readFileSync(v1ManifestPath, "utf8"));
if (!Array.isArray(v1.files)) throw new Error("v1 asset manifest has no files array");
const v1ByPath = new Map(v1.files.map((entry) => [entry.path, entry]));

for (const { mode, extension, image } of [
  { mode: "vega", extension: "vg", image: "vg" },
  { mode: "vega-lite", extension: "vl", image: "vl" },
]) {
  const specDirectory = join(builtRoot, "spec", mode);
  const catalogPath = `spec/${mode}/catalog.json`;
  const catalog = JSON.parse(localFile(builtRoot, catalogPath));
  if (!catalog || typeof catalog !== "object" || Array.isArray(catalog)) throw new Error(`invalid catalog: ${mode}`);
  const specs = listFiles(specDirectory, builtRoot).filter((path) => path.endsWith(`.${extension}.json`));
  if (Object.keys(catalog).length !== specs.length) throw new Error(`catalog is incomplete: ${mode}`);
  for (const path of specs) {
    const name = path.slice(`spec/${mode}/`.length, -`.${extension}.json`.length);
    if (catalog[name] !== localFile(builtRoot, path).toString("utf8")) throw new Error(`catalog text differs: ${path}`);
  }
  selectedPaths.push(catalogPath);
  const menu = JSON.parse(localFile(builtRoot, `spec/${mode}/index.json`));
  const names = [...menuNames(menu)].sort();
  missingOldExamples[mode] = names.filter((name) => !v1ByPath.has(`spec/${mode}/${name}.${extension}.json`));
  for (const name of names) {
    if (!/^[A-Za-z0-9_-]+$/.test(name) || !Object.hasOwn(catalog, name)) {
      throw new Error(`invalid menu example: ${mode}/${name}`);
    }
    selectedPaths.push(`images/examples/${image}/${name}.${image}.png`);
  }
}

const paths = [...new Set(selectedPaths)].sort();
if (paths.length !== selectedPaths.length) throw new Error("duplicate selected asset path");
const newFiles = [];
const reusedFiles = [];
let totalBytes = 0;
for (const path of paths) {
  const bytes = localFile(builtRoot, path);
  const digest = sha256(bytes);
  totalBytes += bytes.length;
  const old = v1ByPath.get(path);
  if (old?.sha256 === digest) {
    const oldBytes = localFile(v1AssetsRoot, path);
    const expectedUrl = `https://raw.githubusercontent.com/takos-inc/vega-editor/${v1Commit}/deploy/takoform-edge-v1/artifacts/assets/${path}`;
    if (sha256(oldBytes) !== digest || old.url !== expectedUrl) {
      throw new Error(`v1 source does not match its immutable manifest: ${path}`);
    }
    reusedFiles.push(old);
  } else {
    newFiles.push({ path, sha256: digest, bytes: bytes.length, mediaType: mediaType(path) });
  }
}
if (paths.length > 512) throw new Error(`asset count ${paths.length} exceeds the Edge v2 limit of 512`);
if (totalBytes > 128 * 1024 * 1024) throw new Error(`asset bytes ${totalBytes} exceed the Edge v2 limit of 128 MiB`);

const summary = {
  files: paths.length,
  newFiles: newFiles.length,
  reusedFiles: reusedFiles.length,
  bytes: totalBytes,
  missingOldExamples: Object.fromEntries(
    Object.entries(missingOldExamples).map(([mode, names]) => [mode, names.length]),
  ),
};
if (planOutput) {
  const plan = { builtRoot, summary, missingOldExamples, newFiles, reusedFiles };
  writeFileSync(resolve(planOutput), `${JSON.stringify(plan, null, 2)}\n`);
  console.log(JSON.stringify({ ...summary, planOutput: resolve(planOutput) }, null, 2));
  process.exit(0);
}

// A release manifest may refer only to exact bytes in the selected commit.
// Reject both missing assets and stale files left in the candidate directory.
const currentPaths = listFiles(v2AssetsRoot, v2AssetsRoot);
const expectedCurrent = newFiles.map((file) => file.path);
const actual = new Set(currentPaths);
const expected = new Set(expectedCurrent);
const missing = expectedCurrent.filter((path) => !actual.has(path));
const extra = currentPaths.filter((path) => !expected.has(path));
if (missing.length || extra.length)
  throw new Error(`candidate assets differ: missing=${missing.slice(0, 5)} extra=${extra.slice(0, 5)}`);
const objectFormat = execFileSync("git", ["rev-parse", "--show-object-format"], { cwd: root, encoding: "utf8" }).trim();
const treeOutput = execFileSync(
  "git",
  ["ls-tree", "-r", "-z", "--full-tree", assetCommit, "--", "deploy/takoform-edge-v2/artifacts/assets"],
  { cwd: root, encoding: "utf8", maxBuffer: 8 * 1024 * 1024 },
);
const committedBlobs = new Map(
  treeOutput
    .split("\0")
    .filter(Boolean)
    .map((record) => {
      const [metadata, committedPath] = record.split("\t");
      return [committedPath, metadata.split(" ")[2]];
    }),
);
const currentFiles = newFiles.map((file) => {
  const bytes = localFile(v2AssetsRoot, file.path);
  if (sha256(bytes) !== file.sha256) throw new Error(`candidate asset differs from build: ${file.path}`);
  const header = Buffer.from(`blob ${bytes.length}\0`);
  const gitBlob = createHash(objectFormat).update(header).update(bytes).digest("hex");
  if (committedBlobs.get(`deploy/takoform-edge-v2/artifacts/assets/${file.path}`) !== gitBlob) {
    throw new Error(`asset bytes do not match immutable commit ${assetCommit}: ${file.path}`);
  }
  return {
    path: file.path,
    url: `https://raw.githubusercontent.com/takos-inc/vega-editor/${assetCommit}/deploy/takoform-edge-v2/artifacts/assets/${file.path}`,
    sha256: file.sha256,
    mediaType: file.mediaType,
  };
});
const files = [...currentFiles, ...reusedFiles].sort((a, b) => a.path.localeCompare(b.path));
const manifest = `${JSON.stringify({ files }, null, 2)}\n`;
const manifestSha256 = sha256(Buffer.from(manifest));
if (!checkOnly) writeFileSync(outputPath, manifest);
console.log(JSON.stringify({ ...summary, outputPath, assetCommit, manifestSha256, checkOnly }, null, 2));
