import { alignment } from "./alignment.js";
import { clearance } from "./planning.js";
import { onBridge } from "./river.js";

export const maxJunctions = 48;
export const isJunction = (site) => site?.type === "junction";
export const junctionName = (number) => "Узел " + number;
const spacing = (site) => (isJunction(site) ? 6 : 10);

export function validJunction(sites, site, number) {
  const { x, z, mode, name } = site;
  return (
    isJunction(site) &&
    (mode === "road" || mode === "rail") &&
    name === junctionName(number) &&
    Number.isFinite(x) &&
    Number.isFinite(z) &&
    Math.abs(x) <= 61 &&
    Math.abs(z) <= 41 &&
    !onBridge(x, z, 2.2) &&
    sites.every((s) => Math.hypot(s.x - x, s.z - z) >= spacing(s))
  );
}

export function addJunction(game, mode, point) {
  const number = game.sites.filter(isJunction).length + 1;
  if (number > maxJunctions) throw Error("Достигнут предел узлов");
  const site = {
    type: "junction",
    mode,
    name: junctionName(number),
    x: Math.round(point.x * 10) / 10,
    z: Math.round(point.z * 10) / 10,
  };
  if (!validJunction(game.sites, site, number))
    throw Error("Выберите сушу вдали от границы карты, реки и других объектов");
  if (game.links.some((link) => clearance(site, alignment(game, link)) < 2.2))
    throw Error("Слишком близко к существующему участку");
  return game.sites.push(site) - 1;
}

export function removeJunction(game, index) {
  if (!isJunction(game.sites[index])) throw Error("Узел не найден");
  if (game.links.some(({ a, b }) => a === index || b === index))
    throw Error("Сначала снесите примыкающие участки");
  const firstJunction = game.sites.findIndex(isJunction);
  const remap = (i) => (i > index ? i - 1 : i);
  game.sites.splice(index, 1);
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
