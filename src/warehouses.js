import { infrastructure } from "./content.js";

const { capacity: capacityByLevel, upgradeCosts: upgradeByLevel } =
  infrastructure.warehouse;

export function warehouseLimit(site) {
  return capacityByLevel[site.warehouseLevel ?? 0];
}

export function warehouseUpgradeCost(site) {
  return upgradeByLevel[site.warehouseLevel ?? 0] ?? null;
}

export function validWarehouseLevel(site) {
  return (
    site.warehouseLevel === undefined ||
    (site.type !== "city" &&
      Number.isInteger(site.warehouseLevel) &&
      site.warehouseLevel > 0 &&
      site.warehouseLevel < capacityByLevel.length)
  );
}
