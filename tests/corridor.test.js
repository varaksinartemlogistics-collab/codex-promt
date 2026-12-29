import test from "node:test";
import assert from "node:assert/strict";
import * as T from "three";
import { createWorld } from "../src/world.js";
import { newGame, build } from "../src/sim.js";
import { alignment } from "../src/alignment.js";
import { clearance } from "../src/planning.js";
import { network, affectedTrees } from "../src/network.js";
import { encode, decode } from "../src/storage.js";
test("curved rail clears trees, then reload reproduces the same corridor", () => {
  const game = newGame(1950);
  function sceneFor(g) {
    const scene = new T.Scene();
    createWorld(scene, g.seed, g.sites);
    const update = network({ scene, renderer: { shadowMap: {} } }, g);
    update();
    const counts = () =>
      scene.children.filter((m) => m.userData.clearable).map((m) => m.count);
    return { update, counts };
  }
  const first = sceneFor(game);
  const before = first.counts();
  build(game, 6, 3, "rail", -0.12);
  first.update();
  assert.ok(first.counts().some((n, i) => n < before[i]));
  assert.deepEqual(sceneFor(decode(encode(game))).counts(), first.counts());
});

test("the tree count previews exactly what construction removes, preserving the rest", () => {
  const g = newGame(1950);
  const scene = new T.Scene();
  createWorld(scene, g.seed, g.sites);
  const update = network({ scene, renderer: { shadowMap: {} } }, g);
  update();
  const trunks = scene.children.find((m) => m.userData.trunks);
  function positions() {
    const result = new Set(),
      m = new T.Matrix4();
    for (let i = 0; i < trunks.count; i++) {
      trunks.getMatrixAt(i, m);
      result.add([m.elements[12], m.elements[14]].join(","));
    }
    return result;
  }
  const path = alignment(g, build(g, 6, 3, "rail", -0.12));
  const before = positions();
  const trees = affectedTrees(scene, path);
  assert.ok(trees > 0);
  assert.deepEqual(positions(), before);
  update();
  const after = positions();
  assert.equal(before.size - after.size, trees);
  assert.equal(affectedTrees(scene, path), 0);
  for (const key of before) {
    const [x, z] = key.split(",").map(Number);
    assert.equal(after.has(key), clearance({ x, z }, path) >= 2);
  }
});
