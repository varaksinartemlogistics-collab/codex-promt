const capacityByLevel = [120, 200, 280];
const upgradeByLevel = [240_000, 420_000];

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
      (site.warehouseLevel === 1 || site.warehouseLevel === 2))
  );
}
