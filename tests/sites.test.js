import test from "node:test";
import assert from "node:assert/strict";
import * as T from "three";
import { createSites } from "../src/sites.js";
import { alignment } from "../src/alignment.js";
import { sitesFor } from "../src/sim.js";

function buildings(group) {
  const result = [];
  const matrix = new T.Matrix4(),
    color = new T.Color();
  for (const mesh of group.children) {
    mesh.geometry.computeBoundingBox();
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, matrix);
      mesh.getColorAt(i, color);
      const bounds = mesh.geometry.boundingBox.clone().applyMatrix4(matrix);
      if (bounds.max.y > 0.1) result.push({ bounds, color: color.getHex() });
    }
  }
  return result;
}

// Sample the centreline independently and check the actual rendered volumes.
// Flat street surfaces and station pads are intentionally below the tarmac.
function assertClear(group, sites, link) {
  const points = alignment({ sites }, link);
  const models = buildings(group);
  const p = new T.Vector3();
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1],
      b = points[i];
    const samples = Math.ceil(Math.hypot(a.x - b.x, a.z - b.z) / 0.15);
    for (let j = 0; j <= samples; j++) {
      p.set(
        a.x + ((b.x - a.x) * j) / samples,
        0,
        a.z + ((b.z - a.z) * j) / samples,
      );
      for (const { bounds } of models) {
        p.y = bounds.min.y;
        if (bounds.distanceToPoint(p) < (link.mode === "road" ? 0.94 : 0.63))
          assert.fail("Intrusion near " + p.toArray());
      }
    }
  }
}

test("approaching a clock tower moves the complete landmark off the road", () => {
  const sites = [
    { type: "city", x: 0, z: 0 },
    { type: "city", x: 21, z: -21 },
  ];
  const scene = new T.Scene();
  const original = createSites(scene, sites, 1);
  const link = { a: 1, b: 0, mode: "road" };
  const replacement = createSites(scene, sites, 1, [link]);
  scene.remove(original);
  assert.deepEqual(scene.children, [replacement]);
  const towers = (g) => buildings(g).filter((p) => p.color === 0x245764);
  assert.equal(towers(replacement).length, 2);
  assert.notDeepEqual(towers(replacement)[0], towers(original)[0]);
  assert.equal(
    buildings(replacement).filter((p) => p.color === 0x3e5363).length,
    8,
  );
  assertClear(replacement, sites, link);
});

test("bent approaches clear the entire factory, rural and quarry lots", () => {
  for (const type of ["quarry", "brick", "farm", "mill", "forest", "sawmill"]) {
    const sites = [
      { type, x: 0, z: 0 },
      { type: "city", x: 24, z: 0 },
    ];
    const links = [
      { a: 0, b: 1, mode: "rail", bend: 0.27 },
      { a: 1, b: 0, mode: "road", bend: 0.25 },
    ];
    const group = createSites(new T.Scene(), sites, 13, links);
    for (const link of links) assertClear(group, sites, link);
    assert.ok(
      buildings(group).some((p) => p.bounds.max.x < 7 && p.bounds.max.y > 1.5),
    );
  }
});

test("dense hub rebuild is independent of link order and preserves all clock towers", () => {
  const sites = sitesFor(1950);
  const links = sites
    .slice(1)
    .map((_, i) => ({ a: 0, b: i + 1, mode: "road" }));
  const create = (ls) => createSites(new T.Scene(), sites, 1950, ls);
  const forward = create(links),
    backward = create([...links].reverse());
  assert.equal(
    buildings(forward).filter((p) => p.color === 0x245764).length,
    3,
  );
  assert.deepEqual(
    forward.children.map((m) => m.instanceMatrix.array),
    backward.children.map((m) => m.instanceMatrix.array),
  );
});

test("each storage expansion adds a warehouse while keeping approaches clear", () => {
  for (const type of ["quarry", "brick", "farm", "mill", "forest", "sawmill"]) {
    const sites = [
      { type, x: 0, z: 0 },
      { type: "junction", x: 23, z: 8 },
    ];
    const link = { a: 0, b: 1, mode: "road", bend: 0.14 };
    const draw = () => createSites(new T.Scene(), sites, 42, [link]);
    const original = buildings(draw());
    for (const level of [0, 1, 2]) {
      sites[0].warehouseLevel = level;
      const group = draw();
      if (!level) assert.deepEqual(buildings(group), original);
      const annexes = buildings(group).filter(
        (part) => part.color === 0x437480,
      );
      assert.equal(annexes.length, level, type);
      assertClear(group, sites, link);
    }
  }
});
