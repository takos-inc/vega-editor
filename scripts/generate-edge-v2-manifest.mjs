#!/usr/bin/env node
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {readdirSync, readFileSync, statSync, writeFileSync} from 'node:fs';
import {join, relative, resolve, sep} from 'node:path';
import {fileURLToPath} from 'node:url';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const v1ManifestPath = join(root, 'deploy/takoform-edge-v1/artifacts/assets-manifest.json');
const v1AssetsRoot = join(root, 'deploy/takoform-edge-v1/artifacts/assets');
const v2AssetsRoot = join(root, 'deploy/takoform-edge-v2/artifacts/assets');
const outputPath = join(root, 'deploy/takoform-edge-v2/artifacts/assets-manifest.json');
const args = process.argv.slice(2);
const commitIndex = args.indexOf('--asset-commit');
const assetCommit = commitIndex < 0 ? '' : args[commitIndex + 1];
if (!/^[0-9a-f]{40}$/.test(assetCommit ?? '')) {
  throw new Error('usage: node scripts/generate-edge-v2-manifest.mjs --asset-commit <40-character immutable commit SHA>');
}

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const mediaType = (path) => {
  if (path.endsWith('.html')) return 'text/html';
  if (path.endsWith('.css')) return 'text/css';
  if (path.endsWith('.js') || path.endsWith('.mjs')) return 'application/javascript';
  if (path.endsWith('.json')) return 'application/json';
  if (path.endsWith('.ttf')) return 'font/ttf';
  if (path.endsWith('.txt') || path.endsWith('.d.ts')) return 'text/plain';
  if (path.endsWith('.png')) return 'image/png';
  if (path.endsWith('.svg')) return 'image/svg+xml';
  if (path.endsWith('.csv')) return 'text/csv';
  if (path.endsWith('.arrow')) return 'application/vnd.apache.arrow.file';
  if (path.endsWith('.parquet')) return 'application/vnd.apache.parquet';
  if (path.endsWith('.tsv')) return 'text/tab-separated-values';
  return 'application/octet-stream';
};

function localFile(base, assetPath) {
  const fullPath = resolve(base, assetPath);
  if (!fullPath.startsWith(`${resolve(base)}${sep}`)) throw new Error(`unsafe asset path: ${assetPath}`);
  const stat = statSync(fullPath);
  if (!stat.isFile()) throw new Error(`asset is not a regular file: ${assetPath}`);
  return readFileSync(fullPath);
}

function listFiles(directory) {
  const result = [];
  for (const entry of readdirSync(directory, {withFileTypes: true}).sort((a, b) => a.name.localeCompare(b.name))) {
    const fullPath = join(directory, entry.name);
    if (entry.isSymbolicLink()) throw new Error(`symlink is not allowed in static assets: ${fullPath}`);
    if (entry.isDirectory()) result.push(...listFiles(fullPath));
    else if (entry.isFile()) result.push(relative(v2AssetsRoot, fullPath).split(sep).join('/'));
    else throw new Error(`unsupported static asset entry: ${fullPath}`);
  }
  return result;
}

const v1 = JSON.parse(readFileSync(v1ManifestPath, 'utf8'));
if (!Array.isArray(v1.files)) throw new Error('v1 asset manifest has no files array');
const reusable = v1.files.filter((entry) => entry.path !== 'index.html' && !entry.path.startsWith('assets/'));
const reusedBytes = reusable.reduce((sum, entry) => {
  const bytes = localFile(v1AssetsRoot, entry.path);
  if (sha256(bytes) !== entry.sha256) throw new Error(`v1 source digest mismatch: ${entry.path}`);
  if (!entry.url.includes('/ccb704b317336175d09ebf0310495f65f010dd1f/')) {
    throw new Error(`v1 source URL is not pinned to the original immutable artifact commit: ${entry.path}`);
  }
  return sum + bytes.byteLength;
}, 0);

const currentPaths = listFiles(v2AssetsRoot);
const objectFormat = execFileSync('git', ['rev-parse', '--show-object-format'], {cwd: root, encoding: 'utf8'}).trim();
const treeOutput = execFileSync(
  'git',
  ['ls-tree', '-r', '-z', '--full-tree', assetCommit, '--', 'deploy/takoform-edge-v2/artifacts/assets'],
  {cwd: root, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024},
);
const committedBlobs = new Map(
  treeOutput
    .split('\0')
    .filter(Boolean)
    .map((record) => {
      const [metadata, committedPath] = record.split('\t');
      return [committedPath, metadata.split(' ')[2]];
    }),
);
for (const path of currentPaths) {
  const bytes = localFile(v2AssetsRoot, path);
  const gitHeader = Buffer.from(`blob ${bytes.byteLength}\0`);
  const localGitBlob = createHash(objectFormat).update(gitHeader).update(bytes).digest('hex');
  const committedPath = `deploy/takoform-edge-v2/artifacts/assets/${path}`;
  if (committedBlobs.get(committedPath) !== localGitBlob) {
    throw new Error(`asset bytes do not match the immutable commit ${assetCommit}: ${path}`);
  }
}
const currentFiles = currentPaths.map((path) => {
  const bytes = localFile(v2AssetsRoot, path);
  return {
    path,
    url: `https://raw.githubusercontent.com/takos-inc/vega-editor/${assetCommit}/deploy/takoform-edge-v2/artifacts/assets/${path}`,
    sha256: sha256(bytes),
    mediaType: mediaType(path),
  };
});
const files = [...currentFiles, ...reusable];
const seen = new Set();
for (const entry of files) {
  if (seen.has(entry.path)) throw new Error(`duplicate asset path: ${entry.path}`);
  seen.add(entry.path);
}
const totalBytes = reusedBytes + currentPaths.reduce((sum, path) => sum + localFile(v2AssetsRoot, path).byteLength, 0);
if (files.length > 512) throw new Error(`asset count ${files.length} exceeds the Edge v2 limit of 512`);
if (totalBytes > 128 * 1024 * 1024) throw new Error(`asset bytes ${totalBytes} exceed the Edge v2 limit of 128 MiB`);

const manifest = `${JSON.stringify({files}, null, 2)}\n`;
const manifestSha256 = sha256(Buffer.from(manifest));
if (!args.includes('--check-only')) writeFileSync(outputPath, manifest);
console.log(JSON.stringify({outputPath, assetCommit, files: files.length, currentFiles: currentFiles.length, reusedFiles: reusable.length, bytes: totalBytes, manifestSha256, checkOnly: args.includes('--check-only')}, null, 2));
