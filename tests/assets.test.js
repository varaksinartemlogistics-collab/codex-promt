import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const root = new URL("../", import.meta.url);
const registry = JSON.parse(
  readFileSync(new URL("data/assets/models.json", root)),
);

function inspect(id, asset, lod) {
  const file = new URL(
    `assets/models/${asset.category}/${id}-lod${lod}.glb`,
    root,
  );
  const bytes = readFileSync(file);
  assert.equal(bytes.toString("ascii", 0, 4), "glTF");
  assert.equal(bytes.readUInt32LE(4), 2);
  assert.equal(bytes.readUInt32LE(8), bytes.length);
  const gltf = JSON.parse(
    bytes.toString("utf8", 20, 20 + bytes.readUInt32LE(12)),
  );
  for (const resource of [...gltf.buffers, ...(gltf.images ?? [])]) {
    assert.equal(
      resource.uri,
      undefined,
      "offline GLB has no external references",
    );
  }
  let triangles = 0;
  for (const mesh of gltf.meshes) {
    assert.equal(mesh.primitives.length, 1, "one instance batch per part");
    const [primitive] = mesh.primitives;
    assert.equal(primitive.mode ?? 4, 4);
    triangles +=
      gltf.accessors[primitive.indices ?? primitive.attributes.POSITION].count /
      3;
  }
  const names = gltf.nodes
    .filter((node) => node.mesh != null)
    .map((node) => node.name);
  return { names, triangles };
}

test("registered assets are self-contained, budgeted and preserve LOD rig parts", () => {
  for (const [id, asset] of Object.entries(registry)) {
    assert.ok(asset.author && asset.url && asset.license);
    const levels = [0, 1, 2].map((level) => inspect(id, asset, level));
    const [near, mid, far] = levels;
    assert.ok(near.triangles <= asset.budget, id);
    assert.ok(
      mid.triangles >= near.triangles * 0.4 &&
        mid.triangles <= near.triangles * 0.6,
      id,
    );
    assert.ok(
      far.triangles >= near.triangles * 0.1 &&
        far.triangles <= near.triangles * 0.25,
      id,
    );
    assert.deepEqual(mid.names, near.names, id);
    assert.deepEqual(far.names, near.names, id);
    if (asset.wheels)
      assert.equal(
        near.names.filter((name) => name.startsWith("wheel-")).length,
        4,
      );
    else if (asset.bogies)
      assert.equal(
        near.names.filter((name) => name.startsWith("bogie-")).length,
        2,
      );
    else assert.deepEqual(near.names, ["body"]);
  }
});
