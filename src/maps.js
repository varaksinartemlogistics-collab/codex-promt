import regions from "../data/maps/regions.json" with { type: "json" };

export const mapSizes = {
  classic: { label: "Классическая", scale: 1 },
  regional: { label: "Региональная · 2,25×", scale: 1.5 },
  xl: { label: "Большая · 4×", scale: 2 },
};

export function mapSize(id = "classic") {
  if (!Object.hasOwn(mapSizes, id)) throw Error("Неизвестный размер карты");
  return mapSizes[id];
}

export function regionalSites(id) {
  const { scale } = mapSize(id);
  if (scale === 1) return [];
  return id === "xl" ? [...regions.regional, ...regions.xl] : regions.regional;
}

export const junctionLimit = (id) => Math.round(48 * mapSize(id).scale ** 2);
