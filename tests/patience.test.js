import test from "node:test";
import assert from "node:assert/strict";
import { patience, setPatience } from "../src/blocks.js";
import { trial } from "../scripts/rail-stress.js";

// Network 18 of the stress run: a train at a terminal kept finding its way
// unsafe because trains of other routes entered it one after another. Random
// priorities are off here so that the baseline stays the one measured for the
// patience rule; priority aging has its own test in tests/priority.test.js.
test("a train waiting long at a terminal is no longer overtaken for good", () => {
  const usual = patience;
  const plain = (g) => trial(g, 30000, 12000, false);
  try {
    setPatience(Infinity);
    const before = plain(18);
    setPatience(usual);
    const after = plain(18);
    assert.ok(before.longest > 2500, "longest wait was " + before.longest);
    assert.ok(after.longest < 2000, "longest wait is " + after.longest);
    assert.deepEqual(after.stalled, []);
    // The price is a little throughput: newer trains wait their turn.
    assert.ok(after.trips > before.trips * 0.9);
  } finally {
    setPatience(usual);
  }
});
