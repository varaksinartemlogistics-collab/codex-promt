import test from "node:test";
import assert from "node:assert/strict";
import * as T from "three";
import { createWorld } from "../src/world.js";
import { newGame, build } from "../src/sim.js";
import { network } from "../src/network.js";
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
