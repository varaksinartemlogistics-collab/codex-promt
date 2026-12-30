import test from "node:test";
import assert from "node:assert/strict";
import { addJunction, removeJunction } from "../src/junctions.js";
import { build, buy, demolish, newGame, step } from "../src/sim.js";
import { decode, encode } from "../src/storage.js";
import { riverX } from "../src/river.js";

test("road and rail routes cross a saved transit node without stopping", () => {
  for (const mode of ["road", "rail"]) {
    const g = newGame(1950);
    const spare = addJunction(g, mode, { x: -55, z: -30 });
    const node = addJunction(g, mode, { x: -29, z: 1 });
    const first = build(g, 1, node, mode);
    build(g, node, 2, mode);
    const line = buy(g, 1, 2, mode);
    assert.deepEqual(line.path, [1, node, 2]);
    assert.throws(
      () => build(g, node, 4, mode === "road" ? "rail" : "road"),
      /другого вида/,
    );
    assert.throws(() => buy(g, 1, node, mode));
    assert.throws(() => demolish(g, first), /№1/);
    assert.throws(() => removeJunction(g, node), /примыкающие/);
    for (let i = 0; i < 80; i++) step(g);
    removeJunction(g, spare);
    assert.deepEqual(g.lines[0].path, [1, node - 1, 2]);
    assert.equal(g.lines[0].distance, line.distance);
    assert.equal(g.lines[0].load, line.load);
    const restored = decode(encode(g));
    for (let i = 0; i < 300; i++) {
      step(g);
      step(restored);
    }
    assert.deepEqual(restored, g);
    assert.ok(g.lines[0].trips > 0);
    assert.equal(g.sites[node - 1].stock, undefined);
  }
});

test("reject wet, duplicate and forged junctions", () => {
  const g = newGame(1950);
  assert.throws(() => addJunction(g, "rail", { x: riverX(10), z: 10 }), /сушу/);
  const a = addJunction(g, "road", { x: -29, z: 1 });
  assert.throws(() => addJunction(g, "rail", { x: -29, z: 1 }), /сушу/);
  g.sites[a].name = "<script>";
  assert.throws(() => encode(g));
});

test("trains on different approaches reserve their common junction", () => {
  const g = newGame(1950);
  const node = addJunction(g, "rail", { x: -29, z: 1 });
  for (const i of [1, 2, 4, 5]) build(g, i, node, "rail", 0);
  const first = buy(g, 1, 2, "rail");
  for (let i = 0; i < 9; i++) step(g);
  const second = buy(g, 4, 5, "rail");
  let queued = false;
  for (let i = 0; i < 600; i++) {
    step(g);
    assert.ok(first.wait || second.wait);
    queued ||= second.queuedAt != null;
  }
  assert.ok(queued && first.trips > 0 && second.trips > 0);
});
