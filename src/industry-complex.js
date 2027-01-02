import complexes from "../data/buildings/complexes.json" with { type: "json" };
import { recipes } from "./content.js";

const processes = new Set(["blast-furnace", "assembly", "headframe"]);
for (const [type, spec] of Object.entries(complexes)) {
  if (
    !Object.hasOwn(recipes, type) ||
    !processes.has(spec.process) ||
    !Number.isInteger(spec.yards) ||
    spec.yards < 1 ||
    spec.yards > 4 ||
    !Number.isInteger(spec.stackColor) ||
    spec.stackColor < 0 ||
    spec.stackColor > 0xffffff ||
    !Number.isFinite(spec.baseFootprint) ||
    spec.baseFootprint <= 0
  )
    throw Error("Некорректный промышленный комплекс: " + type);
}

export function industryComplex(type) {
  const definition = complexes[type];
  if (!definition) return;
  const { interval, output } = recipes[type];
  const capacity = output / interval;
  return {
    ...definition,
    footprint:
      definition.baseFootprint * Math.min(1.05, Math.sqrt(capacity * 15)),
    bays: Math.min(4, Math.max(1, Math.ceil(capacity * 24))),
  };
}

// Purely transient signal for rendering. Existing saves need no new field.
const running = new WeakMap();
export const noteProduction = (site, tick) => running.set(site, tick);
export const productionActive = (site, tick) =>
  tick - (running.get(site) ?? -Infinity) < 28;
