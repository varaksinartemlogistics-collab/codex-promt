import test from "node:test";
import assert from "node:assert/strict";
import { build, buy, insertJunction, newGame, step } from "../src/sim.js";
import { encode, decode } from "../src/storage.js";
import { signals } from "../src/signals.js";
import {
  roadSignals,
  greenTicks,
  clearanceTicks,
} from "../src/road-signals.js";

const lit = { stop: 0xff3224, go: 0x49ffb6 };
const dim = { stop: 0x4a2727, go: 0x1b4034 };

// Every road signal head as drawn: where it stands and which lamp is lit.
function heads(game) {
  const group = signals(game);
  group.userData.update();
  const result = [];
  group.traverse((root) => {
    const [, , stop, go] = root.children;
    const colours = [stop, go].map((m) => m?.material?.color?.getHex());
    if (
      root.children.length !== 5 ||
      ![lit.stop, dim.stop].includes(colours[0])
    )
      return;
    result.push({
      at: [root.position.x, root.position.z, root.rotation.y].map((n) =>
        n.toFixed(4),
      ),
      green: colours[1] === lit.go,
      red: colours[0] === lit.stop,
    });
  });
  return result;
}

// A road node in the middle of Берёзов — Северск with two branches: four
// approaches, trucks and buses on three of them.
function junction() {
  const g = newGame(1950);
  insertJunction(g, g.links[1], 0.5);
  const node = g.sites.length - 1;
  build(g, node, 3, "road");
  build(g, node, 2, "road");
  buy(g, 0, 6, "road");
  buy(g, 6, 3, "road");
  buy(g, 3, 0, "road");
  return g;
}

test("road lamps after loading show the phase of the saved tick", () => {
  const g = junction();
  for (let i = 0; i < 500; i++) step(g);
  const [signal] = roadSignals(g);
  assert.equal(signal.approaches.length, 4);
  const cycle = (greenTicks + clearanceTicks) * 4;
  const greens = new Set();
  for (let t = 0; t < cycle; t += 6) {
    g.tick = 500 + t;
    const live = heads(g);
    const loaded = heads(decode(encode(g)));
    assert.deepEqual(loaded, live);
    // Each head shows exactly one lamp.
    assert.ok(live.every((h) => h.green !== h.red));
    const phase = g.tick % (greenTicks + clearanceTicks);
    const open = live.filter((h) => h.green);
    if (phase >= greenTicks) assert.equal(open.length, 0, "green in clearance");
    else {
      assert.ok(open.length > 0 && open.length < live.length);
      greens.add(JSON.stringify(open.map((h) => h.at)));
    }
  }
  // Each approach gets its own green once per cycle.
  assert.equal(greens.size, 4);
});

test("lamps and vehicles stay together after loading a running game", () => {
  const g = junction();
  for (let i = 0; i < 777; i++) step(g);
  const copy = decode(encode(g));
  for (let i = 0; i < 300; i++) {
    step(g);
    step(copy);
    if (i % 25 === 0) assert.deepEqual(heads(copy), heads(g));
  }
  assert.deepEqual(copy.lines, g.lines);
});
