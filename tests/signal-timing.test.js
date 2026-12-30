import test from "node:test";
import assert from "node:assert/strict";
import {
  build,
  buy,
  insertJunction,
  newGame,
  setSignalGreen,
  step,
  validate,
} from "../src/sim.js";
import { encode, decode } from "../src/storage.js";
import {
  clearanceTicks,
  greenApproach,
  roadSignals,
} from "../src/road-signals.js";

// A road node with four approaches and traffic on three of them.
function junction() {
  const g = newGame(1950);
  insertJunction(g, g.links[1], 0.5);
  const node = g.sites.length - 1;
  build(g, node, 3, "road");
  build(g, node, 2, "road");
  buy(g, 0, 6, "road");
  buy(g, 6, 3, "road");
  buy(g, 3, 0, "road");
  return { g, node };
}

// How long each approach stays green, in order, over one cycle from tick 0.
function phases(g, signal) {
  const runs = [];
  const tick = g.tick;
  const cycle = signal.approaches.length * 1000;
  for (let t = 0; t < cycle; t++) {
    g.tick = t;
    const open = greenApproach(g, signal);
    const index = open ? signal.approaches.indexOf(open) : -1;
    if (runs.at(-1)?.index === index) runs.at(-1).ticks++;
    else runs.push({ index, ticks: 1 });
    if (runs.length > signal.approaches.length * 2) break;
  }
  g.tick = tick;
  return runs.slice(0, signal.approaches.length * 2);
}

test("each approach gets the chosen green, then all stand for the clearance", () => {
  const { g, node } = junction();
  const signal = roadSignals(g).find((s) => s.site === node);
  assert.equal(signal.approaches.length, 4);
  for (const green of [30, 60, 90, 120]) {
    setSignalGreen(g, node, green);
    assert.deepEqual(
      phases(g, signal),
      [0, 1, 2, 3].flatMap((index) => [
        { index, ticks: green },
        { index: -1, ticks: clearanceTicks },
      ]),
    );
  }
  // The default is not stored, so old saves stay as they were.
  setSignalGreen(g, node, 60);
  assert.equal("green" in g.sites[node], false);
});

test("the timing is saved, checked on loading and keeps traffic moving", () => {
  for (const green of [30, 120]) {
    const { g, node } = junction();
    setSignalGreen(g, node, green);
    for (let i = 0; i < 1000; i++) step(g);
    const copy = decode(encode(g));
    assert.equal(copy.sites[node].green, green);
    for (let i = 0; i < 2000; i++) {
      step(g);
      step(copy);
    }
    assert.deepEqual(validate(g), copy);
    assert.ok(
      g.lines.every((l) => l.trips > 2),
      "a line got stuck",
    );
  }
  const { g, node } = junction();
  for (const forged of [45, 60, "90", null]) {
    const copy = structuredClone(g);
    copy.sites[node].green = forged;
    assert.throws(() => validate(copy));
  }
  const rail = newGame(1950);
  const link = rail.links.find((l) => l.mode === "rail");
  insertJunction(rail, link, 0.5);
  const forged = structuredClone(rail);
  forged.sites.at(-1).green = 90;
  assert.throws(() => validate(forged));
});

test("a timing is refused where there is no road signal", () => {
  const { g, node } = junction();
  const refused = (act, message) => {
    const before = structuredClone(g);
    assert.throws(act, message);
    assert.deepEqual(g, before);
  };
  refused(() => setSignalGreen(g, node, 45), /длительности нет/);
  refused(() => setSignalGreen(g, 0, 90), /узел не найден/);
  const plain = newGame(1950);
  insertJunction(plain, plain.links[1], 0.5);
  assert.throws(() => setSignalGreen(plain, 9, 90), /нет светофора/);
  assert.equal("green" in plain.sites[9], false);
});
