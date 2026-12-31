import test from "node:test";
import assert from "node:assert/strict";
import {
  build,
  buildSecondTrack,
  buy,
  extendPlatforms,
  insertSiding,
  newGame,
  orderWagons,
  step,
  upgradeSiding,
  validate,
} from "../src/sim.js";
import { addJunction } from "../src/junctions.js";
import { blockLength, blockWait, sections } from "../src/blocks.js";
import { distanceAt, pitch, trainLength } from "../src/crossings.js";
import { maxWagons } from "../src/consist.js";
import { encode, decode } from "../src/storage.js";

// Берёзов – two nodes – Северск on a new railway; `double` links get a second
// track, `sidings` nodes become passing sidings.
// A `long` route bends through two far nodes: about 95 units instead of 31, so
// that it holds several blocks.
function line({ double = 3, sidings = 0, long = false } = {}) {
  const g = newGame(1950);
  g.balance = 100_000_000;
  g.ledger[0].amount = 5_000_000;
  g.ledger.push({ tick: 0, label: "Тестовый взнос", amount: 95_000_000 });
  const near = addJunction(
    g,
    "rail",
    long ? { x: -25, z: 10 } : { x: 7, z: -3 },
  );
  const far = addJunction(
    g,
    "rail",
    long ? { x: -30, z: -25 } : { x: 6, z: -13 },
  );
  build(g, 0, near, "rail", 0);
  build(g, near, far, "rail", 0);
  build(g, far, 6, "rail", 0);
  for (const node of [near, far].slice(0, sidings)) upgradeSiding(g, node);
  const ends = [0, near, far, 6];
  g.links
    .filter(
      (l) => l.mode === "rail" && ends.includes(l.a) && ends.includes(l.b),
    )
    .slice(0, double)
    .forEach((link) => buildSecondTrack(g, link));
  return g;
}

function crowd(g) {
  for (const i of [0, 6]) {
    const site = g.sites[i];
    site.waiting[6 - i] = 60;
    site.stock = site.waiting.reduce((a, b) => a + b, 0);
  }
}

function fleet(g, trains) {
  for (let i = 0; i < trains / 2; i++) {
    buy(g, 0, 6, "rail");
    buy(g, 6, 0, "rail");
  }
}

const trips = (g) => g.lines.reduce((n, l) => n + l.trips, 0);

// Every train on the track, with its position in its section in the direction
// of travel: the head is at `at`, the tail `trainLength` behind it.
function onTrack(g) {
  const list = [];
  for (const l of g.lines) {
    if (l.mode !== "rail" || l.wait || l.queuedAt != null) continue;
    const route = sections(g, l);
    const position = l.returning ? l.length - l.distance : l.distance;
    const k = route.findLastIndex(({ start }) => start <= position + 1e-6);
    const { path, start, slot } = route[k];
    list.push({
      line: l,
      path,
      slot,
      at: position - start,
      tail: position - start - trainLength(l),
    });
  }
  return list;
}

const sameWay = (a, b) =>
  a.path.length === b.path.length && a.path.every((n, i) => n === b.path[i]);

// Followers: the one behind never reaches the block of the tail ahead, and
// never touches it. Returns the number of steps with two trains on a section.
function check(g) {
  let pairs = 0;
  const trains = onTrack(g);
  for (const a of trains)
    for (const b of trains) {
      if (a === b || !sameWay(a, b) || a.at <= b.at) continue;
      // `a` is ahead of `b`.
      pairs++;
      assert.ok(b.at < a.tail, "trains overlap on " + a.path);
      const size =
        blockLength * (distanceAt(a.line, 1) - distanceAt(a.line, 0));
      assert.ok(
        Math.floor(b.at / size) < Math.floor(a.tail / size),
        "two trains in one block on " + a.path,
      );
      if (a.slot) assert.fail("two trains on a section ending at a siding");
    }
  return pairs;
}

function run(g, ticks, each = () => {}) {
  for (let i = 0; i < ticks; i++) {
    crowd(g);
    step(g);
    each();
  }
}

test("a block is longer than the longest train, with a margin", () => {
  // A locomotive and the most wagons.
  assert.ok(blockLength >= pitch * (maxWagons + 1) * 1.5);
});

test("several trains of one direction run on a double track at once", () => {
  for (const trains of [4, 6]) {
    const g = line({ long: true });
    fleet(g, trains);
    let pairs = 0;
    run(g, 6000, () => (pairs += check(g)));
    assert.ok(pairs > 500, trains + " trains: " + pairs);
  }
});

test("a train waits for the block ahead and says so", () => {
  const g = line({ long: true });
  fleet(g, 6);
  let waited = 0,
    midway = 0;
  run(g, 6000, () => {
    for (const l of g.lines) {
      if (!blockWait(g, l)) continue;
      waited++;
      if (l.queuedAt == null) midway++;
    }
  });
  assert.ok(waited > 100, "waited " + waited);
  assert.ok(midway > 0, "never stopped on the track");
});

test("a lone train and opposing trains never wait for a block", () => {
  for (const trains of [0, 2]) {
    const g = line({ long: true });
    fleet(g, trains);
    run(g, 3000, () => g.lines.forEach((l) => assert.ok(!blockWait(g, l))));
  }
});

test("single-track networks never wait for a block", () => {
  const g = line({ double: 0, long: true });
  fleet(g, 6);
  run(g, 3000, () => {
    assert.equal(check(g), 0);
    g.lines.forEach((l) => assert.ok(!blockWait(g, l)));
  });
});

test("no collisions and no deadlocks over 20 000 steps", () => {
  const cases = [
    { double: 3, trains: 6, long: true },
    { double: 3, trains: 8, sidings: 1, long: true },
    { double: 3, trains: 6, sidings: 2, long: true },
    { double: 2, trains: 6, long: true },
    { double: 1, trains: 4, sidings: 1, long: true },
    { double: 3, trains: 6 },
  ];
  for (const { trains, ...options } of cases) {
    const g = line(options);
    fleet(g, trains);
    // Longer trains fit the blocks as well.
    for (const town of [0, 6]) extendPlatforms(g, town);
    g.lines.slice(0, 3).forEach((l) => orderWagons(g, l.id, 5));
    run(g, 10_000, () => check(g));
    const before = new Map(g.lines.map((l) => [l.id, l.trips]));
    run(g, 10_000, () => check(g));
    validate(structuredClone(g));
    for (const l of g.lines)
      assert.ok(
        l.trips > before.get(l.id),
        JSON.stringify(options) + ": train " + l.id + " made no trip",
      );
  }
});

test("a section ending at a siding holds one train per direction", () => {
  const g = line({ sidings: 1, long: true });
  fleet(g, 6);
  let pairs = 0;
  run(g, 6000, () => (pairs += check(g)));
  assert.ok(pairs > 0);
});

test("a siding in the middle of a double track keeps blocks on the last stretch", () => {
  const g = line({ long: true });
  const middle = g.links.find((l) => l.mode === "rail" && l.a > 8 && l.b > 8);
  insertSiding(g, middle, 0.5);
  fleet(g, 6);
  // The sections before the siding hold one train each, so followers rarely
  // meet on the last stretch; they must still never overlap.
  run(g, 8000, () => check(g));
  assert.ok(trips(g) > 0);
});

test("save and load while trains follow each other give the same game", () => {
  const g = line({ long: true });
  fleet(g, 6);
  // Until some train stands in the middle of the track, waiting for a block.
  for (let i = 0; i < 6000 && !g.lines.some((l) => blockWait(g, l)); i++) {
    crowd(g);
    step(g);
  }
  assert.ok(g.lines.some((l) => blockWait(g, l) && l.queuedAt == null));
  const copy = decode(encode(g));
  assert.deepEqual(copy, g);
  for (let i = 0; i < 3000; i++) {
    crowd(g);
    crowd(copy);
    step(g);
    step(copy);
    check(copy);
  }
  assert.deepEqual(copy, g);
  assert.deepEqual(
    g.lines.map((l) => blockWait(g, l)),
    copy.lines.map((l) => blockWait(copy, l)),
  );
});

// FNV-1a over the JSON of the state after 3 000 steps, taken on main (517f8e5)
// with the same scenarios, before block sections existed.
function fingerprint(game) {
  let hash = 2166136261;
  for (const byte of new TextEncoder().encode(JSON.stringify(game)))
    hash = Math.imul(hash ^ byte, 16777619);
  return (hash >>> 0).toString(16).padStart(8, "0");
}

test("a single track and a double one without followers play as on main", () => {
  // [double links, sidings, trains] against the hashes of main.
  const cases = [
    [0, 0, 4, "e971df89"],
    [0, 1, 4, "dab66295"],
    [0, 2, 6, "1e0ddfcf"],
    [3, 0, 2, "efb498af"],
    [3, 1, 2, "8a4cf75e"],
    [3, 2, 2, "086cc671"],
    [1, 0, 2, "e1e04148"],
    [3, 0, 0, "bc968b06"],
  ];
  for (const [double, sidings, trains, expected] of cases) {
    const g = line({ double, sidings });
    fleet(g, trains);
    for (let t = 0; t < 3000; t++) {
      step(g);
      crowd(g);
    }
    assert.equal(fingerprint(g), expected, [double, sidings, trains] + "");
  }
});
