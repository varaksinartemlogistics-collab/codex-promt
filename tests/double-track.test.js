import test from "node:test";
import assert from "node:assert/strict";
import {
  build,
  buildSecondTrack,
  buy,
  demolish,
  insertJunction,
  insertSiding,
  newGame,
  previewRebuild,
  rebuild,
  removeSecondTrack,
  step,
  upgradeSiding,
  validate,
} from "../src/sim.js";
import { addJunction } from "../src/junctions.js";
import { liftConflict, sections } from "../src/blocks.js";
import { doubleTrackCost } from "../src/double-track.js";
import { doubleProblem, secondTrackConflict } from "../src/double-track.js";
import { alignment } from "../src/alignment.js";
import { inspectPlan } from "../src/planning.js";
import { secondTracks } from "../src/double-visual.js";
import { report } from "../src/finance.js";
import { encode, decode } from "../src/storage.js";

// Берёзов – two nodes – Северск on a new railway. `double` is the number of
// links (from Берёзов) that get a second track.
function line({ double = 0, sidings = 0, long = false } = {}) {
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
  const own = g.links.filter(
    (l) => l.mode === "rail" && ends.includes(l.a) && ends.includes(l.b),
  );
  own.slice(0, double).forEach((link) => buildSecondTrack(g, link));
  return { g, near, far, links: own };
}

const trips = (g) => g.lines.reduce((n, l) => n + l.trips, 0);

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

function run(g, ticks, each = () => {}) {
  for (let i = 0; i < ticks; i++) {
    crowd(g);
    step(g);
    each();
  }
}

// Trains of one direction never share a link of a single track. On a double
// track they may follow each other, kept apart by blocks (tests/autoblock.test.js).
function assertSameDirectionSeparated(g) {
  const used = new Set();
  for (const l of g.lines) {
    if (l.mode !== "rail" || l.wait || l.queuedAt != null) continue;
    const route = sections(g, l);
    const travelled = l.returning ? l.length - l.distance : l.distance;
    const k = route.findLastIndex(({ start }) => start <= travelled + 1e-6);
    const path = route[k].path;
    for (let i = 1; i < path.length; i++) {
      const key = path[i - 1] + ">" + path[i];
      if (path.double) continue;
      assert.ok(!used.has(key), "two trains in one direction on " + key);
      used.add(key);
    }
  }
}

// Number of steps in which trains of both directions move at once.
function together(g, ticks) {
  let count = 0;
  run(g, ticks, () => {
    assertSameDirectionSeparated(g);
    const moving = g.lines.filter((l) => !l.wait && l.queuedAt == null);
    // Direction in the world: from Берёзов (site 0) or from Северск (6).
    const from = (l) => (l.returning ? l.b : l.a);
    if (moving.some((l) => from(l) === 0) && moving.some((l) => from(l) === 6))
      count++;
  });
  return count;
}

test("a second track costs 400 000, goes to assets and marks the link", () => {
  const { g, links } = line();
  const before = g.balance;
  const assets = report(g)[0].assets;
  buildSecondTrack(g, links[0]);
  assert.equal(doubleTrackCost, 400_000);
  assert.equal(links[0].double, true);
  assert.equal(g.balance, before - doubleTrackCost);
  assert.deepEqual(g.ledger.at(-1), {
    tick: 0,
    label: "Строительство второго пути",
    amount: -doubleTrackCost,
  });
  assert.equal(report(g)[0].assets - assets, -doubleTrackCost);
  assert.equal(report(g)[0].expenses, 0);
});

test("refusals change nothing", () => {
  const { g, links } = line({ double: 1 });
  const road = g.links.find((l) => l.mode === "road");
  const snapshot = () => JSON.stringify(g);
  const before = snapshot();
  assert.throws(() => buildSecondTrack(g, road), /только на железной/);
  assert.throws(() => buildSecondTrack(g, links[0]), /уже двухпутный/);
  assert.throws(
    () => buildSecondTrack(g, { ...links[1] }),
    /больше не существует/,
  );
  assert.equal(snapshot(), before);
  g.balance = doubleTrackCost - 1;
  const poor = snapshot();
  assert.throws(() => buildSecondTrack(g, links[1]), /Недостаточно средств/);
  assert.equal(snapshot(), poor);
  assert.equal(links[1].double, undefined);
});

test("loading rejects a damaged second-track mark", () => {
  const { g, links } = line({ double: 1 });
  const text = (mutate) => {
    const copy = structuredClone(g);
    mutate(copy);
    return JSON.stringify(copy);
  };
  assert.doesNotThrow(() => validate(structuredClone(g)));
  for (const bad of [false, "да", 1, null, {}, []]) {
    const copy = structuredClone(g);
    copy.links[g.links.indexOf(links[0])].double = bad;
    assert.throws(() => validate(copy), undefined, JSON.stringify(bad));
  }
  const road = structuredClone(g);
  road.links.find((l) => l.mode === "road").double = true;
  assert.throws(() => validate(road));
  assert.ok(text(() => {}));
  const file = encode(g);
  const parsed = JSON.parse(file);
  parsed.game.links[g.links.indexOf(links[0])].double = "да";
  assert.throws(() => decode(JSON.stringify(parsed)));
});

test("opposing trains on a double route run at once and complete more trips", () => {
  const results = [0, 3].map((double) => {
    const { g } = line({ double });
    fleet(g, 2);
    const both = together(g, 3000);
    return { both, trips: trips(g) };
  });
  assert.equal(results[0].both, 0);
  assert.ok(results[1].both > 100);
  assert.ok(results[1].trips > results[0].trips * 1.3);
});

test("a route with one single link keeps the old blocking", () => {
  for (const double of [1, 2]) {
    const { g } = line({ double });
    fleet(g, 2);
    assert.equal(together(g, 2000), 0);
  }
});

test("trains of one direction on a double route keep running", () => {
  const { g } = line({ double: 3 });
  fleet(g, 6);
  together(g, 3000);
  assert.ok(trips(g) > 0);
});

// A direct railway Берёзов – Северск, as in the splice tests.
function direct() {
  const g = newGame(1950);
  g.balance = 100_000_000;
  g.ledger[0].amount = 5_000_000;
  g.ledger.push({ tick: 0, label: "Тестовый взнос", amount: 95_000_000 });
  demolish(g, g.links[1]);
  const link = build(g, 0, 6, "rail", 0);
  return { g, link };
}

test("a second track under running trains and a cut keep working", () => {
  const { g, link } = direct();
  fleet(g, 4);
  run(g, 400);
  buildSecondTrack(g, link);
  const count = g.links.length;
  insertJunction(g, link, 0.5);
  assert.equal(g.links.length, count + 1);
  assert.equal(g.links.filter((l) => l.double).length, 2);
  run(g, 1500, () => assertSameDirectionSeparated(g));
  validate(structuredClone(g));
  assert.ok(trips(g) > 0);
});

test("a siding on a double railway leaves two double sections", () => {
  const { g, link } = direct();
  buildSecondTrack(g, link);
  const siding = insertSiding(g, link, 0.5);
  assert.equal(siding.double, true);
  assert.equal(g.links.filter((l) => l.double).length, 2);
  fleet(g, 4);
  run(g, 1500, () => assertSameDirectionSeparated(g));
  assert.ok(trips(g) > 0);
  assert.deepEqual(decode(encode(g)), g);
});

test("a rebuilt link stays double", () => {
  const { g, links } = line({ double: 3 });
  const next = rebuild(g, links[1], 0.2);
  assert.equal(next.double, true);
});

test("lifting the second track makes the link single again", () => {
  const { g, links } = line({ double: 3 });
  const before = g.balance;
  assert.equal(removeSecondTrack(g, links[1]), links[1]);
  assert.equal("double" in links[1], false);
  assert.equal(g.balance, before, "lifting is free and pays nothing back");
  assert.equal(g.links.filter((l) => l.double).length, 2);
  fleet(g, 2);
  // One single link in the route is enough: the old blocking is back.
  assert.equal(together(g, 2000), 0);
  const copy = decode(encode(g));
  assert.equal("double" in copy.links[g.links.indexOf(links[1])], false);
  for (let i = 0; i < 1000; i++) {
    crowd(g);
    crowd(copy);
    step(g);
    step(copy);
  }
  assert.deepEqual(copy, g);
});

test("a second track is not lifted under two trains that would meet", () => {
  const { g, links } = line({ double: 3 });
  fleet(g, 4);
  let meet;
  for (let t = 0; t < 3000; t++) {
    meet = liftConflict(g, links[1]);
    if (meet) break;
    crowd(g);
    step(g);
  }
  assert.ok(meet, "two trains meet on the stretch");
  const before = structuredClone(g);
  assert.throws(() => removeSecondTrack(g, links[1]), /сходятся на участке/);
  assert.deepEqual(g, before);
  // The flag is back in place after the check, on the very same object.
  assert.equal(links[1].double, true);
  // The refusal goes away as soon as the trains part.
  let lifted = false;
  for (let t = 0; t < 3000 && !lifted; t++) {
    if (!liftConflict(g, links[1])) {
      removeSecondTrack(g, links[1]);
      lifted = true;
    } else {
      crowd(g);
      step(g);
    }
  }
  assert.ok(lifted, "the stretch clears");
  const trips = g.lines.reduce((n, l) => n + l.trips, 0);
  run(g, 1500, () => assertSameDirectionSeparated(g));
  validate(structuredClone(g));
  assert.ok(g.lines.reduce((n, l) => n + l.trips, 0) > trips);
});

test("autoblock followers block lifting only links in their shared section", () => {
  const { g, links } = line({ double: 3, long: true });
  const unused = g.links.find(
    (l) => l.mode === "rail" && l.a === 1 && l.b === 6,
  );
  buildSecondTrack(g, unused);
  for (let i = 0; i < 6; i++) buy(g, 0, 6, "rail");
  let conflict;
  for (let i = 0; i < 1000 && !conflict; i++) {
    run(g, 1);
    conflict = liftConflict(g, links[1]);
  }
  assert.ok(conflict, "followers share the same double section");
  assert.equal(conflict[0].returning, conflict[1].returning);
  assert.throws(() => removeSecondTrack(g, links[1]), /сходятся на участке/);
  assert.equal(liftConflict(g, unused), undefined);
  assert.equal(removeSecondTrack(g, unused).double, undefined);
  validate(g);
});

test("lifting a second track that is not there is refused", () => {
  const { g, links } = line({ double: 1 });
  const road = g.links.find((l) => l.mode === "road");
  const snapshot = () => JSON.stringify(g);
  const before = snapshot();
  assert.throws(() => removeSecondTrack(g, links[1]), /и так однопутный/);
  assert.throws(() => removeSecondTrack(g, { ...links[0] }), /не существует/);
  assert.equal(snapshot(), before);
  // A road link is never double in a valid game, but the check does not
  // rely on loading: a forged flag is refused too.
  const forged = { ...road, double: true };
  const fake = { ...g, links: [...g.links, forged] };
  assert.throws(() => removeSecondTrack(fake, forged), /только на железной/);
  assert.equal(forged.double, true);
  assert.equal(links[0].double, true);
  assert.equal(links[1].double, undefined);
});

test("a second track is checked for room beside the link", () => {
  // A railway beside the existing road between the same stations shares the
  // corridor: the paired road does not stand in the way of a second track.
  {
    const { g, link } = direct();
    assert.equal(secondTrackConflict(g, link), null);
    buildSecondTrack(g, link);
    assert.equal(link.double, true);
  }
  // A plain node just off the line: the shifted track would pass through it.
  {
    const { g, link } = direct();
    // Left of Берёзов → Северск, 2.5 from the line: the line itself is clear
    // (2.2), the second track shifted 1.9 would hit it.
    const path = alignment(g, link);
    const a = path[0],
      b = path.at(-1);
    const dx = b.x - a.x,
      dz = b.z - a.z,
      size = Math.hypot(dx, dz);
    const at = {
      x: (a.x + b.x) / 2 + (2.5 * dz) / size,
      z: (a.z + b.z) / 2 - (2.5 * dx) / size,
    };
    const node = addJunction(g, "rail", at);
    const before = JSON.stringify(g);
    assert.match(doubleProblem(g, link), /проходит через объект «Узел 1»/);
    assert.throws(() => buildSecondTrack(g, link), /проходит через объект/);
    assert.equal(JSON.stringify(g), before);
    assert.equal(link.double, undefined);
    assert.equal(node, 9);
  }
  // Another track running along the left side: it was legal to build (farther
  // than 2.16 from the line), but the second track would run into it.
  {
    const { g, link } = direct();
    const { side } = beside(g, link);
    const near = addJunction(g, "rail", side(0.35, 3.2));
    const far = addJunction(g, "rail", side(0.65, 3.2));
    build(g, near, far, "rail", 0);
    const message = doubleProblem(g, link);
    assert.match(message, /Второй путь (проходит|накладывается)/g);
    const before = JSON.stringify(g);
    assert.throws(
      () => buildSecondTrack(g, link),
      /Второй путь (проходит|накладывается)/g,
    );
    assert.equal(JSON.stringify(g), before);
    // Its own second track goes further left, away from the line: free.
    const other = g.links.find(
      (l) => l.mode === "rail" && l.a === near && l.b === far,
    );
    assert.equal(secondTrackConflict(g, other), null);
  }
  // A track whose bend brings its middle to the shifted course: twice as
  // close as allowed to the line itself, but hidden from the line's checks.
  {
    const game = {
      sites: [
        { x: 0, z: -20, type: "junction", mode: "rail", name: "Узел 1" },
        { x: 0, z: 20, type: "junction", mode: "rail", name: "Узел 2" },
        { x: -5, z: -10, type: "junction", mode: "rail", name: "Узел 3" },
        { x: -5, z: 10, type: "junction", mode: "rail", name: "Узел 4" },
      ],
      links: [],
    };
    const main = { mode: "rail", a: 0, b: 1, bend: 0 };
    const other = { mode: "rail", a: 2, b: 3, bend: 0.2 };
    game.links = [main, other];
    assert.equal(secondTrackConflict(game, main), null);
    other.bend = -0.3;
    assert.equal(
      secondTrackConflict(game, main),
      "Второй путь накладывается на рельсы",
    );
  }
});

test("construction and rebuilding preserve space for a second track", () => {
  const { g, link } = direct();
  const { side } = beside(g, link);
  buildSecondTrack(g, link);
  assert.throws(
    () => addJunction(g, "rail", side(0.5, 2.5)),
    /Слишком близко ко второму пути/,
  );
  addJunction(g, "rail", side(0.5, 5.2));

  const before = structuredClone(g);
  assert.throws(
    () => previewRebuild(g, link, -0.06),
    /Второй путь проходит через объект/,
  );
  assert.throws(
    () => rebuild(g, link, -0.06),
    /Второй путь проходит через объект/,
  );
  assert.deepEqual(g, before);
  assert.equal(rebuild(g, link, -0.02).double, true);

  const sites = [
    [0, -26],
    [0, 26],
    [5, -18],
    [5, 18],
  ].map(([x, z]) => ({
    x,
    z,
    type: "junction",
    mode: "rail",
  }));
  const track = { a: 0, b: 1, mode: "rail" };
  const parallel = { a: 2, b: 3, mode: "rail", bend: 0.06 };
  assert.equal(inspectPlan({ sites, links: [track] }, parallel), null);
  assert.equal(
    inspectPlan({ sites, links: [{ ...track, double: true }] }, parallel),
    "Трасса накладывается на второй путь",
  );
});

test("older saves keep loading when a junction is beside an existing second track", () => {
  const { g, link } = direct();
  const { side } = beside(g, link);
  const node = addJunction(g, "rail", side(0.5, 2.5));
  // The earlier node-placement rule could produce this same game state by
  // placing the node after the second track was built.
  link.double = true;
  assert.match(secondTrackConflict(g, link), /проходит через объект/);
  const loaded = decode(encode(g));
  assert.deepEqual(loaded, g);
  assert.deepEqual(loaded.sites[node], g.sites[node]);
});

// Points beside the line of a direct link: `t` along it from Берёзов to
// Северск, `d` to the left of that direction (negative to the right).
function beside(g, link) {
  const path = alignment(g, link);
  const a = path[0],
    b = path.at(-1);
  const dx = b.x - a.x,
    dz = b.z - a.z,
    size = Math.hypot(dx, dz);
  return {
    side: (t, d) => ({
      x: a.x + t * dx + (d * dz) / size,
      z: a.z + t * dz - (d * dx) / size,
    }),
  };
}

test("the second track is drawn once per double link", () => {
  assert.equal(secondTracks(line().g).count, 0);
  const { g } = line({ double: 3 });
  assert.ok(secondTracks(g).count >= 3 * 3);
});

test("save and load with trains give the same game", () => {
  const { g } = line({ double: 3 });
  fleet(g, 4);
  run(g, 1200);
  const copy = decode(encode(g));
  assert.deepEqual(copy, g);
  for (let i = 0; i < 2000; i++) {
    crowd(g);
    crowd(copy);
    step(g);
    step(copy);
  }
  assert.deepEqual(copy, g);
  assert.ok(g.links.some((l) => l.double));
});

// FNV-1a over the JSON of the state after 3 000 steps, taken on main (d8b699a)
// with the same scenarios: single track must not change at all.
function fingerprint(game) {
  let hash = 2166136261;
  for (const byte of new TextEncoder().encode(JSON.stringify(game)))
    hash = Math.imul(hash ^ byte, 16777619);
  return (hash >>> 0).toString(16).padStart(8, "0");
}

test("single-track networks play exactly as on main", () => {
  const expected = ["e971df89", "dab66295", "1e0ddfcf"];
  [
    [0, 4],
    [1, 4],
    [2, 6],
  ].forEach(([sidings, trains], i) => {
    const { g } = line({ sidings });
    fleet(g, trains);
    for (let t = 0; t < 3000; t++) {
      step(g);
      crowd(g);
    }
    assert.equal(fingerprint(g), expected[i]);
  });
});

test("a second track gives more trips for 2, 4 and 6 trains", () => {
  for (const trains of [2, 4, 6]) {
    const result = [0, 3].map((double) => {
      const { g } = line({ double });
      fleet(g, trains);
      run(g, 5000);
      return trips(g);
    });
    assert.ok(result[1] > result[0], trains + " trains: " + result);
  }
});
