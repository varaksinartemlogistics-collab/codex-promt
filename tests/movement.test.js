import test from "node:test";
import assert from "node:assert/strict";
import { Scene } from "three";
import { createTraffic, position } from "../src/traffic.js";
import { signals } from "../src/signals.js";
import { newGame, build, buy, step, roadDelay, validate } from "../src/sim.js";
import { decode, encode } from "../src/storage.js";
import { closed, crossings } from "../src/crossings.js";

test("simultaneously purchased log trucks leave separately and both make deliveries", () => {
  const g = newGame(1950);
  build(g, 7, 8, "road");
  const a = buy(g, 7, 8, "road"),
    b = buy(g, 7, 8, "road");
  const scene = new Scene(),
    draw = createTraffic(scene, g);
  // Cars are instances of a shared mesh; loads are separate instances.
  const drawn = () =>
    scene.children
      .filter((mesh) => mesh.visible && !mesh.name.startsWith("load/"))
      .reduce((sum, mesh) => sum + mesh.count, 0);
  for (let i = 0; i < 10; i++) step(g);
  assert.equal(roadDelay(g, b), "Ждёт выезда");
  assert.equal(b.load, 0);
  assert.equal(b.profit, 0);
  draw();
  assert.equal(drawn(), 1);
  const copy = decode(encode(g));
  let together = 0;
  for (let i = 0; i < 1000; i++) {
    step(g);
    step(copy);
    if (!a.wait && !b.wait && a.returning === b.returning) {
      const p = position(g, a),
        q = position(g, b);
      assert.ok(Math.hypot(p.x - q.x, p.z - q.z) >= 2.399);
      together++;
      if (together === 1) {
        draw();
        assert.equal(drawn(), 2);
      }
    }
  }
  assert.ok(together > 200 && a.trips >= 3 && b.trips >= 3);
  assert.deepEqual(validate(g), copy);
});

test("closed gate stops the bus, preserves fare and releases it after a reload", () => {
  const g = newGame(1950);
  build(g, 2, 3, "rail", 0);
  g.sites[2].stock = 24;
  const bus = buy(g, 0, 6, "road");
  buy(g, 2, 3, "rail");
  const gates = signals(g);
  const arm = gates.children[0].children.at(-1);
  assert.ok(arm.rotation.x > 1);
  for (let i = 0; i < 32; i++) step(g);
  gates.userData.update();
  assert.equal(arm.rotation.x, 0);
  assert.equal(roadDelay(g, bus), "Переезд закрыт");
  const previous = structuredClone(bus);
  const copy = decode(encode(g));
  for (let i = 0; i < 12; i++) {
    step(g);
    step(copy);
  }
  assert.deepEqual(bus, previous);
  for (let i = 0; i < 90; i++) {
    step(g);
    step(copy);
  }
  gates.userData.update();
  assert.equal(closed(g, crossings(g)[0]), false);
  assert.ok(arm.rotation.x > 1 && bus.trips > 0);
  assert.deepEqual(validate(g), copy);
});
