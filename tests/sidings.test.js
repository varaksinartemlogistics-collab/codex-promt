import test from "node:test";
import assert from "node:assert/strict";
import { Scene } from "three";
import { createTraffic } from "../src/traffic.js";
import {
  build,
  buy,
  newGame,
  quote,
  sell,
  step,
  upgradeSiding,
  validate,
} from "../src/sim.js";
import { addJunction, sidingCost } from "../src/junctions.js";
import { sections, sidingWait } from "../src/blocks.js";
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
  run(g, 3000, () => {
    crowd(g);
    draw();
    for (const node of [g.sites[near], g.sites[far]]) {
      // Terminals hold any number of trains in one spot, so only trains well
      // out on the line are compared.
      const cars = g.lines.flatMap((l, train) =>
        l.distance < 3 || l.distance > l.length - 3
          ? []
          : scene.children
              .slice(train * 4, train * 4 + 4)
              .filter(
                (car) =>
                  car.visible &&
                  Math.hypot(car.position.x - node.x, car.position.z - node.z) <
                    4,
              )
              .map((car) => ({ car, train })),
      );
      for (const a of cars)
        for (const b of cars) {
          if (a.train >= b.train) continue;
          const gap = Math.hypot(
            a.car.position.x - b.car.position.x,
            a.car.position.z - b.car.position.z,
          );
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
