import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import registry from "../data/assets/models.json";

// Vite emits browser URLs. The standalone build embeds those same GLBs.
const urls = import.meta.glob("../assets/models/**/*.glb", {
  eager: true,
  query: "?url&no-inline",
  import: "default",
});
const loader = new GLTFLoader();
const levels = new Map();

export function modelLod(quality, zoom) {
  if (quality === "low") return 2;
  if (quality === "high" && zoom >= 2.4) return 0;
  return zoom >= 1.15 ? 1 : 2;
}

export function availableModel(models, id, year) {
  const definition = registry[id];
  return definition && (definition.fromYear ?? 0) <= year
    ? models.get(id)
    : undefined;
}

async function loadModel(id, definition, lod) {
  const url =
    urls[`../assets/models/${definition.category}/${id}-lod${lod}.glb`];
  if (!url) throw new Error("GLB отсутствует");
  const { scene } = await loader.loadAsync(url);
  const parts = [];
  scene.updateMatrixWorld(true);
  scene.traverse((object) => {
    if (!object.isMesh) return;
    if (object.isSkinnedMesh || Array.isArray(object.material)) {
      throw new Error(
        "Модель должна иметь подготовленные части для инстансинга",
      );
    }
    const geometry = object.geometry;
    geometry.computeBoundingBox();
    parts.push({
      name: object.name,
      geometry,
      material: object.material,
      transform: object.matrixWorld.clone(),
      radius: (geometry.boundingBox.max.y - geometry.boundingBox.min.y) / 2,
    });
  });
  const staticallyPlaced = definition.category !== "vehicles";
  if (!parts.length || (staticallyPlaced && parts.length !== 1)) {
    throw new Error("Неверное количество частей модели");
  }
  return parts;
}

export function assetModels(lod) {
  if (!levels.has(lod)) {
    const models = Promise.all(
      Object.entries(registry).map(async ([id, definition]) => {
        try {
          return [id, await loadModel(id, definition, lod)];
        } catch (error) {
          console.warn(`Модель ${id} LOD${lod}: ${error.message}`);
          return [id, undefined];
        }
      }),
    ).then((entries) => new Map(entries.filter(([, parts]) => parts)));
    levels.set(lod, models);
  }
  return levels.get(lod);
}
