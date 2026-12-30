import { inDepot } from "./terminals.js";
import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

// Distances run from A to B even when travelling back. Rail consists are
// push-pull sets: they reverse without flipping the cars at the platform.
import { center, pitch, cars as carCount } from "./crossings.js";
import { holdRoad } from "./headway.js";
import { originOf } from "./cargo.js";
import { sidingWait } from "./blocks.js";
import { loopShift } from "./sidings.js";
import { doubleShift } from "./double-track.js";
import { itinerary, segment, length } from "./alignment.js";

const paths = new WeakMap();
function sample(game, line, distance) {
  if (!paths.has(line)) paths.set(line, itinerary(game, line.path, line.mode));
  const points = paths.get(line);

  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1],
      b = points[i];
    const length = Math.hypot(b.x - a.x, b.z - a.z);
    if (distance <= length || i === points.length - 1) {
      const dx = (b.x - a.x) / length,
        dz = (b.z - a.z) / length;
      return { x: a.x + distance * dx, z: a.z + distance * dz, dx, dz };
    }
    distance -= length;
  }
}

// Lengths of the links of a route, which never change under a running line.
const sizes = new WeakMap();
function linkSizes(game, line) {
  if (!sizes.has(line.path))
    sizes.set(
      line.path,
      line.path
        .slice(1)
        .map((to, i) => length(segment(game, line.path[i], to, line.mode))),
    );
  return sizes.get(line.path);
}

function lane(game, line) {
  const p = sample(game, line, center(line));
  const sign = line.returning ? -1 : 1;
  const dx = p.dx * sign,
    dz = p.dz * sign;
  return { x: p.x - 0.35 * dz, z: p.z + 0.35 * dx, dx, dz };
}

export function position(game, line) {
  const { x, z } =
    line.mode === "road" ? lane(game, line) : sample(game, line, center(line));
  return { x, z };
}

const material = new T.MeshLambertMaterial({ vertexColors: true });
const models = new Map();
const rubber = 0x202835,
  white = 0xfaf2d6,
  glass = 0x173749,
  yellow = 0xffad00;
const steel = 0x485960,
  red = 0xe74726,
  teal = 0x168484;

// One shared vertex-coloured geometry per body or load, including the wheels.
function model(name) {
  if (models.has(name)) return models.get(name);
  const parts = [];
  function part(geometry, color, x, y, z) {
    geometry.translate(x, y, z);
    const rgb = new T.Color(color);
    const count = geometry.attributes.position.count;
    const colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) rgb.toArray(colors, 3 * i);
    geometry.setAttribute("color", new T.BufferAttribute(colors, 3));
    parts.push(geometry);
  }
  function box(color, x, y, z, w, h, d) {
    part(new T.BoxGeometry(w, h, d), color, x, y, z);
  }
  function wheel(color, x, y, z, r, width) {
    part(
      new T.CylinderGeometry(r, r, width, 10).rotateX(Math.PI / 2),
      color,
      x,
      y,
      z,
    );
  }
  const road = name === "bus" || name === "truck";
  const passenger = name === "bus" || name === "coach";
  const l = road ? 1.57 : 1.75,
    w = road ? 0.59 : 0.71;
  const body = name === "truck" ? yellow : name === "bus" ? teal : red;
  if (name.startsWith("load/")) {
    const type = name.slice(5);
    const shade = {
      quarry: 0xab9e88,
      forest: 0x995d25,
      sawmill: 0xd19a58,
      brick: 0xb83616,
      farm: 0xffc333,
      mill: white,
    }[type];
    for (let i = -1; i <= 1; i++) {
      if (type === "forest") {
        part(
          new T.CylinderGeometry(0.098, 0.098, 1.58, 8).rotateZ(Math.PI / 2),
          shade,
          0,
          0.61,
          i * 0.19,
        );
      } else {
        box(shade, i * 0.49, 0.54, 0, 0.47, 0.32 + (i === 0 ? 0.1 : 0), 0.55);
      }
    }
  } else {
    box(rubber, 0, 0.17, 0, l, 0.14, w * 0.9);
    for (let side of [-1, 1]) {
      for (let x of [-0.54, 0.48]) {
        wheel(rubber, x, 0.121, side * w * 0.43, 0.12, 0.1);
        wheel(steel, x, 0.121, side * w * 0.52, 0.056, 0.025);
      }
      box(white, l / 2, 0.27, side * w * 0.32, 0.03, 0.075, 0.105);
      box(red, -l / 2, 0.27, side * w * 0.32, 0.03, 0.074, 0.095);
    }
    if (passenger) {
      box(white, 0, 0.46, 0, l, 0.5, w);
      box(body, 0, 0.325, 0, l + 0.01, 0.145, w + 0.01);
      box(glass, 0, 0.58, 0, l + 0.02, 0.235, w + 0.016);
      for (let j = -3; j <= 3; j++)
        box(white, (j * l) / 7, 0.585, 0, 0.036, 0.25, w + 0.023);
      box(body, 0, 0.735, 0, l, 0.075, w);
      box(white, 0, 0.791, 0, 0.69, 0.059, 0.4);
      box(steel, 0, 0.828, 0, 0.36, 0.025, 0.28);
      if (!road) box(rubber, 0, 0.36, 0, pitch, 0.26, 0.4);
    } else if (name === "engine") {
      box(red, 0, 0.48, 0, l, 0.55, w);
      box(yellow, 0, 0.39, 0, l + 0.012, 0.066, w + 0.013);
      box(steel, 0, 0.77, 0, l, 0.068, w);
      for (let side of [-1, 1]) {
        box(glass, side * 0.638, 0.645, 0, 0.489, 0.22, w + 0.015);
        box(red, side * 0.638, 0.804, 0, 0.496, 0.098, w + 0.025);
        box(steel, side * 0.225, 0.853, 0, 0.255, 0.123, 0.36);
        for (let j = -3; j <= 3; j++)
          box(rubber, j * 0.088, 0.63, (side * w) / 2, 0.042, 0.167, 0.02);
      }
    } else {
      const offset = road ? -0.27 : 0;
      const bedLength = road ? 0.99 : 1.73;
      if (road) {
        box(yellow, 0.517, 0.378, 0, 0.532, 0.35, w);
        box(glass, 0.517, 0.622, 0, 0.535, 0.207, w);
        box(yellow, 0.517, 0.748, 0, 0.538, 0.065, w);
        box(steel, 0.79, 0.407, 0, 0.018, 0.116, 0.305);
      } else box(rubber, 0, 0.26, 0, pitch, 0.086, 0.165);
      box(steel, offset, 0.267, 0, bedLength, 0.084, w);
      for (let side of [-1, 1]) {
        box(body, offset, 0.425, side * (w / 2 - 0.022), bedLength, 0.29, 0.05);
        box(
          body,
          offset + side * (bedLength / 2 - 0.028),
          0.425,
          0,
          0.054,
          0.29,
          w,
        );
        for (let i = -2; i <= 2; i++)
          box(
            body,
            offset + i * bedLength * 0.21,
            0.424,
            (side * w) / 2,
            0.047,
            0.31,
            0.05,
          );
      }
    }
  }
  const geometry = mergeGeometries(parts);
  models.set(name, geometry);
  return geometry;
}

function spawn(game, line, scene) {
  const road = line.mode === "road";
  const cars = [];
  const count = road ? 1 : carCount(line);
  for (let i = 0; i < count; i++) {
    const type = road
      ? line.passenger
        ? "bus"
        : "truck"
      : i === count - 1
        ? "engine"
        : line.passenger
          ? "coach"
          : "wagon";
    const car = new T.Mesh(model(type), material);
    car.receiveShadow = true;
    // Static shadow maps are not refreshed as vehicles move.
    if (type === "truck" || type === "wagon") {
      const payload = new T.Mesh(
        model("load/" + game.sites[originOf(line)].type),
        material,
      );
      if (road) {
        payload.scale.set(0.55, 0.95, 0.85);
        payload.position.x = -0.27;
      }
      car.add(payload);
    }
    scene.add(car);
    cars.push(car);
  }
  return cars;
}

export function createTraffic(scene, game) {
  const fleet = new Map();
  return function update() {
    const active = new Set(game.lines);
    for (const [line, cars] of fleet)
      if (!active.has(line)) {
        scene.remove(...cars);
        fleet.delete(line);
      }
    for (const line of active) {
      const size = line.mode === "road" ? 1 : carCount(line);
      if (fleet.get(line)?.length !== size) {
        scene.remove(...(fleet.get(line) ?? []));
        fleet.set(line, spawn(game, line, scene));
      }
      const cars = fleet.get(line);
      for (let i = 0; i < cars.length; i++) {
        const car = cars[i];
        // Waiting trains are held in the station until the route is clear,
        // but stand in the open at a passing siding.
        car.visible =
          !inDepot(line) &&
          (line.queuedAt == null || sidingWait(game, line) !== undefined);
        if (line.mode === "road" && line.wait) {
          const stop = line.returning ? line.b : line.a;
          car.visible =
            !holdRoad(game, line, line.distance, true) &&
            !game.lines.some(
              (other) =>
                other.mode === "road" &&
                other.wait &&
                other.id < line.id &&
                (other.returning ? other.b : other.a) === stop,
            );
        }
        if (car.children.length) car.children[0].visible = line.load > i * 8;
        if (line.mode === "road") {
          const p = lane(game, line);
          car.position.set(p.x, 0.12, p.z);
          car.rotation.y = -Math.atan2(p.dz, p.dx);
        } else {
          // Sample each end independently so adjacent couplers meet at bends.
          const back = center(line) + (i - cars.length / 2) * pitch;
          const [a, b] = [back, back + pitch].map((s) =>
            loopShift(
              game,
              line,
              s,
              doubleShift(
                game,
                line,
                s,
                sample(game, line, s),
                linkSizes(game, line),
              ),
            ),
          );
          car.position.set((a.x + b.x) / 2, 0.18, (a.z + b.z) / 2);
          car.rotation.y = -Math.atan2(b.z - a.z, b.x - a.x);
        }
      }
    }
  };
}
