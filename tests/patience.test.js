import test from "node:test";
import assert from "node:assert/strict";
import { patience, setPatience } from "../src/blocks.js";
import { trial } from "../scripts/rail-stress.js";

// Network 18 of the stress run: a train at a terminal kept finding its way
// unsafe because trains of other routes entered it one after another.
test("a train waiting long at a terminal is no longer overtaken for good", () => {
  const usual = patience;
  try {
    setPatience(Infinity);
    const before = trial(18);
    setPatience(usual);
    const after = trial(18);
    assert.ok(before.longest > 2500, "longest wait was " + before.longest);
    assert.ok(after.longest < 2000, "longest wait is " + after.longest);
    assert.deepEqual(after.stalled, []);
    // The price is a little throughput: newer trains wait their turn.
    assert.ok(after.trips > before.trips * 0.9);
  } finally {
    setPatience(usual);
  }
});
