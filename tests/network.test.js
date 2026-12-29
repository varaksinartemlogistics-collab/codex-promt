import { test } from "node:test";
import assert from "node:assert/strict";
import * as T from "three";
import { network } from "../src/network.js";
import { alignment } from "../src/alignment.js";

function fixture(sites, links) {
  const scene = new T.Scene();
  const game = { sites: sites.map(([x, z, type]) => ({ x, z, type })), links };
  const update = network({ scene, renderer: { shadowMap: {} } }, game);
  update();
  return { scene, update, game };
}

function instances(scene, hex) {
  const matrix = new T.Matrix4(),
    color = new T.Color(),
    parts = [];
  for (const mesh of scene.children) {
    for (let i = 0; i < mesh.count; i++) {
      mesh.getColorAt(i, color);
      if (color.getHex() !== hex) continue;
      mesh.getMatrixAt(i, matrix);
      parts.push({ mesh, matrix: matrix.clone() });
    }
  }
  return parts;
}

function stripes(scene) {
  const edge = instances(scene, 0xe5e4d7),
    dashes = instances(scene, 0xfff6cf);
  assert.ok(edge.length && dashes.length);
  return [...edge, ...dashes];
}

const east = { mode: "road", a: 0, b: 1 };
test("adding a junction cuts existing paint and reuses resources without duplicating station caps", () => {
  const { scene, update, game } = fixture(
    [
      [-20, 0],
      [20, 0],
      [0, -20],
      [0, 20],
      [20, 20],
    ],
    [east],
  );
  const old = stripes(scene)[0].mesh;
  let disposed = 0;
  old.addEventListener("dispose", () => disposed++);
  update();
  assert.equal(disposed, 0);
  game.links.push({ mode: "road", a: 2, b: 3 }, { mode: "road", a: 1, b: 4 });
  update();
  assert.equal(disposed, 1);
  assert.equal(old.parent, null);
  const caps = instances(scene, 0x50565d).filter(
    ({ mesh }) => mesh.geometry.type === "CylinderGeometry",
  );
  assert.equal(caps.length, 5);
  for (const { mesh, matrix } of stripes(scene)) {
    assert.equal(mesh.material, old.material);
    assert.equal(mesh.geometry, old.geometry);
    const bounds = new T.Box3()
      .setFromCenterAndSize(new T.Vector3(), new T.Vector3(1, 1, 1))
      .applyMatrix4(matrix);
    assert.ok(bounds.distanceToPoint(new T.Vector3(0, 0.125, 0)) > 1);
  }
});

test("curved and shallow rail crossings keep the whole stripe clear of ballast", () => {
  for (const bend of [0, 0.07, -0.13]) {
    const rail = { mode: "rail", a: 2, b: 3, bend };
    const { scene, game } = fixture(
      [
        [-22, 0],
        [22, 0],
        [-21, -3],
        [21, 3],
      ],
      [east, rail],
    );
    const points = alignment(game, rail).map(
      ({ x, z }) => new T.Vector3(x, 0, z),
    );
    const segments = points.slice(1).map((b, i) => new T.Line3(points[i], b));
    const nearest = new T.Vector3();
    for (const { matrix } of stripes(scene)) {
      const n = Math.ceil(matrix.elements[0] * 15);
      for (let j = 0; j <= n; j++) {
        const point = new T.Vector3(j / n - 0.5, 0, 0).applyMatrix4(matrix);
        point.y = 0;
        for (const segment of segments) {
          segment.closestPointToPoint(point, true, nearest);
          assert.ok(point.distanceTo(nearest) > 0.68);
        }
      }
    }
  }
});

test("curved city approaches stop painting before the local street grid", () => {
  const { scene } = fixture(
    [
      [-14, 0, "city"],
      [14, 0, "city"],
    ],
    [{ ...east, bend: 0.21 }],
  );
  for (const { matrix } of stripes(scene)) {
    for (const end of [-0.5, 0.5]) {
      const { x, z } = new T.Vector3(end, 0, 0).applyMatrix4(matrix);
      assert.ok(Math.hypot(14 - Math.abs(x), z) > 5.6);
    }
  }
});
