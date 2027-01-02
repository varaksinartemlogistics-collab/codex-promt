import { alignment, secondTrackPath } from "./alignment.js";
import { clearance } from "./planning.js";
import { onBridge } from "./river.js";

import { junctionLimit, mapSize } from "./maps.js";
export const maxJunctions = junctionLimit("classic");
export const isJunction = (site) => site?.type === "junction";
export const isSiding = (site) => isJunction(site) && site.siding === true;
// A passing siding sits on open line: at most two tracks lead to it, each long
// enough for a standing train to be clear of the next station.
export const sidingApproach = 8;
export const sidingCost = 250_000;
export const junctionName = (number) => "Узел " + number;
// Green per approach at a signalled road node, in ticks. 60 is the default
// and is not stored.
export const signalGreens = [30, 60, 90, 120];
export const defaultGreen = 60;
const spacing = (site) => (isJunction(site) ? 6 : 10);
// Own green of single approaches: `{ <neighbour id>: ticks }`. Any allowed
// duration can override the node-wide green, including the default 60 ticks.
export function validGreens(greens) {
  if (greens === undefined) return true;
  if (!greens || typeof greens !== "object" || Array.isArray(greens))
    return false;
  const keys = Object.keys(greens);
  return (
    keys.length > 0 &&
    keys.every(
      (key) => /^(0|[1-9]\d*)$/.test(key) && signalGreens.includes(greens[key]),
    )
  );
}

export function validJunction(sites, site, number, size) {
  const { scale } = mapSize(size);
  const { x, z, mode, name } = site;
  return (
    isJunction(site) &&
    (mode === "road" || mode === "rail") &&
    name === junctionName(number) &&
    (site.siding === undefined || (site.siding === true && mode === "rail")) &&
    (site.green === undefined ||
      (mode === "road" &&
        site.green !== defaultGreen &&
        signalGreens.includes(site.green))) &&
    (mode === "road" || site.greens === undefined) &&
    validGreens(site.greens) &&
    Number.isFinite(x) &&
    Number.isFinite(z) &&
    Math.abs(x) <= 61 * scale &&
    Math.abs(z) <= 41 * scale &&
    !onBridge(x, z, 2.2) &&
    sites.every((s) => Math.hypot(s.x - x, s.z - z) >= spacing(s))
  );
}

export function addJunction(game, mode, point) {
  const number = game.sites.filter(isJunction).length + 1;
  if (number > junctionLimit(game.size)) throw Error("Достигнут предел узлов");
  const site = {
    type: "junction",
    mode,
    name: junctionName(number),
    x: Math.round(point.x * 10) / 10,
    z: Math.round(point.z * 10) / 10,
  };
  if (!validJunction(game.sites, site, number, game.size))
    throw Error("Выберите сушу вдали от границы карты, реки и других объектов");
  if (game.links.some((link) => clearance(site, alignment(game, link)) < 2.2))
    throw Error("Слишком близко к существующему участку");
  if (
    game.links.some(
      (link) =>
        link.double && clearance(site, secondTrackPath(game, link)) < 2.2,
    )
  )
    throw Error("Слишком близко ко второму пути");
  return game.sites.push(site) - 1;
}

export function removeJunction(game, index) {
  if (!isJunction(game.sites[index])) throw Error("Узел не найден");
  if (game.links.some(({ a, b }) => a === index || b === index))
    throw Error("Сначала снесите примыкающие участки");
  const firstJunction = game.sites.findIndex(isJunction);
  const remap = (i) => (i > index ? i - 1 : i);
  game.sites.splice(index, 1);
  // Neighbour ids in per-approach timings follow the shifted sites.
  for (const site of game.sites) {
    if (!site.greens) continue;
    const moved = {};
    for (const [key, ticks] of Object.entries(site.greens)) {
      const id = +key;
      if (id !== index) moved[id > index ? id - 1 : id] = ticks;
    }
    if (Object.keys(moved).length) site.greens = moved;
    else delete site.greens;
  }
  game.sites.slice(index).forEach((site, offset) => {
    site.name = junctionName(index + offset - firstJunction + 1);
  });
  game.links = game.links.map((link) => ({
    ...link,
    a: remap(link.a),
    b: remap(link.b),
  }));
  // Fresh references invalidate the cached paths and keep train and road state.
  game.lines = game.lines.map((line) => ({
    ...line,
    path: line.path.map(remap),
  }));
}

function neighbours(game, index) {
  return game.links
    .filter(({ a, b }) => a === index || b === index)
    .map(({ a, b }) => game.sites[a === index ? b : a]);
}
const near = (site, other) =>
  Math.hypot(site.x - other.x, site.z - other.z) < sidingApproach;

export function validSiding(game, index) {
  const list = neighbours(game, index);
  return (
    list.length <= 2 && !list.some((other) => near(game.sites[index], other))
  );
}

// Why a link between these two points would spoil a siding, if it would.
export function sidingConflict(game, a, b) {
  for (const [index, to] of [
    [a, b],
    [b, a],
  ]) {
    if (!isSiding(game.sites[index])) continue;
    if (neighbours(game, index).length >= 2)
      return "Разъезд стоит на перегоне: третий путь к нему не подвести";
    if (near(game.sites[index], game.sites[to]))
      return "Участок у разъезда слишком короткий";
  }
}

// Why this junction cannot become a siding, or undefined if it can.
export function sidingProblem(game, index) {
  const site = game.sites[index];
  if (!isJunction(site) || site.mode !== "rail")
    return "Разъезд строится только на железнодорожном узле";
  if (site.siding) return "Разъезд уже построен";
  if (neighbours(game, index).length !== 2)
    return "Нужен узел ровно между двумя участками пути";
  if (!validSiding(game, index)) return "Участки у разъезда слишком короткие";
}
