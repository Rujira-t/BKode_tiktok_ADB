import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("portable runtime cache is content-addressed and does not delete an active target", async () => {
  const source = await readFile(new URL("../scripts/portable_launcher.py", import.meta.url), "utf8");

  assert.match(
    source,
    /f"\{RUNTIME_VERSION\}-\{archive_digest\[:16\]\}"/,
    "each runtime archive must extract to its own digest-specific folder",
  );
  assert.doesNotMatch(
    source,
    /if target\.exists\(\):\s*\n\s*shutil\.rmtree\(target\)/,
    "startup must not delete the runtime that another portable process may be using",
  );
  assert.match(
    source,
    /show_runtime_preparing_notice\(\)/,
    "a fresh runtime extraction must give the user immediate startup feedback",
  );
});
