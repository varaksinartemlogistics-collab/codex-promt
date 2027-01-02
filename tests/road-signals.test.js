import test from "node:test";
import assert from "node:assert/strict";
import {
  roadSignals,
  roadSignalCheck,
  signalBlocked,
  greenApproach,
  greenTicks,
  clearanceTicks,
  stopMargin,
  yieldTicks,
} from "../src/road-signals.js";
import { center, distanceAt, crossingCheck } from "../src/crossings.js";
import { itinerary, length } from "../src/alignment.js";
import { holdRoad, roadTraffic } from "../src/headway.js";
import { roadDelay } from "../src/sim.js";

function setup() {
  return {
    tick: 0,
    sites: [
      [-50, 0],
      [50, 0],
      [0, -50],
      [0, 50],
    ].map(([x, z]) => ({ x, z })),
    links: [
      { mode: "road", a: 0, b: 1 },
      { mode: "road", a: 2, b: 3 },
    ],
    lines: [],
  };
}
function add(g, path, returning = false) {
  const line = {
    id: g.lines.length + 1,
    mode: "road",
    path,
    returning,
    wait: 0,
    length: length(itinerary(g, path, "road")),
    distance: 0,
  };
  g.lines.push(line);
  return line;
}
function place(line, at) {
  line.distance = distanceAt(line, at);
}
const slot = greenTicks + clearanceTicks;

test("sampled curves, shared junctions, no station or parallel signals; cache follows rebuild", () => {
  const g = setup();
  g.links[0].bend = 0.2;
  assert.equal(roadSignals(g).length, 1);
  assert.equal(roadSignals(g)[0].z, 20);
  assert.equal(roadSignals(g), roadSignals(g));
  g.links.pop();
  assert.equal(roadSignals(g).length, 0);
  const j = setup();
  j.sites.push({ x: 0, z: 0, type: "junction" });
  j.links = [0, 1, 2, 3].map((a) => ({ mode: "road", a, b: 4 }));
  assert.equal(roadSignals(j).length, 1);
  assert.equal(roadSignals(j)[0].approaches.length, 4);
  j.links.pop();
  assert.equal(roadSignals(j)[0].approaches.length, 3);
  j.links.pop();
  assert.equal(roadSignals(j).length, 0);
  const station = setup();
  station.sites[0].x = -5;
  assert.equal(roadSignals(station).length, 0);
  const parallel = setup();
  parallel.sites[2].z = parallel.sites[3].z = 5;
  assert.equal(roadSignals(parallel).length, 0);
});

test("both directions stop on red, swept movement cannot jump a light; committed vehicles clear", () => {
  for (const returning of [false, true]) {
    const g = setup(),
      car = add(g, [0, 1], returning),
      sign = returning ? -1 : 1;
    g.tick = slot;
    place(car, 50 - sign * (stopMargin + 0.1));
    assert.equal(signalBlocked(g, car, car.distance + sign * 10), true);
    assert.equal(
      roadDelay(g, car, car.distance + sign * 0.35),
      "Красный светофор",
    );
    g.tick = 0;
    assert.equal(signalBlocked(g, car, car.distance + sign * 0.35), false);
    g.tick = greenTicks;
    assert.equal(signalBlocked(g, car, car.distance + sign * 0.35), true);
    place(car, 50 - sign * 2);
    assert.equal(signalBlocked(g, car, car.distance + sign * 0.35), false);
    car.mode = "rail";
    assert.equal(signalBlocked(g, car, car.distance + sign * 10), false);
  }
});

test("new green waits for the previous vehicle to clear; clone preserves phases and occupancy", () => {
  const g = setup(),
    a = add(g, [0, 1]),
    b = add(g, [2, 3]);
  place(a, 51);
  place(b, 50 - stopMargin - 0.1);
  g.tick = slot;
  assert.ok(signalBlocked(g, b, b.distance + 0.35));
  const restored = JSON.parse(JSON.stringify(g));
  assert.ok(
    signalBlocked(
      restored,
      restored.lines[1],
      restored.lines[1].distance + 0.35,
    ),
  );
  assert.equal(greenApproach(g, roadSignals(g)[0]).link, g.links[1]);
  place(a, 54);
  assert.equal(signalBlocked(g, b, b.distance + 0.35), false);
  a.wait = 1;
  place(a, 50);
  assert.equal(signalBlocked(g, b, b.distance + 0.35), false);
});

test("a vehicle stopped in the box cannot hold a green approach forever", () => {
  const g = setup(),
    stuck = add(g, [0, 1]),
    waiting = add(g, [2, 3]);
  place(stuck, 50);
  place(waiting, 50 - stopMargin - 0.1);
  const next = waiting.distance + 0.35;
  g.tick = slot + yieldTicks - 1;
  assert.equal(signalBlocked(g, waiting, next), true);
  g.tick = slot + yieldTicks;
  assert.equal(signalBlocked(g, waiting, next), false);
  g.tick = slot + greenTicks;
  assert.equal(signalBlocked(g, waiting, next), true);
});

test("at a junction only traffic turning onto the same road is followed", () => {
  for (const [path, held] of [
    [[2, 4, 3], false],
    [[2, 4, 1], true],
  ]) {
    const g = setup();
    g.sites.push({ x: 0, z: 0, type: "junction" });
    g.links = [0, 1, 2, 3].map((a) => ({ mode: "road", a, b: 4 }));
    const a = add(g, [0, 4, 1]),
      b = add(g, path);
    place(a, 49.9);
    place(b, 51);
    assert.equal(holdRoad(g, a, a.distance + 0.35), held);
  }
});

test("shared-node green approach is not blocked by a nearer red approach, outgoing leg has no second red", () => {
  const g = setup();
  g.sites.push({ x: 0, z: 0, type: "junction" });
  g.links = [0, 1, 2, 3].map((a) => ({ mode: "road", a, b: 4 }));
  const a = add(g, [0, 4, 1]),
    b = add(g, [2, 4, 3]);
  place(a, 50 - stopMargin - 0.05);
  place(b, 50 - stopMargin - 0.01);
  assert.equal(signalBlocked(g, a, a.distance + 0.35), false);
  assert.equal(holdRoad(g, a, a.distance + 0.35), false);
  assert.equal(signalBlocked(g, b, b.distance + 0.35), true);
  g.tick = 2 * slot;
  assert.equal(signalBlocked(g, b, b.distance + 0.35), false);
  place(a, 50);
  assert.ok(signalBlocked(g, b, b.distance + 0.35));
});

for (const shared of [false, true])
  test(`long queues drain without overlap or starvation (${shared ? "shared node" : "geometric crossing"})`, () => {
    const g = setup();
    if (shared) {
      g.sites.push({ x: 0, z: 0, type: "junction" });
      g.links = [0, 1, 2, 3].map((a) => ({ mode: "road", a, b: 4 }));
    }
    const cars = [];
    for (const path of shared
      ? [
          [0, 4, 1],
          [2, 4, 3],
        ]
      : [
          [0, 1],
          [2, 3],
        ])
      for (const returning of [false, true])
        for (let i = 0; i < 14; i++) {
          const c = add(g, path, returning);
          place(c, returning ? 53 + i * 2.7 : 47 - i * 2.7);
          cars.push(c);
        }
    const before = structuredClone(g);
    for (let tick = 0; tick < 3000; tick++) {
      g.tick++;
      for (const c of cars) {
        const next = Math.min(
          c.length,
          Math.max(0, c.distance + (c.returning ? -0.35 : 0.35)),
        );
        if (!signalBlocked(g, c, next) && !holdRoad(g, c, next))
          c.distance = next;
        if (c.distance === (c.returning ? 0 : c.length)) c.wait = 1;
      }
      for (let i = 0; i < cars.length; i++)
        for (let j = i + 1; j < cars.length; j++) {
          const a = cars[i],
            b = cars[j];
          if (
            a.wait ||
            b.wait ||
            a.returning !== b.returning ||
            a.path[0] !== b.path[0]
          )
            continue;
          assert.ok(Math.abs(center(a) - center(b)) >= 2.4 - 1e-7);
        }
    }
    assert.ok(
      cars.every((c) => c.wait),
      "all 56 vehicles must clear the junction",
    );
    assert.equal(before.lines.length, 56);
  });

test("integrated step and validated save/load preserve junction phases and completed trips", async () => {
  const { newGame, build, buy, step } = await import("../src/sim.js");
  const { addJunction } = await import("../src/junctions.js");
  const { encode, decode } = await import("../src/storage.js");
  const g = newGame(1950);
  const node = addJunction(g, "road", { x: -29, z: 1 });
  for (const id of [1, 2, 4, 5]) build(g, id, node, "road", 0);
  buy(g, 1, 2, "road");
  buy(g, 4, 5, "road");
  for (let i = 0; i < 400; i++) step(g);
  const restored = decode(encode(g));
  for (let i = 0; i < 1600; i++) {
    step(g);
    step(restored);
  }
  assert.deepEqual(restored, g);
  assert.ok(g.lines.every((line) => line.trips > 0));
});

test("indexed and full-scan traffic agree over multiple light cycles at a geometric crossing", () => {
  const g = setup();
  for (const path of [
    [0, 1],
    [2, 3],
  ]) {
    for (const at of [46, 41, 36]) place(add(g, path), at);
  }
  const reference = structuredClone(g);
  for (let tick = 0; tick < slot * 4; tick++) {
    for (const game of [reference, g]) {
      game.tick++;
      const road = game === g && {
        lines: roadTraffic(game),
        signal: roadSignalCheck(game),
        crossing: crossingCheck(game),
      };
      for (const line of game.lines) {
        const next = Math.min(line.length, line.distance + 0.35);
        if (!roadDelay(game, line, next, road || undefined)) {
          line.distance = next;
          if (road) road.lines.update(line);
        }
      }
    }
    assert.deepEqual(g.lines, reference.lines);
  }
  assert.ok(g.lines.every((line) => line.distance > 55));
});
