import { inDepot } from "./terminals.js";
import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

// Distances run from A to B even when travelling back. Rail consists are
// push-pull sets: they reverse without flipping the cars at the platform.
import { center, pitch, cars as carCount } from "./crossings.js";
import { holdRoad, roadLinesBySite } from "./headway.js";
import { originOf } from "./cargo.js";
import { cargo, cargoFor, lineVehicle, vehicleRenderer } from "./content.js";
import { sidingWait } from "./blocks.js";
import { loopShift } from "./sidings.js";
import { doubleShift } from "./double-track.js";
import { itinerary, segment, length } from "./alignment.js";

const paths = new WeakMap();
function sample(game, line, distance) {
  let track = paths.get(line.path);
  if (!track) {
    const points = itinerary(game, line.path, line.mode);
    let at = 0;
    track = points.slice(1).map((b, i) => {
      const a = points[i];
      const size = Math.hypot(b.x - a.x, b.z - a.z);
      const start = at;
      at += size;
      return {
        x: a.x,
        z: a.z,
        dx: (b.x - a.x) / size,
        dz: (b.z - a.z) / size,
        start,
        end: at,
      };
    });
    paths.set(line.path, track);
  }
  let low = 0,
    high = track.length - 1;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (distance <= track[mid].end) high = mid;
    else low = mid + 1;
  }
  const { x, z, dx, dz, start } = track[low];
  const offset = distance - start;
  return { x: x + offset * dx, z: z + offset * dz, dx, dz };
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
  const road = name === "bus" || name.endsWith("truck");
  const passenger = name === "bus" || name === "coach";
  const l = road ? 1.57 : 1.75,
    w = road ? 0.59 : 0.71;
  const body =
    {
      truck: yellow,
      bus: teal,
      "dump-truck": 0xdda13a,
      "hopper-wagon": 0x527082,
      "flatbed-truck": 0x7d99b3,
      "flatbed-wagon": 0x7b8791,
    }[name] ?? red;
  if (name === "engine-couplers") {
    for (const end of [-1, 1])
      box(rubber, (pitch / 2 - 0.045) * end, 0.27, 0, 0.09, 0.086, 0.165);
  } else if (name.startsWith("load/")) {
    const type = name.slice(5);
    const shade =
      {
        quarry: 0xab9e88,
        forest: 0x995d25,
        sawmill: 0xd19a58,
        brick: 0xb83616,
        farm: 0xffc333,
        mill: white,
      }[type] ??
      cargo[type].color ??
      white;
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
        box(body, 0.517, 0.378, 0, 0.532, 0.35, w);
        box(glass, 0.517, 0.622, 0, 0.535, 0.207, w);
        box(body, 0.517, 0.748, 0, 0.538, 0.065, w);
        box(steel, 0.79, 0.407, 0, 0.018, 0.116, 0.305);
      } else box(rubber, 0, 0.26, 0, pitch, 0.086, 0.165);
      box(steel, offset, 0.267, 0, bedLength, 0.084, w);
      const hopper = name === "hopper-wagon" || name === "dump-truck";
      const flat = name.startsWith("flatbed");
      const sideHeight = flat ? 0.12 : hopper ? 0.39 : 0.29;
      const sideY = 0.3 + sideHeight / 2;
      for (let side of [-1, 1]) {
        box(
          body,
          offset,
          sideY,
          side * (w / 2 - 0.022),
          bedLength,
          sideHeight,
          0.05,
        );
        box(
          body,
          offset + side * (bedLength / 2 - 0.028),
          sideY,
          0,
          0.054,
          sideHeight,
          w,
        );
        for (let i = -2; i <= 2; i++)
          box(
            body,
            offset + i * bedLength * 0.21,
            sideY,
            (side * w) / 2,
            0.047,
            sideHeight + 0.018,
            0.05,
          );
      }
      if (hopper) {
        box(steel, offset, 0.23, 0, bedLength * 0.62, 0.21, w * 0.67);
        box(
          white,
          offset + 0.14,
          0.54,
          w / 2 + 0.006,
          bedLength * 0.31,
          0.03,
          0.014,
        );
        box(
          white,
          offset + 0.14,
          0.54,
          -w / 2 - 0.006,
          bedLength * 0.31,
          0.03,
          0.014,
        );
      }
    }
  }
  const geometry = mergeGeometries(parts);
  models.set(name, geometry);
  return geometry;
}

// Every car of a model is an instance of one shared mesh instead of a mesh of
// its own: a crowded map draws all its vehicles in a few calls, not one call
// per car (docs/progress.md, раздел 48). The payload of a truck or wagon is a
// second instance in the load's own mesh, hidden when there is nothing loaded.
const emptyAssets = new Map();
const visualAssets = { engine: "diesel-freight", bus: "city-bus" };
const sampledBogieHalfLength = 0.2;

export function createTraffic(scene, game) {
  const fleets = new Map();
  let activeAssets;
  const wheelTravel = new WeakMap();
  function grow(entry) {
    const old = entry.mesh;
    const mesh = new T.InstancedMesh(
      entry.part?.geometry ?? model(entry.name),
      entry.part?.material ?? material,
      entry.capacity * 2,
    );
    if (old) {
      // Matrices already written this frame move over to the bigger mesh.
      mesh.instanceMatrix.array.set(old.instanceMatrix.array);
      scene.remove(old);
      old.dispose();
    }
    // Instances move all over the map: the bounds of the single car do not
    // describe them, so the whole mesh is never culled.
    mesh.name = entry.name;
    mesh.userData.sharedAsset = true;
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    mesh.count = 0;
    entry.mesh = mesh;
    entry.capacity *= 2;
    scene.add(mesh);
  }
  function fleet(name, part) {
    const key = part ?? name;
    let entry = fleets.get(key);
    if (entry) return entry;
    entry = { name, part, capacity: 32, used: 0, mesh: null };
    fleets.set(key, entry);
    grow(entry);
    return entry;
  }
  function emit(name, matrix, part) {
    const entry = fleet(name, part);
    if (entry.used >= entry.capacity) grow(entry);
    entry.mesh.setMatrixAt(entry.used++, matrix);
  }
  // Local transform of the load on a truck: a little smaller and shifted to
  // the back, as the child mesh used to be.
  const carrying = new T.Matrix4()
    .makeTranslation(-0.27, 0, 0)
    .multiply(new T.Matrix4().makeScale(0.55, 0.95, 0.85));
  const world = new T.Matrix4();
  const loaded = new T.Matrix4();
  const partMatrix = new T.Matrix4();
  const animated = new T.Matrix4();
  const roll = new T.Matrix4();
  function railPoint(line, distance) {
    return loopShift(
      game,
      line,
      distance,
      doubleShift(
        game,
        line,
        distance,
        sample(game, line, distance),
        linkSizes(game, line),
      ),
    );
  }
  function roadWheelState(line) {
    const at = center(line);
    const sign = line.returning ? -1 : 1;
    const before = sample(game, line, at);
    const after = sample(game, line, at + sign * 0.7);
    const turn = Math.atan2(
      before.dx * after.dz - before.dz * after.dx,
      before.dx * after.dx + before.dz * after.dz,
    );
    const previous = wheelTravel.get(line);
    const travelled = previous
      ? previous.travelled + Math.min(Math.abs(previous.at - at), 2)
      : 0;
    wheelTravel.set(line, { at, travelled });
    return { travelled, steer: T.MathUtils.clamp(-turn, -0.36, 0.36) };
  }
  function emitAsset(type, parts, line, at, quality) {
    const wheel =
      type === "bus" && quality !== "low" ? roadWheelState(line) : undefined;
    for (const part of parts) {
      if (part.name.startsWith("wheel-") && wheel) {
        animated
          .makeRotationY(part.name.startsWith("wheel-front") ? wheel.steer : 0)
          .multiply(
            roll.makeRotationZ(-wheel.travelled / Math.max(part.radius, 0.06)),
          )
          .copyPosition(part.transform);
        partMatrix.multiplyMatrices(world, animated);
      } else if (part.name.startsWith("bogie-")) {
        const pivot = at + part.transform.elements[12];
        const back = railPoint(line, pivot - sampledBogieHalfLength);
        const front = railPoint(line, pivot + sampledBogieHalfLength);
        partMatrix
          .makeRotationY(-Math.atan2(front.z - back.z, front.x - back.x))
          .setPosition(
            (front.x + back.x) / 2,
            0.19 + part.transform.elements[13],
            (front.z + back.z) / 2,
          );
      } else {
        partMatrix.multiplyMatrices(world, part.transform);
      }
      emit(visualAssets[type] + "/" + part.name, partMatrix, part);
    }
    if (type === "engine") emit("engine-couplers", world);
  }
  return function update(imported = emptyAssets, quality = "high") {
    if (imported !== activeAssets) {
      for (const [key, entry] of fleets) {
        if (!entry.part) continue;
        scene.remove(entry.mesh);
        entry.mesh.dispose();
        fleets.delete(key);
      }
      activeAssets = imported;
    }
    for (const entry of fleets.values()) entry.used = 0;
    const queueHeads = new Map();
    for (const line of game.lines) {
      if (line.mode !== "road" || !line.wait) continue;
      const stop = line.returning ? line.b : line.a;
      queueHeads.set(stop, Math.min(queueHeads.get(stop) ?? Infinity, line.id));
    }
    const roadIndex = queueHeads.size ? roadLinesBySite(game.lines) : undefined;
    for (const line of game.lines) {
      const road = line.mode === "road";
      const count = road ? 1 : carCount(line);
      let visible =
        !inDepot(line) &&
        (line.queuedAt == null || sidingWait(game, line) !== undefined);
      if (road && line.wait) {
        const stop = line.returning ? line.b : line.a;
        visible =
          queueHeads.get(stop) === line.id &&
          !holdRoad(game, line, line.distance, true, roadIndex);
      }
      if (!visible) continue;
      const load = "load/" + cargoFor(game.sites[originOf(line)].type);
      const power = vehicleRenderer(line);
      const wagon = road ? undefined : vehicleRenderer(line, true);
      const wagonCapacity = lineVehicle(line).load;
      for (let i = 0; i < count; i++) {
        let at;
        if (road) {
          const p = lane(game, line);
          world
            .makeRotationY(-Math.atan2(p.dz, p.dx))
            .setPosition(p.x, 0.12, p.z);
        } else {
          // Sample each end independently so adjacent couplers meet at bends.
          const back = center(line) + (i - count / 2) * pitch;
          at = back + pitch / 2;
          const a = railPoint(line, back);
          const b = railPoint(line, back + pitch);
          world
            .makeRotationY(-Math.atan2(b.z - a.z, b.x - a.x))
            .setPosition((a.x + b.x) / 2, 0.18, (a.z + b.z) / 2);
        }
        const style = road || i === count - 1 ? power : wagon;
        const type =
          style === "locomotive"
            ? "engine"
            : style === "passenger-wagon"
              ? "coach"
              : style === "freight-wagon"
                ? "wagon"
                : style;
        const parts = imported.get(visualAssets[type]);
        if (parts) emitAsset(type, parts, line, at, quality);
        else emit(type, world);
        if (
          !line.passenger &&
          (road || i < count - 1) &&
          line.load > i * wagonCapacity
        ) {
          if (road) emit(load, loaded.multiplyMatrices(world, carrying));
          else emit(load, world);
        }
      }
    }
    for (const entry of fleets.values()) {
      entry.mesh.count = entry.used;
      entry.mesh.visible = entry.used > 0;
      if (entry.used) entry.mesh.instanceMatrix.needsUpdate = true;
    }
  };
}
