import test from "node:test";
import assert from "node:assert/strict";
import { addVehicle, build, buy, newGame, step } from "../src/sim.js";
import { cars as carCount } from "../src/crossings.js";
import { createTraffic, position } from "../src/traffic.js";

// The scene only needs to keep what the traffic layer adds and removes.
function scene() {
  const children = [];
  return {
    children,
    add: (...items) => children.push(...items),
    remove: (...items) => {
      for (const item of items) {
        const at = children.indexOf(item);
        if (at >= 0) children.splice(at, 1);
      }
    },
  };
}

// A road passenger line, a freight truck line and a freight train with wagons.
function fleet() {
  const g = newGame(1950);
  g.balance = 100_000_000;
  g.ledger[0].amount = 5_000_000;
  g.ledger.push({ tick: 0, label: "Тестовый взнос", amount: 95_000_000 });
  buy(g, 0, 6, "road");
  buy(g, 5, 6, "road");
  build(g, 1, 2, "rail", 0);
  buy(g, 1, 2, "rail");
  return g;
}

const drawn = (view) =>
  view.children.reduce((sum, mesh) => sum + mesh.count, 0);
const meshes = (view) => view.children.length;

// Cars and visible loads the traffic layer has to draw, counted from the save.
function expected(g, visible = () => true) {
  let total = 0;
  for (const line of g.lines) {
    if (!visible(line)) continue;
    const road = line.mode === "road";
    const count = road ? 1 : carCount(line);
    for (let i = 0; i < count; i++) {
      total++;
      const type = road
        ? line.passenger
          ? "bus"
          : "truck"
        : i === count - 1
          ? "engine"
          : line.passenger
            ? "coach"
            : "wagon";
      if ((type === "truck" || type === "wagon") && line.load > i * 8) total++;
    }
  }
  return total;
}

test("vehicles of every line share a few instanced meshes", () => {
  const view = scene();
  const g = fleet();
  const update = createTraffic(view, g);
  update();
  // A bus, a truck and a train of an engine and three wagons: one mesh per
  // kind of car or load, whatever the number of vehicles.
  const before = meshes(view);
  assert.ok(before <= 8, "meshes: " + before);
  assert.equal(drawn(view), expected(g));
  const first = drawn(view);
  // More vehicles on the same lines reuse the same meshes: two trains share
  // the engine mesh instead of adding a mesh per train.
  for (const line of [...g.lines]) addVehicle(g, line.id);
  update();
  assert.equal(meshes(view), before);
  assert.ok(drawn(view) > first, "more vehicles on the same meshes");
  assert.ok(
    view.children.some((mesh) => mesh.count >= 2),
    "a mesh holds several vehicles of its kind",
  );
  // Once the extra buses leave their stops, every car is drawn.
  for (let i = 0; i < 400; i++) step(g);
  update();
  assert.ok(meshes(view) <= 8, "meshes: " + meshes(view));
  assert.ok(drawn(view) >= 4, "drawn: " + drawn(view));
});

test("a road vehicle stands where the simulation puts it", () => {
  const view = scene();
  const g = fleet();
  const update = createTraffic(view, g);
  // Let the bus leave the terminal and drive.
  for (let t = 0; t < 200; t++) {
    step(g);
    if (g.lines[0].wait === 0 && g.lines[0].queuedAt == null) break;
  }
  assert.equal(g.lines[0].queuedAt, undefined);
  update();
  const line = g.lines[0];
  const p = position(g, line);
  let found = false;
  for (const mesh of view.children) {
    for (let i = 0; i < mesh.count; i++) {
      const array = mesh.instanceMatrix.array;
      const x = array[i * 16 + 12];
      const y = array[i * 16 + 13];
      const z = array[i * 16 + 14];
      if (Math.hypot(x - p.x, z - p.z) < 1e-6) {
        found = true;
        assert.ok(Math.abs(y - 0.12) < 1e-6, "road height " + y);
      }
    }
  }
  assert.ok(found, "the bus is drawn where the simulation puts it");
});

test("a hidden train and an empty hold emit no instances", () => {
  const view = scene();
  const g = fleet();
  const update = createTraffic(view, g);
  for (const line of g.lines) line.load = 0;
  update();
  const all = drawn(view);
  assert.equal(all, expected(g));
  // The train is queued at its terminal: held inside the station, not drawn.
  g.lines[2].queuedAt = g.tick;
  update();
  assert.equal(drawn(view), all - carCount(g.lines[2]));
  delete g.lines[2].queuedAt;
  // Both freight vehicles loaded: a truck body and the first wagon hold 8.
  g.lines[1].load = 8;
  g.lines[2].load = 8;
  update();
  assert.equal(drawn(view), all + 2);
  assert.equal(drawn(view), expected(g));
  // A loaded line drives on without growing the scene.
  for (let i = 0; i < 100; i++) step(g);
  update();
  assert.ok(meshes(view) <= 8);
  // Every line queued for track: no instance and the meshes are off.
  for (const line of g.lines) {
    line.queuedAt = g.tick;
    line.wait = 0;
  }
  update();
  assert.equal(drawn(view), 0);
  assert.ok(view.children.every((mesh) => mesh.visible === false));
});

test("many vehicles grow the instanced meshes without losing instances", () => {
  const view = scene();
  const g = newGame(1950);
  g.balance = 1_000_000_000;
  g.ledger.push({
    tick: 0,
    label: "Тестовый взнос",
    amount: g.balance - g.ledger[0].amount,
  });
  build(g, 1, 2, "rail", 0);
  const line = buy(g, 1, 2, "rail");
  for (let i = 0; i < 140; i++) addVehicle(g, line.id);
  const update = createTraffic(view, g);
  update();
  // 141 trains: the engine mesh and the wagon mesh grew, but there are still
  // only a few meshes and every train is drawn.
  assert.equal(drawn(view), expected(g));
  assert.ok(drawn(view) >= 141, "drawn: " + drawn(view));
  assert.ok(meshes(view) <= 4, "meshes: " + meshes(view));
  // Still all of them after the next update.
  const count = drawn(view);
  update();
  assert.equal(drawn(view), count);
});

test("growing an instanced fleet disposes the replaced instance buffer", () => {
  const view = scene();
  const g = fleet();
  const update = createTraffic(view, g);
  update();
  const firstBus = view.children.find((mesh) => mesh.name === "bus");
  let disposed = false;
  firstBus.addEventListener("dispose", () => {
    disposed = true;
  });
  const bus = g.lines[0];
  g.lines = Array.from({ length: 65 }, (_, i) => ({
    ...bus,
    id: i + 1,
    wait: 0,
    distance: bus.length * 0.5,
  }));
  update();
  assert.ok(disposed);
  assert.equal(view.children.find((mesh) => mesh.name === "bus").count, 65);
});
