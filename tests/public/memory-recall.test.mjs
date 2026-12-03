import assert from "node:assert/strict";
import { chmodSync, copyFileSync, mkdtempSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

test("Prompt recall ranks decrypted memories for the authenticated user", async (t) => {
  const directory = mkdtempSync(join(homedir(), ".bridlewise-recall-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const config = join(directory, "config.json");
  copyFileSync(new URL("../../engine/bridlewise.config.json", import.meta.url), config);
  chmodSync(config, 0o600);
  const { resetServerConfig } = await import("../../server/kernel/config.ts");
  resetServerConfig({
    HARNESS_CONFIG_PATH: config,
    HARNESS_WEB_DB_PATH: ":memory:",
    HARNESS_WEB_TIMELINE_DB_PATH: join(directory, "timeline.db"),
  });

  const { storeProvenance, retrieveRelevantMemories } = await import("../../server/context/memory-bridge.ts");
  const { getTimelineStore } = await import("../../server/observability/timeline-bridge.ts");
  const timeline = getTimelineStore();
  const owner = "user-native-prompt-recall";
  try {
    const save = (content, tier, userId) => storeProvenance(content, { source: "user", how: "manual", userId }, tier);
    const decoy = save("cobalt willow", "short-term", owner);
    const target = save("cobalt-willow harbor lantern", "long-term", owner);
    save("cobalt willow harbor", "short-term", "other-native-prompt-recall");

    const prompt = "cobalt willow harbor";
    const recalled = retrieveRelevantMemories(prompt, 1, owner);
    assert.equal(recalled.length, 1);
    const [result] = recalled;
    assert.equal(result.id, target);
    assert.equal(result.content, "cobalt-willow harbor lantern");
    assert.equal(result.tier, "long-term");
    assert.ok(result.score > 0);
    assert.deepEqual(retrieveRelevantMemories(prompt, 2, owner).map((entry) => entry.id), [target, decoy]);
    for (const text of ["unmatched", "...", ""]) assert.deepEqual(retrieveRelevantMemories(text, 2, owner), []);
    assert.deepEqual(retrieveRelevantMemories("cobalt", 0, owner), []);
    assert.throws(() => retrieveRelevantMemories("", 1, ""), { code: "memory_user_required" });
  } finally {
    timeline.close();
  }
});
