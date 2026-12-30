#!/usr/bin/env node
import { readFileSync, readdirSync, existsSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const modes = [
  { name: "vega", extension: "vg", image: "vg" },
  { name: "vega-lite", extension: "vl", image: "vl" },
];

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

for (const mode of modes) {
  const directory = join(root, "public/spec", mode.name);
  const sourceFiles = readdirSync(directory)
    .filter((file) => file.endsWith(`.${mode.extension}.json`))
    .sort();
  const catalog = Object.fromEntries(
    sourceFiles.map((file) => [
      file.slice(0, -`.${mode.extension}.json`.length),
      readFileSync(join(directory, file), "utf8"),
    ]),
  );
  const menu = JSON.parse(readFileSync(join(directory, "index.json"), "utf8"));
  const names = menuNames(menu);
  for (const name of names) {
    if (!/^[A-Za-z0-9_-]+$/.test(name)) throw new Error(`unsafe menu example name: ${mode.name}/${name}`);
    if (!Object.hasOwn(catalog, name)) throw new Error(`menu example has no spec: ${mode.name}/${name}`);
    if (!existsSync(join(root, `public/images/examples/${mode.image}/${name}.${mode.image}.png`))) {
      throw new Error(`menu example has no thumbnail: ${mode.name}/${name}`);
    }
  }
  writeFileSync(join(directory, "catalog.json"), `${JSON.stringify(catalog)}\n`);
  console.log(`${mode.name}: ${sourceFiles.length} specs, ${names.size} menu images`);
}
