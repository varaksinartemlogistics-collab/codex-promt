import {
  BoxGeometry,
  Group,
  Mesh,
  MeshLambertMaterial,
  MeshBasicMaterial,
} from "three";
import { roadSignals, greenApproach, stopMargin } from "./road-signals.js";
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
  // Road lamps use the same saved-tick phase as the movement controller.
  for (const signal of roadSignals(game)) {
    for (const approach of signal.approaches) {
      for (const side of [-1, 1]) {
        if (
          (side === 1 && approach.at === 0) ||
          (side === -1 && Math.abs(approach.at - approach.size) < 1e-7)
        )
          continue;
        const root = new Group();
        root.position.set(signal.x, 0, signal.z);
        root.rotation.y =
          -Math.atan2(approach.dz, approach.dx) + (side < 0 ? Math.PI : 0);
        group.add(root);
        const x = -stopMargin;
        part(root, dark, x, 0.75, 0.99, 0.1, 1.5, 0.1);
        part(root, dark, x, 1.46, 0.99, 0.22, 0.6, 0.25);
        const stop = new MeshBasicMaterial(),
          go = new MeshBasicMaterial();
        part(root, stop, x - 0.12, 1.62, 0.99, 0.03, 0.13, 0.15);
        part(root, go, x - 0.12, 1.3, 0.99, 0.03, 0.13, 0.15);
        part(root, white, x + 0.12, 0.131, 0.38, 0.1, 0.014, 0.72);
        updates.push(() => {
          const green = greenApproach(game, signal) === approach;
          stop.color.setHex(green ? 0x4a2727 : 0xff3224);
          go.color.setHex(green ? 0x49ffb6 : 0x1b4034);
        });
      }
    }
  }
  group.userData.update = () => updates.forEach((update) => update());
  group.userData.update();
  return group;
}
