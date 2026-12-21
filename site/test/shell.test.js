import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

test("sw.js caches every js module of the site", () => {
  const sw = fs.readFileSync(new URL("../sw.js", import.meta.url), "utf8");
  const files = fs.readdirSync(new URL("../js/", import.meta.url)).filter((f) => f.endsWith(".js"));
  assert.deepEqual(files.filter((f) => !sw.includes(`"js/${f}"`)), []);
});
