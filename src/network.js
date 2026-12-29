import { alignment } from "./alignment.js";
import * as T from "three";
import { riverWidth, riverX } from "./world.js";
export function network(view, game) {
  const box = new T.BoxGeometry();
  const mat = new T.MeshStandardMaterial();
  let count = 0;
  return () => {
    while (count < game.links.length) {
      const link = game.links[count++],
        mode = link.mode;
      const points = alignment(game, link),
        parts = [];
      let offset = 0;
      for (let idx = 1; idx < points.length; idx++) {
        const p = points[idx - 1],
          q = points[idx];
        const dx = q.x - p.x,
          dz = q.z - p.z,
          len = Math.hypot(dx, dz),
          rail = mode === "rail";
        const frame = new T.Matrix4()
          .makeRotationY(-Math.atan2(dz, dx))
          .setPosition(p.x, 0, p.z);
        function beam(x, y, z, w, h, d, color) {
          parts.push({
            matrix: new T.Matrix4()
              .makeScale(w + (w === len ? 0.12 : 0), h, d)
              .setPosition(x, y, z)
              .premultiply(frame),
            color: new T.Color(color),
          });
        }
        beam(
          len / 2,
          0.045,
          0,
          len,
          0.09,
          rail ? 1.26 : 1.88,
          rail ? 0x767269 : 0xb8b093,
        );
        if (rail) {
          for (
            let x = (0.15 - (offset % 0.43) + 0.43) % 0.43;
            x < len;
            x += 0.43
          )
            beam(x, 0.11, 0, 0.15, 0.06, 1.05, 0x513f36);
          for (const z of [-0.32, 0.32])
            beam(len / 2, 0.16, z, len, 0.065, 0.072, 0xd7d6ce);
        } else {
          beam(len / 2, 0.1, 0, len, 0.04, 1.62, 0x50565d);
          for (
            let x = (0.4 - (offset % 1.24) + 1.24) % 1.24;
            x < len;
            x += 1.24
          )
            beam(x, 0.125, 0, 0.66, 0.01, 0.056, 0xfff6cf);
          for (const z of [-0.74, 0.74])
            beam(len / 2, 0.125, z, len, 0.01, 0.045, 0xe5e4d7);
        }
        for (let x = (0.25 - (offset % 0.5) + 0.5) % 0.5; x < len; x += 0.5) {
          const rx = p.x + (x * dx) / len,
            rz = p.z + (x * dz) / len;
          if (Math.abs(rx - riverX(rz)) > riverWidth / 2 + 1) continue;
          beam(x, -0.11, 0, 0.51, 0.28, 2, 0x86867c);
          for (const sign of [-1, 1]) {
            beam(x, 0.35, sign * 0.96, 0.505, 0.11, 0.08, 0xb83424);
            beam(x, 0.17, sign * 0.96, 0.08, 0.36, 0.08, 0xd6522e);
          }
          if ((x + offset) % 3 < 0.5)
            beam(x, -0.63, 0, 0.53, 0.9, 1.65, 0xa7a392);
        }
        offset += len;
      }
      const mesh = new T.InstancedMesh(box, mat, parts.length);
      parts.forEach(({ matrix, color }, i) => {
        mesh.setMatrixAt(i, matrix);
        mesh.setColorAt(i, color);
      });

      mesh.castShadow = mesh.receiveShadow = true;
      view.scene.add(mesh);
      view.renderer.shadowMap.needsUpdate = true;
    }
  };
}
