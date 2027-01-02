import assetDefinitions from "../data/assets/procedural.json" with { type: "json" };
import buildingDefinitions from "../data/buildings/catalog.json" with { type: "json" };
import cargoDefinitions from "../data/cargo/catalog.json" with { type: "json" };
import cityDefinition from "../data/cities/default.json" with { type: "json" };
import eraDefinitions from "../data/eras/catalog.json" with { type: "json" };
import facilities from "../data/infrastructure/facilities.json" with { type: "json" };
import industryDefinitions from "../data/industries/catalog.json" with { type: "json" };
import mapDefinition from "../data/maps/genesis.json" with { type: "json" };
import industrialDefinition from "../data/maps/industrial.json" with { type: "json" };
import recipeDefinitions from "../data/production-chains/recipes.json" with { type: "json" };
import vehicleDefinitions from "../data/vehicles/catalog.json" with { type: "json" };

const id = (value) =>
  typeof value === "string" && /^[a-z][a-z0-9-]*$/.test(value);
const record = (value) =>
  value && typeof value === "object" && !Array.isArray(value);
const positive = (value) => Number.isFinite(value) && value > 0;
const natural = (value) => Number.isSafeInteger(value) && value >= 0;
const units = (value) => natural(value) && value > 0;
const name = (value) =>
  typeof value === "string" &&
  /^[А-Яа-яЁё0-9-]+(?: [А-Яа-яЁё0-9-]+)*$/u.test(value);
const mode = (value) => value === "road" || value === "rail";
const has = (table, key) =>
  typeof key === "string" && Object.hasOwn(table, key);

function requireContent(ok, field) {
  if (!ok) throw new Error("Некорректный каталог Genesis · " + field);
}

function index(list, field, key = "id") {
  requireContent(Array.isArray(list), field);
  const table = Object.create(null);
  for (const row of list) {
    requireContent(record(row) && id(row[key]) && !has(table, row[key]), field);
    table[row[key]] = row;
  }
  return table;
}

const proceduralRenderers = new Set([
  "town",
  "quarry",
  "factory",
  "farm",
  "mill",
  "forest",
  "sawmill",
  "truck",
  "bus",
  "locomotive",
  "freight-wagon",
  "passenger-wagon",
  "coal-mine",
  "steelworks",
  "machine-works",
  "dump-truck",
  "hopper-wagon",
  "flatbed-truck",
  "flatbed-wagon",
]);

export function validateContent(definitions) {
  const { city, map, infrastructure } = definitions;
  const assets = index(definitions.assets, "assets");
  const buildings = index(definitions.buildings, "buildings");
  const cargo = index(definitions.cargo, "cargo");
  const eras = index(definitions.eras, "eras");
  const industries = index(definitions.industries, "industries");
  const recipes = index(definitions.recipes, "recipes");
  const vehicles = index(definitions.vehicles, "vehicles");
  for (const asset of Object.values(assets))
    requireContent(
      proceduralRenderers.has(asset.renderer),
      "assets/" + asset.id,
    );
  for (const building of Object.values(buildings))
    requireContent(has(assets, building.asset), "buildings/" + building.id);
  for (const type of Object.values(cargo))
    requireContent(
      name(type.name) &&
        positive(type.mass) &&
        positive(type.volume) &&
        name(type.kind) &&
        units(type.factoryRate) &&
        (type.color === undefined ||
          (natural(type.color) && type.color <= 0xffffff)) &&
        (type.vehicleClass === undefined || id(type.vehicleClass)),
      "cargo/" + type.id,
    );
  for (const era of Object.values(eras))
    requireContent(units(era.year), "eras/" + era.id);
  const vehiclesByService = Object.create(null);
  for (const vehicle of Object.values(vehicles)) {
    const key = vehicleClassKey(
      vehicle.mode,
      vehicle.passenger,
      vehicle.cargoClass,
    );
    requireContent(
      mode(vehicle.mode) &&
        typeof vehicle.passenger === "boolean" &&
        name(vehicle.name) &&
        units(vehicle.price) &&
        units(vehicle.load) &&
        positive(vehicle.speed) &&
        positive(vehicle.runningCost) &&
        has(assets, vehicle.asset) &&
        has(eras, vehicle.availableFrom) &&
        (vehicle.mode === "rail"
          ? has(assets, vehicle.wagonAsset)
          : vehicle.wagonAsset === undefined) &&
        (vehicle.cargoClass === undefined ||
          (!vehicle.passenger && id(vehicle.cargoClass))) &&
        !has(vehiclesByService, key),
      "vehicles/" + vehicle.id,
    );
    vehiclesByService[key] = vehicle;
  }
  for (const kind of ["road", "rail"]) {
    for (const passenger of [true, false])
      requireContent(
        has(vehiclesByService, vehicleClassKey(kind, passenger)),
        "vehicles/defaults",
      );
    for (const type of Object.values(cargo))
      if (type.vehicleClass)
        requireContent(
          has(
            vehiclesByService,
            vehicleClassKey(kind, false, type.vehicleClass),
          ),
          "cargo/" + type.id + "/vehicleClass",
        );
  }

  const { warehouse, rail } = infrastructure ?? {};
  requireContent(
    Array.isArray(warehouse?.capacity) &&
      warehouse.capacity.length > 0 &&
      warehouse.capacity.every(
        (value, i, list) => units(value) && (!i || list[i - 1] < value),
      ) &&
      Array.isArray(warehouse.upgradeCosts) &&
      warehouse.upgradeCosts.length === warehouse.capacity.length - 1 &&
      warehouse.upgradeCosts.every(units),
    "infrastructure/warehouse",
  );
  requireContent(
    units(rail?.baseWagons) &&
      units(rail.maxWagons) &&
      rail.baseWagons <= rail.maxWagons &&
      units(rail.wagonCost) &&
      units(rail.extensionCost),
    "infrastructure/rail",
  );
  for (const industry of Object.values(industries))
    requireContent(
      industry.id !== "city" &&
        industry.id !== "junction" &&
        has(cargo, industry.cargo) &&
        has(buildings, industry.building) &&
        natural(industry.initialStock) &&
        industry.initialStock <= warehouse.capacity[0] &&
        has(recipes, industry.id),
      "industries/" + industry.id,
    );
  const outputs = new Set(
    Object.values(industries).map((industry) => industry.cargo),
  );
  for (const recipe of Object.values(recipes))
    requireContent(
      has(industries, recipe.id) &&
        units(recipe.interval) &&
        units(recipe.output) &&
        recipe.output <= warehouse.capacity[0] &&
        record(recipe.inputs) &&
        Object.values(recipe.inputs).reduce(
          (total, amount) => total + amount,
          0,
        ) <= warehouse.capacity[0] &&
        Object.entries(recipe.inputs).every(
          ([key, amount]) =>
            outputs.has(key) &&
            units(amount) &&
            amount <= warehouse.capacity[0],
        ),
      "recipes/" + recipe.id,
    );

  requireContent(
    city?.id === "city" &&
      name(city.name) &&
      has(buildings, city.building) &&
      units(city.initialWaiting) &&
      units(city.waitingLimit) &&
      city.initialWaiting <= city.waitingLimit &&
      units(city.passengerInterval) &&
      units(city.passengerRate) &&
      units(city.marketLimit) &&
      units(city.residentsPerUnit) &&
      natural(city.handlingFee),
    "cities/default",
  );
  const demand = index(city.demand, "cities/demand", "cargo");
  for (const order of Object.values(demand))
    requireContent(
      outputs.has(order.cargo) && units(order.base) && units(order.daily),
      "cities/" + order.cargo,
    );

  validateMap(map, industries);
  const scenarios = index(definitions.scenarios ?? [], "maps/scenarios");
  for (const scenario of Object.values(scenarios)) {
    requireContent(
      scenario.id !== map.id &&
        name(scenario.name) &&
        Array.isArray(scenario.sites) &&
        Array.isArray(scenario.links),
      "maps/" + scenario.id,
    );
    scenarios[scenario.id] = {
      ...map,
      ...scenario,
      sites: [...map.sites, ...scenario.sites],
      links: [...map.links, ...scenario.links],
    };
    validateMap(scenarios[scenario.id], industries);
  }
  return {
    assets,
    buildings,
    cargo,
    city,
    demand,
    eras,
    industries,
    recipes,
    vehicles,
    vehiclesByService,
    map,
    scenarios,
    infrastructure,
  };
}

function vehicleClassKey(mode, passenger, cargoClass = "") {
  return `${mode}/${Boolean(passenger)}/${cargoClass}`;
}

export function validateMap(map, industries) {
  requireContent(id(map?.id) && units(map.capital), "maps/genesis");
  const sites = index(map.sites, "maps/" + map.id + "/sites");
  requireContent(
    Array.isArray(map.links) && map.sites.length > 0,
    "maps/" + map.id,
  );
  for (const site of map.sites)
    requireContent(
      name(site.name) &&
        Number.isFinite(site.x) &&
        Number.isFinite(site.z) &&
        (site.type === "city"
          ? units(site.population)
          : has(industries, site.type) && site.population === 0),
      "maps/" + map.id + "/" + site.id,
    );
  const links = new Set();
  for (const link of map.links) {
    requireContent(
      record(link) &&
        mode(link.mode) &&
        link.a !== link.b &&
        has(sites, link.a) &&
        has(sites, link.b),
      "maps/" + map.id + "/links",
    );
    const key = link.mode + "/" + [link.a, link.b].sort().join("/");
    requireContent(!links.has(key), "maps/" + map.id + "/links/" + key);
    links.add(key);
  }
}

const content = validateContent({
  assets: assetDefinitions,
  buildings: buildingDefinitions,
  cargo: cargoDefinitions,
  city: cityDefinition,
  eras: eraDefinitions,
  industries: industryDefinitions,
  recipes: recipeDefinitions,
  vehicles: vehicleDefinitions,
  map: mapDefinition,
  scenarios: [industrialDefinition],
  infrastructure: facilities,
});

export const { cargo, city, demand, industries, recipes, map, infrastructure } =
  content;
export const scenarios = Object.values(content.scenarios).map(
  ({ id, name }) => ({ id, name }),
);
export const mapFor = (scenario) =>
  scenario === undefined
    ? map
    : typeof scenario === "string"
      ? content.scenarios[scenario]
      : undefined;
export const vehicleFor = (mode, passenger, cargoType) =>
  content.vehiclesByService[
    vehicleClassKey(mode, passenger, cargo[cargoType]?.vehicleClass)
  ];
export const lineVehicle = (line) =>
  content.vehicles[line.vehicle] ?? vehicleFor(line.mode, line.passenger);
export const vehicleRenderer = (line, wagon = false) => {
  const definition = lineVehicle(line);
  return content.assets[wagon ? definition.wagonAsset : definition.asset]
    ?.renderer;
};
export const vehicleAvailable = (vehicle, year) =>
  year >= content.eras[vehicle.availableFrom].year;
export const cargoFor = (type) => industries[type]?.cargo;
export const freightName = (type) =>
  type === "city" ? city.name : cargo[cargoFor(type)]?.name;
export function buildingRenderer(type) {
  const building = type === "city" ? city.building : industries[type]?.building;
  return content.assets[content.buildings[building]?.asset]?.renderer;
}
