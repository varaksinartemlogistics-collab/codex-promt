import {
  BoxGeometry,
  Group,
  Mesh,
  MeshLambertMaterial,
  MeshBasicMaterial,
} from "three";
import { crossings, closed } from "./crossings.js";

// A half-barrier covers only the entering lane so vehicles can always exit.
export function signals(game) {
  const group = new Group();
  const box = new BoxGeometry();
  const red = new MeshLambertMaterial({ color: 0xc53526 }),
    white = new MeshLambertMaterial({ color: 0xfff6df }),
    dark = new MeshLambertMaterial({ color: 0x26394a });
  function part(parent, material, x, y, z, w, h, d) {
    const mesh = new Mesh(box, material);
    mesh.scale.set(w, h, d);
    mesh.position.set(x, y, z);
    parent.add(mesh);
  }
  const updates = crossings(game).map((hit) => {
    const arms = [];
    const lamp = new MeshBasicMaterial();
    for (const side of [-1, 1]) {
      const root = new Group();
      root.position.set(hit.x, 0, hit.z);
      root.rotation.y = hit.angle + (side < 0 ? Math.PI : 0);
      group.add(root);
      const x = -hit.gate;
      part(root, dark, x, 0.56, 0.99, 0.14, 1.12, 0.14);
      part(root, white, x, 0.31, 0.99, 0.15, 0.34, 0.15);
      part(root, dark, x, 1.15, 0.99, 0.21, 0.36, 0.42);
      part(root, lamp, x, 1.15, 0.99, 0.23, 0.22, 0.24);
      part(root, white, x - 0.18, 0.131, 0.38, 0.1, 0.014, 0.72);
      const arm = new Group();
      arm.position.set(x, 0.62, 0.91);
      root.add(arm);
      for (let i = 0; i < 5; i++)
        part(
          arm,
          i % 2 ? white : red,
          0,
          0,
          -0.09 - 0.18 * i,
          0.09,
          0.11,
          0.18,
        );
      arms.push(arm);
    }
    return () => {
      const stop = closed(game, hit);
      lamp.color.setHex(stop ? 0xff3224 : 0x49ffb6);
      for (const arm of arms) arm.rotation.x = stop ? 0 : 1.43;
    };
  });
  group.userData.update = () => updates.forEach((update) => update());
  group.userData.update();
  return group;
}
