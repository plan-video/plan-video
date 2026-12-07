// kill-read.mjs is the part of apps/web/src/lib/kill-read.ts that finds killfeed entries, bundled for Node, so
// a scan reads Valorant's killfeed the way Find kills does in the browser. Run after changing it and commit the
// result: the server only imports the file, so deploying needs no build.

import { readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const here = dirname(fileURLToPath(import.meta.url));
const lib = resolve(here, "../../../apps/web/src/lib");
const out = resolve(here, "../kill-read.mjs");
const check = process.argv.includes("--check");

const result = await build({
  stdin: { contents: 'export { createTracker, measureColumn, readRows, sameVictim } from "./kill-read.ts";', resolveDir: lib, sourcefile: "kill-read-entry.ts", loader: "ts" },
  outfile: out,
  // Source comments are relative to this, so the output is the same from any folder.
  absWorkingDir: resolve(here, "../../.."),
  bundle: true,
  format: "esm",
  platform: "node",
  target: "node22",
  legalComments: "none",
  banner: {
    js: [
      "/* This Source Code Form is subject to the terms of the Mozilla Public",
      " * License, v. 2.0. If a copy of the MPL was not distributed with this",
      " * file, You can obtain one at http://mozilla.org/MPL/2.0/. */",
      "",
      "// Built by scripts/build-kill-read.mjs from apps/web/src/lib/kill-read.ts. Don't edit: run `node services/clips/scripts/build-kill-read.mjs`.",
    ].join("\n"),
  },
  logLevel: "warning",
  write: false,
});
const built = result.outputFiles[0].text;

if (check) {
  const current = await readFile(out, "utf8").catch(() => "");
  if (current !== built) {
    console.error("services/clips/kill-read.mjs is out of date with the app. Run `node services/clips/scripts/build-kill-read.mjs` and commit it.");
    process.exit(1);
  }
} else {
  await writeFile(out, built);
  console.log(`Wrote ${out}`);
}
