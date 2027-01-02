// Rail station platforms. A train needs one to stand at a terminal; without a
// free one it waits outside, holding no track and no cargo, first come first
// served. Every platform also adds a departure slot to the station. A route may be
// assigned a platform at a terminal: `line.berths` maps the station to a number.
import {
  BoxGeometry,
  Color,
  InstancedMesh,
  Matrix4,
  MeshLambertMaterial,
  Vector3,
} from "three";
import { segment } from "./alignment.js";
import { inDepot, originIndex } from "./terminals.js";
import { goesFirst } from "./priority.js";

export const maxPlatforms = 4;
export const platformCost = 200_000;

export const platforms = (site) => site.platforms ?? 1;

export const awaitsPlatform = (line) =>
  line.mode === "rail" &&
  line.wait > 0 &&
  line.platform === undefined &&
  !inDepot(line);

const standing = (game, index, lines = game.lines) =>
  lines.filter(
    (line) =>
      line.mode === "rail" &&
      line.wait &&
      !inDepot(line) &&
      originIndex(line) === index,
  );

export const assignedPlatform = (line, index) => line.berths?.[index];

export function assignPlatform(line, index, number) {
  const berths = { ...line.berths };
  if (number) berths[index] = number;
  else delete berths[index];
  if (Object.keys(berths).length) line.berths = berths;
  else delete line.berths;
}

// The assigned platform a waiting train cannot have yet because it is occupied.
export function busyAssignment(game, line) {
  const index = originIndex(line);
  const own = assignedPlatform(line, index);
  const busy = standing(game, index).some((other) => other.platform === own);
  return busy ? own : undefined;
}

export function platformStatus(game, index) {
  const here = standing(game, index);
  const busy = here.filter((line) => line.platform !== undefined).length;
  return {
    total: platforms(game.sites[index]),
    busy,
    waiting: here.length - busy,
  };
}

// True once the train stands at a platform of its terminal. A higher priority
// route goes first, then trains that came earlier keep their claim: an assigned
// one on its platform, any other on one of those left. A train waiting for a
// busy platform does not hold up the rest.
export function takePlatform(game, line, lines = game.lines) {
  if (line.mode !== "rail" || line.platform !== undefined) return true;
  const index = originIndex(line);
  const free = new Set();
  for (let n = 1; n <= platforms(game.sites[index]); n++) free.add(n);
  const ahead = [];
  for (const other of standing(game, index, lines)) {
    if (other === line) continue;
    if (other.platform !== undefined) free.delete(other.platform);
    else if (
      goesFirst(game, other, line, other.arrivedAt ?? 0, line.arrivedAt ?? 0)
    )
      ahead.push(other);
  }
  let anywhere = 0;
  for (const other of ahead) {
    const number = assignedPlatform(other, index);
    if (number === undefined) anywhere++;
    else free.delete(number);
  }
  if (free.size <= anywhere) return false;
  let number = assignedPlatform(line, index);
  if (number === undefined) {
    // Leave assigned platforms to their routes while another one is free.
    const spare = [...free].find(
      (n) => !game.lines.some((other) => assignedPlatform(other, index) === n),
    );
    number = spare ?? [...free][0];
  } else if (!free.has(number)) return false;
  line.platform = number;
  return true;
}

export function leavePlatform(line) {
  delete line.platform;
  delete line.arrivedAt;
}

export function validPlatforms(game) {
  const taken = new Set();
  const assigned = ({ mode, a, b, berths }) =>
    berths === undefined ||
    (mode === "rail" &&
      !!berths &&
      typeof berths === "object" &&
      !Array.isArray(berths) &&
      Object.keys(berths).length > 0 &&
      Object.entries(berths).every(
        ([key, number]) =>
          (key === String(a) || key === String(b)) &&
          Number.isInteger(number) &&
          number >= 1 &&
          number <= platforms(game.sites[key]),
      ));
  return game.lines.every((line) => {
    const { platform, arrivedAt } = line;
    if (!assigned(line)) return false;
    if (platform === undefined && arrivedAt === undefined) return true;
    if (line.mode !== "rail" || !line.wait) return false;
    if (
      arrivedAt !== undefined &&
      !(
        Number.isSafeInteger(arrivedAt) &&
        arrivedAt >= 0 &&
        arrivedAt <= game.tick
      )
    )
      return false;
    if (platform === undefined) return true;
    const index = originIndex(line);
    const key = index + ":" + platform;
    if (
      !Number.isInteger(platform) ||
      platform < 1 ||
      platform > platforms(game.sites[index]) ||
      taken.has(key)
    )
      return false;
    taken.add(key);
    return true;
  });
}

const gap = (p, a, b) => {
  const dx = b.x - a.x,
    dz = b.z - a.z;
  const t = Math.max(
    0,
    Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz)),
  );
  return Math.hypot(p.x - a.x - t * dx, p.z - a.z - t * dz);
};

// A spot beside the railway for the depot shed, as clear as possible of every
// road and track leaving the station. `frame` turns track coordinates into world.
function depotPlot(game, index, frame) {
  const paths = game.links
    .filter((link) => link.a === index || link.b === index)
    .map(({ a, b, mode }) => segment(game, index, a === index ? b : a, mode));
  const score = ({ x, z }) => {
    const p = new Vector3(x, 0, z).applyMatrix4(frame);
    let clear = 2;
    for (const path of paths)
      for (let i = 1; i < path.length; i++)
        clear = Math.min(clear, gap(p, path[i - 1], path[i]));
    return clear - x * 0.02;
  };
  return [6.2, 7.4, 8.6]
    .flatMap((x) => [-1.7, 1.7].map((z) => ({ x, z })))
    .reduce((best, spot) => (score(spot) > score(best) ? spot : best));
}

// Platform slabs beside the track, along the first railway leaving the station.
export function platformModels(game) {
  const parts = [];
  game.sites.forEach((site, index) => {
    if (site.type === "junction") return;
    const link = game.links.find(
      (l) => l.mode === "rail" && (l.a === index || l.b === index),
    );
    if (!link) return;
    const [from, to] = segment(
      game,
      index,
      link.a === index ? link.b : link.a,
      "rail",
    );
    const frame = new Matrix4()
      .makeRotationY(-Math.atan2(to.z - from.z, to.x - from.x))
      .setPosition(from.x, 0, from.z);
    const slab = (x, y, z, w, h, d, color) =>
      parts.push({
        matrix: new Matrix4()
          .makeScale(w, h, d)
          .setPosition(x, y, z)
          .premultiply(frame),
        color,
      });
    // Platforms alternate sides of the track, the second pair further out.
    for (let i = 0; i < platforms(site); i++) {
      const z = (i % 2 ? -1 : 1) * (0.85 + 0.75 * Math.floor(i / 2));
      const [x, size] = site.longPlatforms ? [3.1, 4.2] : [2.4, 2.8];
      slab(x, 0.2, z, size, 0.22, 0.42, 0xd9d3c4);
      slab(x, 0.33, z - Math.sign(z) * 0.17, size, 0.04, 0.07, 0xf2c14e);
    }
    if (site.depot) {
      const { x, z } = depotPlot(game, index, frame);
      const door = -Math.sign(z);
      slab(x, 0.52, z, 1.7, 0.86, 1.1, 0xb4654a);
      slab(x, 1.02, z, 1.9, 0.14, 1.28, 0x45535c);
      for (const dx of [-0.4, 0.4])
        slab(x + dx, 0.4, z + door * 0.57, 0.5, 0.6, 0.05, 0x2b3136);
      slab(x, 0.13, z + door * 0.75, 1.7, 0.05, 0.3, 0x8a8f91);
    }
  });
  const mesh = new InstancedMesh(
    new BoxGeometry(),
    new MeshLambertMaterial(),
    parts.length,
  );
  const color = new Color();
  parts.forEach((part, i) => {
    mesh.setMatrixAt(i, part.matrix);
    mesh.setColorAt(i, color.set(part.color));
  });
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}
