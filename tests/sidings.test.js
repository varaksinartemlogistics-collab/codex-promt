import test from "node:test";
import assert from "node:assert/strict";
import { Scene } from "three";
import { createTraffic } from "../src/traffic.js";
import {
  build,
  buy,
  demolish,
  insertSiding,
  newGame,
  rebuild,
  quote,
  sell,
  step,
  upgradeSiding,
  validate,
} from "../src/sim.js";
import { addJunction, sidingCost } from "../src/junctions.js";
import { sections, sidingWait } from "../src/blocks.js";
import { itinerary, length as measure } from "../src/alignment.js";
import { splice } from "../src/splice.js";
import { report } from "../src/finance.js";
import { encode, decode } from "../src/storage.js";

// Берёзов – two nodes – Северск on a new railway.
function line(sidings, x = 7) {
  const g = newGame(1950);
  g.balance = 100_000_000;
  g.ledger[0].amount = 5_000_000;
  g.ledger.push({ tick: 0, label: "Тестовый взнос", amount: 95_000_000 });
  const near = addJunction(g, "rail", { x, z: -3 });
  const far = addJunction(g, "rail", { x: x - 1, z: -13 });
  build(g, 0, near, "rail", 0);
  build(g, near, far, "rail", 0);
  build(g, far, 6, "rail", 0);
  for (const node of [near, far].slice(0, sidings)) upgradeSiding(g, node);
  return { g, near, far };
}

// At most one moving train per block and one standing train per siding track,
// judged from where the trains are rather than from the dispatcher's records.
function assertSeparated(g) {
  const blocks = new Set(),
    tracks = new Set();
  for (const l of g.lines) {
    if (l.mode !== "rail" || l.wait) continue;
    const route = sections(g, l);
    const travelled = l.returning ? l.length - l.distance : l.distance;
    let k = route.findLastIndex(({ start }) => start <= travelled + 1e-6);
    const held = sidingWait(g, l) !== undefined;
    if (l.queuedAt != null && !held) continue;
    if (held) k--;
    else {
      const path = route[k].path;
      for (let i = 1; i < path.length; i++) {
        const link = [path[i - 1], path[i]].sort((a, b) => a - b).join("-");
        assert.ok(!blocks.has(link), "two trains on link " + link);
        blocks.add(link);
      }
    }
    const slot = route[k].slot;
    if (!slot) continue;
    assert.ok(!tracks.has(slot), "two trains for siding track " + slot);
    tracks.add(slot);
  }
}

function run(g, ticks, each = () => {}) {
  for (let i = 0; i < ticks; i++) {
    step(g);
    assertSeparated(g);
    each();
  }
}

const trips = (g) => g.lines.reduce((n, l) => n + l.trips, 0);

// Keep both towns full, so that a train standing still can only be blocked.
function crowd(g) {
  for (const i of [0, 6]) {
    const site = g.sites[i];
    site.waiting[6 - i] = 60;
    site.stock = site.waiting.reduce((a, b) => a + b, 0);
  }
}

test("a siding needs open line between exactly two tracks and is paid once", () => {
  const g = newGame(1950);
  const node = addJunction(g, "rail", { x: 7, z: -3 });
  assert.throws(() => upgradeSiding(g, 0), /только на железнодорожном узле/);
  build(g, 0, node, "rail", 0);
  assert.throws(() => upgradeSiding(g, node), /между двумя участками/);
  build(g, node, 6, "rail", 0);
  const before = g.balance;
  upgradeSiding(g, node);
  assert.equal(g.balance, before - sidingCost);
  assert.equal(report(g)[0].expenses, 0);
  assert.throws(() => upgradeSiding(g, node), /уже построен/);
  assert.throws(() => quote(g, node, 2, "rail", 0), /третий путь/);
  assert.equal(decode(encode(g)).sites[node].siding, true);

  const road = addJunction(g, "road", { x: -29, z: 1 });
  assert.throws(() => upgradeSiding(g, road), /только на железнодорожном/);
  g.sites[road].siding = true;
  assert.throws(() => validate(g));
});

test("a failed siding purchase changes nothing", () => {
  const { g, near } = line(0);
  g.balance = sidingCost - 1;
  const before = structuredClone(g);
  assert.throws(() => upgradeSiding(g, near), /Недостаточно средств/);
  assert.deepEqual(g, before);
});

test("opposing trains pass at a siding and complete more trips", () => {
  const results = [0, 1].map((sidings) => {
    const { g } = line(sidings);
    buy(g, 0, 6, "rail");
    buy(g, 6, 0, "rail");
    let together = 0;
    run(g, 2000, () => {
      if (g.lines.every((l) => !l.wait && l.queuedAt == null)) together++;
    });
    return { together, trips: trips(g) };
  });
  assert.equal(results[0].together, 0);
  assert.ok(results[1].together > 100);
  assert.ok(results[1].trips > results[0].trips);
});

test("a train held at a siding survives a save and continues identically", () => {
  const { g, near, far } = line(2);
  for (let i = 0; i < 3; i++) {
    buy(g, 0, 6, "rail");
    buy(g, 6, 0, "rail");
  }
  let held;
  for (let i = 0; i < 2000 && !held; i++) {
    run(g, 1);
    held = g.lines.find((l) => sidingWait(g, l) !== undefined);
  }
  assert.ok([near, far].includes(sidingWait(g, held)));
  const copy = decode(encode(g));
  run(g, 1500);
  run(copy, 1500);
  assert.deepEqual(validate(g), copy);

  // A queued state away from any siding or terminal is rejected.
  const forged = decode(encode(g));
  const moving = forged.lines.find((l) => !l.wait && l.queuedAt == null);
  moving.queuedAt = forged.tick;
  if (sidingWait(forged, moving) === undefined)
    assert.throws(() => validate(forged));
});

test("crowded lines with sidings never deadlock", () => {
  for (const x of [-6, 7, 11])
    for (const sidings of [1, 2])
      for (const gap of [0, 7, 23]) {
        const { g } = line(sidings, x);
        for (let i = 0; i < 8; i++) {
          const [a, b] = i % 3 ? [0, 6] : [6, 0];
          buy(g, a, b, "rail");
          crowd(g);
          run(g, gap, () => crowd(g));
        }
        run(g, 1500, () => crowd(g));
        const before = g.lines.map((l) => l.trips);
        run(g, 2500, () => crowd(g));
        g.lines.forEach((l, i) =>
          assert.ok(
            l.trips > before[i],
            `train ${l.id} stalled, x ${x}, sidings ${sidings}, gap ${gap}`,
          ),
        );
      }
});

test("selling an empty held train frees its siding track", () => {
  const { g } = line(2);
  for (let i = 0; i < 4; i++) buy(g, i % 2 ? 0 : 6, i % 2 ? 6 : 0, "rail");
  let held;
  for (let i = 0; i < 3000 && !held; i++) {
    run(g, 1);
    held = g.lines.find((l) => !l.load && sidingWait(g, l) !== undefined);
  }
  if (held) sell(g, held.id);
  validate(g);
  const before = trips(g);
  run(g, 1000);
  assert.ok(trips(g) > before);
});

test("trains at a siding never occupy the same spot on screen", () => {
  const { g, near, far } = line(2);
  for (let i = 0; i < 4; i++) buy(g, i % 2 ? 6 : 0, i % 2 ? 0 : 6, "rail");
  const scene = new Scene(),
    draw = createTraffic(scene, g);
  let together = 0;
  // Drawn cars are instances of the shared meshes; loads are separate ones.
  const drawnCars = () => {
    const cars = [];
    for (const mesh of scene.children) {
      if (!mesh.visible || mesh.name.startsWith("load/")) continue;
      const array = mesh.instanceMatrix.array;
      for (let i = 0; i < mesh.count; i++)
        cars.push({ x: array[i * 16 + 12], z: array[i * 16 + 14] });
    }
    return cars;
  };
  run(g, 3000, () => {
    crowd(g);
    // Terminals hold any number of trains in one spot, so only trains well
    // out on the line are drawn and compared.
    const all = g.lines;
    g.lines = all.filter(
      (line) => line.distance >= 3 && line.distance <= line.length - 3,
    );
    draw();
    g.lines = all;
    for (const node of [g.sites[near], g.sites[far]]) {
      const cars = drawnCars().filter(
        (car) => Math.hypot(car.x - node.x, car.z - node.z) < 4,
      );
      for (let i = 0; i < cars.length; i++)
        for (let j = i + 1; j < cars.length; j++) {
          const a = cars[i],
            b = cars[j];
          const gap = Math.hypot(a.x - b.x, a.z - b.z);
          // Car bodies are 0.71 wide.
          assert.ok(gap > 0.72, `cars overlap at tick ${g.tick}: ${gap}`);
          together++;
        }
    }
  });
  assert.ok(together > 100, "trains were seen side by side: " + together);
});

// Random railways with branches and sidings. Trial 396 once froze solid: a
// train on the line gave way to one at a terminal, which was itself waiting
// its turn behind a third that needed the first to move.
function randomRailway(trial) {
  let seed = trial * 7919 + 13;
  const random = (n) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed / 2 ** 32) * n);
  };
  const attempt = (action) => {
    try {
      action();
    } catch {
      // Most random placements are refused by the usual rules.
    }
  };
  const g = newGame(1950);
  g.balance = 1_000_000_000;
  g.ledger.push({
    tick: 0,
    label: "Тестовый взнос",
    amount: g.balance - g.ledger[0].amount,
  });
  const nodes = [];
  for (let i = 0; i < 60 && nodes.length < 10; i++)
    attempt(() =>
      nodes.push(
        addJunction(g, "rail", { x: random(110) - 55, z: random(70) - 35 }),
      ),
    );
  const points = [0, 3, 6, 1, 2, 4, 5, 7, 8, ...nodes];
  for (let i = 0; i < 120; i++) {
    const a = points[random(points.length)];
    const b = random(3)
      ? nodes[random(nodes.length)]
      : points[random(points.length)];
    if (a === b) continue;
    const dx = g.sites[a].x - g.sites[b].x,
      dz = g.sites[a].z - g.sites[b].z;
    if (Math.hypot(dx, dz) <= 30) attempt(() => build(g, a, b, "rail", 0));
  }
  for (const node of nodes) attempt(() => upgradeSiding(g, node));
  for (let i = 0, count = 0; i < 40 && count < 12; i++) {
    const a = [0, 3, 6][random(3)],
      b = [0, 3, 6][random(3)];
    if (a === b) continue;
    attempt(() => {
      buy(g, a, b, "rail");
      count++;
      for (let t = random(20); t--;) step(g);
    });
  }
  return g;
}

test("branching railways with sidings keep every train moving", () => {
  for (const trial of [396, 774, 1117, 2151]) {
    const g = randomRailway(trial);
    assert.ok(g.sites.some((s) => s.siding));
    const full = () => {
      for (const i of [0, 3, 6]) {
        const site = g.sites[i];
        for (const j of [0, 3, 6]) if (i !== j) site.waiting[j] = 60;
        site.stock = 120;
      }
    };
    for (let t = 0; t < 3000; t++) {
      full();
      step(g);
    }
    const before = g.lines.map((l) => l.trips);
    for (let t = 0; t < 8000; t++) {
      full();
      step(g);
    }
    g.lines.forEach((l, i) =>
      assert.ok(l.trips > before[i], `train ${l.id} stalled, trial ${trial}`),
    );
    validate(g);
  }
});

// A direct Берёзов – Северск railway, bent or straight, with trains on it.
function direct(bend) {
  const g = newGame(1950);
  // The starting road between the two towns would share the corridor.
  demolish(g, g.links[1]);
  const link = build(g, 0, 6, "rail", bend);
  for (let i = 0; i < 2; i++) {
    buy(g, 0, 6, "rail");
    buy(g, 6, 0, "rail");
  }
  return { g, link };
}

// The first place along the link, from the middle outwards, that takes a siding.
function spot(g, link) {
  for (let d = 0; d < 0.5; d += 0.01)
    for (const share of [0.5 + d, 0.5 - d])
      if (!splice(g, link, share).problem) return share;
}

// Where the track is at `at` units from the start of a route.
function along(points, at) {
  for (let i = 1; ; i++) {
    const size = measure([points[i - 1], points[i]]);
    if (at <= size || i === points.length - 1) {
      const t = at / size;
      return {
        x: points[i - 1].x + t * (points[i].x - points[i - 1].x),
        z: points[i - 1].z + t * (points[i].z - points[i - 1].z),
      };
    }
    at -= size;
  }
}

test("a siding is cut into a busy track without moving it or the trains", () => {
  for (const bend of [0, 0.2, -0.3]) {
    const { g, link } = direct(bend);
    run(g, 37);
    assert.ok(g.lines.some((l) => !l.wait && l.queuedAt == null));
    const course = itinerary(g, [0, 6], "rail");
    const before = structuredClone(g);
    insertSiding(g, link, spot(g, link));
    const node = g.sites.length - 1;
    assert.equal(g.sites[node].siding, true);
    assert.equal(g.balance, before.balance - sidingCost);
    assert.equal(g.links.length, before.links.length + 1);
    g.lines.forEach((l, i) => {
      const old = before.lines[i];
      assert.deepEqual(l.path, [l.a, node, l.b]);
      assert.ok(Math.abs(l.length - old.length) < 1e-9);
      assert.ok(Math.abs(l.distance - old.distance) < 1e-9);
      for (const key of ["wait", "load", "returning", "queuedAt", "profit"])
        assert.equal(l[key], old[key]);
    });
    const split = itinerary(g, [0, node, 6], "rail");
    for (let at = 0; at < measure(course); at += 0.7) {
      const a = along(course, at),
        b = along(split, at);
      assert.ok(Math.hypot(a.x - b.x, a.z - b.z) < 1e-9, "course moved");
    }
    const copy = decode(encode(g));
    let together = 0;
    run(g, 5000, () => {
      crowd(g);
      if (g.lines.filter((l) => !l.wait && l.queuedAt == null).length > 1)
        together++;
    });
    run(copy, 5000, () => crowd(copy));
    assert.deepEqual(validate(g), copy);
    assert.ok(together > 50, "opposing trains now share the line");
    g.lines.forEach((l, i) => assert.ok(l.trips > before.lines[i].trips));
  }
});

test("a siding that cannot be cut in leaves the game untouched", () => {
  const { g, link } = direct(0);
  run(g, 37);
  const refused = (act, message) => {
    const before = structuredClone(g);
    assert.throws(act, message);
    assert.deepEqual(g, before);
  };
  refused(() => insertSiding(g, g.links[0], 0.5), /только на железной/);
  refused(() => insertSiding(g, link, 0.05), /Слишком близко/);
  refused(() => insertSiding(g, { ...link }, 0.5), /больше не существует/);
  g.ledger.push({ tick: g.tick, label: "Трата", amount: -g.balance });
  g.balance = 0;
  refused(() => insertSiding(g, link, spot(g, link)), /Недостаточно средств/);
});

// Loading a save checks the bridge spacing between separate links, so every
// place offered beside the river has to keep it.
test("every place offered on a track over the river survives loading", () => {
  let refused = 0;
  for (const [a, b] of [
    [3, 0],
    [3, 6],
    [7, 0],
  ])
    for (const bend of [undefined, 0.1, -0.1]) {
      const g = newGame(1950);
      // Clear the starting roads out of the way.
      g.links = [];
      try {
        build(g, a, b, "rail", bend);
      } catch {
        continue;
      }
      for (let percent = 1; percent < 100; percent++) {
        const copy = structuredClone(g);
        const { problem } = splice(copy, copy.links[0], percent / 100);
        if (problem) {
          refused += /мост/.test(problem);
          continue;
        }
        insertSiding(copy, copy.links[0], percent / 100);
        assert.deepEqual(decode(encode(copy)), copy);
      }
    }
  assert.ok(refused > 0, "no place near a bridge was tried");
});

test("a shaped half is saved, checked and can be rebuilt", () => {
  const g = newGame(1950);
  demolish(g, g.links[1]);
  const link = build(g, 0, 6, "rail", 0.2);
  const first = insertSiding(g, link, spot(g, link));
  assert.ok(first.shape.length > 0);
  assert.deepEqual(decode(encode(g)).links, g.links);
  for (const spoil of [
    (p) => (p.x += 4),
    (p) => (p.z = 1000),
    (p) => (p.x = null),
  ]) {
    const forged = structuredClone(g);
    spoil(forged.links.find((l) => l.shape).shape[0]);
    assert.throws(() => validate(forged));
  }
  const straight = rebuild(g, first, 0);
  assert.equal(straight.shape, undefined);
  validate(g);
});

test("sidings cut into branching railways mid-run never stall a train", () => {
  let cuts = 0,
    moving = 0;
  for (let trial = 1; trial <= 150; trial++) {
    const g = randomRailway(trial);
    let seed = trial;
    const random = (n) => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return Math.floor((seed / 2 ** 32) * n);
    };
    const full = () => {
      for (const i of [0, 3, 6]) {
        const site = g.sites[i];
        for (const j of [0, 3, 6]) if (i !== j) site.waiting[j] = 60;
        site.stock = 120;
      }
    };
    for (let n = 0; n < 6; n++) {
      for (let t = 20 + random(200); t--;) {
        full();
        step(g);
      }
      const places = g.links.flatMap((link) =>
        [0.3, 0.5, 0.7]
          .filter((share) => !splice(g, link, share).problem)
          .map((share) => [link, share]),
      );
      if (!places.length) break;
      // Prefer track that carries trains right now.
      const busy = places.filter(([link]) =>
        g.lines.some((l) =>
          l.path.some(
            (a, i) =>
              (a === link.a && l.path[i + 1] === link.b) ||
              (a === link.b && l.path[i + 1] === link.a),
          ),
        ),
      );
      const choice = busy.length ? busy : places;
      moving += g.lines.filter((l) => !l.wait && l.queuedAt == null).length;
      insertSiding(g, ...choice[random(choice.length)]);
      cuts++;
      validate(g);
      assertSeparated(g);
    }
    for (let t = 0; t < 3000; t++) {
      full();
      step(g);
      assertSeparated(g);
    }
    const before = g.lines.map((l) => l.trips);
    for (let t = 0; t < 8000; t++) {
      full();
      step(g);
    }
    g.lines.forEach((l, i) =>
      assert.ok(l.trips > before[i], `train ${l.id} stalled, trial ${trial}`),
    );
    validate(g);
  }
  assert.ok(cuts > 100 && moving > 100, `cuts ${cuts}, moving ${moving}`);
});
