import { industries, map, validateMap } from "./content.js";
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

const regionsBySize = {
  classic: { sites: [], links: [] },
  regional: regions.regional,
  xl: {
    sites: [...regions.regional.sites, ...regions.xl.sites],
    links: [...regions.regional.links, ...regions.xl.links],
  },
};

for (const [id, { sites, links }] of Object.entries(regionsBySize)) {
  validateMap(
    {
      id,
      capital: map.capital,
      sites: [...map.sites, ...sites],
      links: [...map.links, ...links],
    },
    industries,
  );
}

export const regionalSites = (id = "classic") => regionsBySize[id].sites;
export const regionalLinks = (id = "classic") => regionsBySize[id].links;

export const junctionLimit = (id) => Math.round(48 * mapSize(id).scale ** 2);
