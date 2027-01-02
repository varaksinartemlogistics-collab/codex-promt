import { junctionLimit, mapSize } from "./maps.js";
// Cutting a node or a passing siding into a road or railway that is already
// built, vehicles and all.
// The track keeps its exact course: the halves of a bent link remember the
// sampled points they inherited as `shape`.
import { alignment, length } from "./alignment.js";
import {
  isJunction,
  junctionName,
  sidingApproach,
  validJunction,
} from "./junctions.js";
import { bridgeConflict, clearance } from "./planning.js";

const gap = (p, q) => Math.hypot(q.x - p.x, q.z - p.z);

// The point `share` of the way along the track from A, and the track's sampled
// points on either side of it.
export function cut(game, link, share) {
  const points = alignment(game, link);
  const target = length(points) * share;
  const before = [],
    after = [];
  let node,
    passed = 0;
  for (let i = 1; i < points.length; i++) {
    const p = points[i - 1],
      q = points[i],
      size = gap(p, q);
    if (!node && (passed + size >= target || i === points.length - 1)) {
      const t = (target - passed) / size;
      node = { x: p.x + t * (q.x - p.x), z: p.z + t * (q.z - p.z) };
    }
    passed += size;
    if (i === points.length - 1) break;
    const point = { x: q.x, z: q.z };
    if (passed < target - 1e-9) before.push(point);
    else if (passed > target + 1e-9) after.push(point);
  }
  return { node, before, after };
}

function half(a, b, shape, mode, double) {
  const link = { a, b, mode, bend: 0 };
  if (shape.length) link.shape = shape;
  if (double) link.double = true;
  return link;
}

// The node and the two links that would replace this one, or the reason why
// there is no room for them here. The node takes the next site index. A plain
// node can be cut into any track; a siding only into railway.
export function splice(game, link, share, siding = true) {
  if (!game.links.includes(link))
    return { problem: "Участок больше не существует" };
  if (siding && link.mode !== "rail")
    return { problem: "Разъезд строится только на железной дороге" };
  const number = game.sites.filter(isJunction).length + 1;
  if (number > junctionLimit(game.size))
    return { problem: "Достигнут предел узлов" };
  const { node, before, after } = cut(game, link, share);
  const at = { x: node.x, z: node.z };
  const fail = (problem) => ({ problem, node: at });
  if (
    [link.a, link.b].some((i) => {
      const site = game.sites[i];
      const room = siding ? sidingApproach : 6;
      return gap(site, at) < (isJunction(site) ? room : 10);
    })
  )
    return fail("Слишком близко к станции или узлу");
  const site = {
    type: "junction",
    mode: link.mode,
    name: junctionName(number),
    ...at,
  };
  if (siding) site.siding = true;
  if (!validJunction(game.sites, site, number, game.size))
    return fail("Здесь мешают мост, край карты или соседний объект");
  if (
    game.links.some(
      (other) =>
        other !== link && clearance(site, alignment(game, other)) < 2.2,
    )
  )
    return fail("Рядом проходит другой путь или дорога");
  // Halves no longer count as one link, so they must keep the bridge spacing
  // that any two separate links keep: a save is checked for it on loading.
  const first = [game.sites[link.a], ...before, site],
    second = [site, ...after, game.sites[link.b]];
  const crowded = (a, b) => bridgeConflict(a, b) || bridgeConflict(b, a);
  if (
    crowded(first, second) ||
    game.links.some((other) => {
      if (other === link) return false;
      const path = alignment(game, other);
      return crowded(first, path) || crowded(second, path);
    })
  )
    return fail("На мосту не хватает места");
  const index = game.sites.length;
  return {
    node: at,
    site,
    links: [
      half(link.a, index, before, link.mode, link.double),
      half(index, link.b, after, link.mode, link.double),
    ],
  };
}

// Stored shapes come from a sampled curve: short steps inside the valley.
export function validShape(game, link) {
  const { scale } = mapSize(game.size);
  const { shape, bend, mode } = link;
  if ((mode !== "rail" && mode !== "road") || bend || !Array.isArray(shape))
    return false;
  if (!shape.length || shape.length > 200) return false;
  if (
    !shape.every(
      (p) =>
        Number.isFinite(p?.x) &&
        Number.isFinite(p?.z) &&
        Math.abs(p.x) <= 62 * scale &&
        Math.abs(p.z) <= 42 * scale,
    )
  )
    return false;
  const points = alignment(game, link);
  return points.slice(1).every((q, i) => {
    const size = gap(points[i], q);
    return size > 0 && size <= 2.5;
  });
}
