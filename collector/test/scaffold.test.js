import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const pkg = JSON.parse(
  readFileSync(new URL("../../package.json", import.meta.url), "utf8")
);

test("package.json is an ES module project on Node >=22", () => {
  assert.equal(pkg.type, "module");
  assert.ok(pkg.engines.node.startsWith(">=22"));
});

test("package.json has the four scripts", () => {
  for (const name of ["test", "collect", "seed", "serve"]) {
    assert.ok(pkg.scripts[name], `missing script: ${name}`);
  }
});
