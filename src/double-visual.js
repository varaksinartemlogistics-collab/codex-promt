// Drawing of the second track: the link's own track stays where it is, a copy
// runs parallel to it, on the left of the direction from A to B.
import {
  BoxGeometry,
  Color,
  InstancedMesh,
  Matrix4,
  MeshLambertMaterial,
} from "three";
import { alignment } from "./alignment.js";
import { gauge, isDouble } from "./double-track.js";

export function secondTracks(game) {
  const parts = [];
  for (const link of game.links) {
    if (!isDouble(link)) continue;
    const points = alignment(game, link);
    for (let i = 1; i < points.length; i++) {
      const p = points[i - 1],
        q = points[i];
      const size = Math.hypot(q.x - p.x, q.z - p.z);
      if (!size) continue;
      const dx = (q.x - p.x) / size,
        dz = (q.z - p.z) / size;
      const frame = new Matrix4()
        .makeRotationY(-Math.atan2(dz, dx))
        .setPosition(p.x + gauge * dz, 0, p.z - gauge * dx);
      const beam = (x, y, z, w, h, d, color) =>
        parts.push({
          matrix: new Matrix4()
            .makeScale(w, h, d)
            .setPosition(x, y, z)
            .premultiply(frame),
          color,
        });
      beam(size / 2, 0.047, 0, size + 0.08, 0.09, 1.26, 0x767269);
      for (let x = 0.15; x < size; x += 0.43)
        beam(x, 0.113, 0, 0.15, 0.06, 1.05, 0x513f36);
      for (const z of [-0.32, 0.32])
        beam(size / 2, 0.163, z, size + 0.06, 0.065, 0.072, 0xd7d6ce);
    }
  }
  const mesh = new InstancedMesh(
    new BoxGeometry(),
    new MeshLambertMaterial(),
    parts.length,
  );
  const color = new Color();
  parts.forEach((part, i) => {
    mesh.setMatrixAt(i, part.matrix);
    mesh.setColorAt(i, color.setHex(part.color));
  });
  mesh.receiveShadow = true;
  return mesh;
}
