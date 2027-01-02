import * as THREE from "three";
import { settlement } from "./cities.js";
import { riverWidth, riverX } from "./river.js";
import { alignment } from "./alignment.js";
import { buildingRenderer } from "./content.js";

// Candidate translations in order of increasing displacement, independent of
// the order links were built. No randomness is consumed while fitting a lot.
const offsets = [];
for (let i = -30; i <= 30; i++)
  for (let j = -30; j <= 30; j++)
    offsets.push({ x: i * 0.4, z: j * 0.4, cost: i * i + j * j });
offsets.sort((a, b) => a.cost - b.cost);

function approaches(sites, links, index, radius) {
  const segments = [];
  const site = sites[index];
  for (const link of links) {
    if (radius <= 6.56 && link.a !== index && link.b !== index) continue;
    const points = alignment({ sites }, link);
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1],
        b = points[i];
      const dx = (b.x - a.x) / 2,
        dz = (b.z - a.z) / 2;
      const x = a.x + dx,
        z = a.z + dz;
      const length = Math.hypot(dx, dz);
      if (Math.hypot(x - site.x, z - site.z) > radius + 1.5 + length) continue;
      segments.push({
        x,
        z,
        dx,
        dz,
        length,
        margin: link.mode === "road" ? 1.04 : 0.79,
      });
    }
  }
  return segments;
}

// Test the lot against each segment on the two lot axes and the segment
// normal. The margin includes shoulders and a little clearance for turns.
function obstructs(segments, x, z, w, d) {
  for (const s of segments) {
    const rx = x - s.x,
      rz = z - s.z;
    if (
      Math.abs(rx) > w + Math.abs(s.dx) + s.margin ||
      Math.abs(rz) > d + Math.abs(s.dz) + s.margin
    )
      continue;
    if (
      Math.abs(rx * s.dz - rz * s.dx) <=
      w * Math.abs(s.dz) + d * Math.abs(s.dx) + s.margin * s.length
    )
      return true;
  }
  return false;
}

const LANDMARK = 0,
  BUILDING = 1,
  OUTSKIRT = 2,
  DISTRICT = 3,
  PROP = 4,
  ROCK = 5;

function pack(site, segments, lots, batches, assetBatches, radius) {
  const occupied = [];
  const town = site.type === "city";
  // Landmarks first, then buildings, then incidental props. Keep the quarry
  // rock faces overlapping each other, but carve gaps for every approach.
  lots.sort((a, b) => a.priority - b.priority);
  nextLot: for (const { parts, priority, model, rotation } of lots) {
    const bounds = new THREE.Box3();
    for (const [geometry, matrix] of parts) {
      if (!geometry.boundingBox) geometry.computeBoundingBox();
      bounds.union(geometry.boundingBox.clone().applyMatrix4(matrix));
    }
    const c = bounds.getCenter(new THREE.Vector3());
    const half = bounds.getSize(new THREE.Vector3()).multiplyScalar(0.5);
    const rock = priority === ROCK;
    const district = priority === OUTSKIRT || priority === DISTRICT;
    const lotRadius = district ? radius : Math.min(radius, 6.56);
    const scales = rock
      ? [1]
      : priority === LANDMARK
        ? [1, 0.86, 0.7, 0.56, 0.42, 0.3]
        : [1, 0.86, 0.7];
    for (const scale of scales) {
      const w = half.x * scale,
        d = half.z * scale;
      for (const offset of offsets) {
        if (rock && offset.cost > 0) break;
        const x = c.x + offset.x,
          z = c.z + offset.z;
        const rx = Math.abs(x - site.x),
          rz = Math.abs(z - site.z);
        if (!rock && (rx + w) ** 2 + (rz + d) ** 2 > lotRadius ** 2) continue;
        if (town && (rx < w + 0.82 || rz < d + 0.82)) continue;
        if (district && offset.cost > 0) break;
        if (obstructs(segments, x, z, w, d)) continue;
        if (
          occupied.some(
            (o) =>
              Math.abs(x - o.x) < w + o.w + 0.04 &&
              Math.abs(z - o.z) < d + o.d + 0.04,
          )
        )
          continue;
        if (!rock) occupied.push({ x, z, w, d });
        if (model) {
          if (model === "iso-container") rotation.makeRotationY(Math.PI / 2);
          const quarterTurn = Math.abs(rotation.elements[0]) < 0.5;
          const matrix = rotation
            .scale(
              new THREE.Vector3(
                2 * (quarterTurn ? d : w),
                2 * scale * half.y,
                2 * (quarterTurn ? w : d),
              ),
            )
            .setPosition(x, bounds.min.y * scale, z);
          if (!assetBatches.has(model)) assetBatches.set(model, []);
          assetBatches.get(model).push(matrix);
          continue nextLot;
        }
        const placement = new THREE.Matrix4()
          .makeScale(scale, scale, scale)
          .setPosition(x - c.x * scale, 0, z - c.z * scale);
        for (const [geometry, matrix, color] of parts) {
          if (!batches.has(geometry)) batches.set(geometry, []);
          batches.get(geometry).push([matrix.premultiply(placement), color]);
        }
        continue nextLot;
      }
    }
  }
}

// All sites share the same small set of instanced meshes. The local +z face
// of a building is its entrance. Measurements are in world coordinates.
export function createSites(
  scene,
  sites,
  seed,
  links = [],
  imported = new Map(),
) {
  let state = Number(seed) >>> 0;
  function random() {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return state / 4294967296;
  }
  const pick = (a) => a[Math.floor(random() * a.length)];
  const box = new THREE.BoxGeometry();
  const drum = new THREE.CylinderGeometry(0.5, 0.5, 1, 12);
  const pyramid = new THREE.ConeGeometry(0.707, 1, 4).rotateY(Math.PI / 4);
  const stone = new THREE.DodecahedronGeometry(0.5);
  const roof = new THREE.CylinderGeometry(0.5, 0.5, 1, 3)
    .rotateY(Math.PI / 2)
    .rotateZ(Math.PI / 2);
  // Fit a triangular prism to a unit volume with the ridge along x.
  roof.computeBoundingBox();
  const size = roof.boundingBox.getSize(new THREE.Vector3());
  roof.center().scale(1 / size.x, 1 / size.y, 1 / size.z);
  const batches = new Map();
  const assetBatches = new Map();
  const transform = new THREE.Object3D();
  let origin, lots, current;
  // Collect a complete building, including trim, roof and windows, before
  // choosing a location. Ground pads and local streets stay fixed.
  function lot(priority, draw, model) {
    current = [];
    draw();
    const available = imported.has(model);
    lots.push({
      parts: current,
      priority,
      model: available ? model : undefined,
      rotation: available
        ? new THREE.Matrix4().extractRotation(origin)
        : undefined,
    });
    current = null;
  }
  function local(x, z, angle, fn) {
    const saved = origin;
    const location = new THREE.Matrix4().makeRotationY(angle);
    location.setPosition(x, 0, z);
    origin = origin.clone().multiply(location);
    fn();
    origin = saved;
  }
  function part(geometry, color, x, y, z, w, h, d, az = 0, ay = 0, ax = 0) {
    transform.position.set(x, y, z);
    transform.scale.set(w, h, d);
    transform.rotation.set(ax, ay, az);
    transform.updateMatrix();
    if (current) {
      current.push([
        geometry,
        origin.clone().multiply(transform.matrix),
        color,
      ]);
      return;
    }
    if (!batches.has(geometry)) batches.set(geometry, []);
    batches
      .get(geometry)
      .push([origin.clone().multiply(transform.matrix), color]);
  }
  const block = (...args) => part(box, ...args);
  const tube = (...args) => part(drum, ...args);
  const pi = Math.PI;
  const ivory = 0xffefcf,
    slate = 0x3e5363,
    glass = 0x274251,
    red = 0xcb4834;
  const timber = 0x935633,
    zinc = 0xc3cfce,
    saffron = 0xffad21;
  const walls = [0xffedc4, 0xecc097, 0xf5c879, 0xfbf1df, 0xe39c71, 0xfff0cc];
  const tiles = [0xce4928, 0xb43623, 0xe16534, 0x34506b, 0x437480];

  function house(w, d, h, wall, top, priority = BUILDING) {
    lot(
      priority,
      () => {
        block(0x887d70, 0, 0.13, 0, w + 0.21, 0.16, d + 0.21);
        block(wall, 0, 0.12 + h / 2, 0, w, h, d);
        block(ivory, 0, h + 0.12, 0, w + 0.09, 0.12, d + 0.09);
        part(roof, top, 0, h + 0.13 + d * 0.19, 0, w + 0.24, d * 0.38, d + 0.3);
        block(top, 0, h + 0.13 + d * 0.38, 0, w + 0.25, 0.08, 0.08);
        block(0x955445, w * 0.27, h + d * 0.4, -0.17, 0.23, 0.61, 0.23);
        block(0x653a2b, w * 0.27, h + d * 0.4 + 0.31, -0.17, 0.3, 0.1, 0.3);
        const floors = Math.max(1, Math.floor(h / 0.8));
        for (let i = 0; i < floors; i++) {
          const y = 0.2 + ((i + 0.44) * h) / floors;
          for (let col of [-1, 0, 1]) {
            const door = !col && !i;
            block(
              door ? timber : glass,
              col * w * 0.31,
              door ? 0.5 : y,
              d * 0.5,
              door ? 0.37 : 0.27,
              door ? 0.72 : 0.38,
              0.048,
            );
          }
          for (let side of [-1, 1]) {
            block(glass, side * w * 0.5, y, 0, 0.03, 0.35, d * 0.56);
          }
        }
      },
      h >= 2.4
        ? "city-apartments"
        : h >= 1.8
          ? "city-townhouses"
          : "city-house",
    );
  }

  function clocktower() {
    block(ivory, 0, 2.1, 0, 1.56, 4.1, 1.56);
    for (let i = 0; i < 4; i++)
      local(0, 0, (i * pi) / 2, () => {
        block(timber, 0, 0.66, 0.79, 0.51, 1.08, 0.06);
        block(glass, 0, 2.28, 0.79, 0.32, 0.72, 0.05);
        tube(slate, 0, 3.54, 0.8, 0.87, 0.07, 0.87, 0, 0, pi / 2);
        tube(ivory, 0, 3.54, 0.85, 0.66, 0.055, 0.66, 0, 0, pi / 2);
        block(glass, 0.07, 3.61, 0.89, 0.06, 0.36, 0.065, -0.7);
      });
    for (let y of [2.91, 4.14]) block(0xe4b581, 0, y, 0, 1.83, 0.18, 1.83);
    part(pyramid, 0x245764, 0, 5.17, 0, 2.12, 2.03, 2.12);
    tube(saffron, 0, 6.31, 0, 0.07, 0.75, 0.07);
    part(stone, saffron, 0, 6.35, 0, 0.3, 0.3, 0.3);
  }

  function commercial(height, awning, priority = BUILDING) {
    lot(
      priority,
      () => {
        block(0xf0cd9d, 0, height / 2 + 0.04, 0, 1.85, height, 1.72);
        block(0x665b52, 0, 0.16, 0, 1.96, 0.2, 1.8);
        block(0x675b51, 0, height + 0.1, 0, 2.01, 0.18, 1.88);
        block(glass, 0, 0.48, 0.87, 1.55, 0.65, 0.06);
        for (let x of [-0.56, 0, 0.56]) {
          block(awning, x, 0.93, 1.05, 0.52, 0.09, 0.44, 0, 0, 0.17);
          for (let y = 1.47; y < height - 0.18; y += 0.72)
            block(glass, x, y, 0.87, 0.31, 0.36, 0.06);
        }
      },
      height <= 2 ? "city-market" : undefined,
    );
  }

  function street(x, length, width, paved) {
    block(paved ? 0x7d817e : 0xad9b77, x, 0.076, 0, length, 0.025, width);
    if (paved)
      for (let j of [-1, 1])
        block(ivory, x, 0.08, (j * width) / 2, length, 0.03, 0.07);
  }

  function town(site, tier, segments) {
    const village = tier.population === 0;
    const grown = tier.districts > 0;
    const radius = Math.min(tier.radius - 0.5, 6);
    tube(0xcdc0a3, 0, 0.036, 0, radius * 1.9, 0.07, radius * 1.9);
    for (let i = 0; i < 2; i++)
      local(0, 0, (i * pi) / 2, () =>
        street(0, radius * 2, village ? 1.05 : 1.52, !village),
      );
    for (let i = 0; i < 4; i++)
      local(0, 0, (i * pi) / 2, () => {
        local(2, -2.14, 0, () => {
          if (i === 0 && !village) lot(LANDMARK, clocktower, "city-hall");
          else if (i === 1 && !village) commercial(grown ? 3.4 : 1.9, red);
          else
            house(
              2.06,
              1.88,
              village ? 1.2 : pick([1.8, 2.5, 3.3]),
              pick(walls),
              pick(tiles),
            );
        });
        if (village) return;
        local(4.41, -1.96, 0, () =>
          house(2, 1.61, pick([1.62, 2.43]), pick(walls), pick(tiles)),
        );
        local(2.16, -4.41, -pi / 2, () =>
          house(2.12, 1.75, pick([1, 1.66]), pick(walls), pick(tiles)),
        );
        for (let j = 0; j < 3; j++) {
          const x = 4.2 + random(),
            z = -3.48 - random();
          lot(PROP, () => {
            tube(timber, x, 0.54, z, 0.15, 1, 0.15);
            part(
              stone,
              pick([0x4a8736, 0x72a342, 0x90ae36]),
              x,
              1.15,
              z,
              0.82,
              1.24,
              0.82,
            );
          });
        }
      });
    // Extend existing avenues into available dry land. Test the whole
    // prospective district before committing its streets, lots and verge.
    let built = 0;
    for (let i = 0; i < 4 && built < tier.districts; i++) {
      const direction = (i + ((site.x + site.z + 256) % 4)) % 4;
      const dx = [1, 0, -1, 0][direction];
      const dz = [0, -1, 0, 1][direction];
      const reach = tier.radius - 0.45;
      const x = site.x + (dx * (reach + 5.7)) / 2;
      const z = site.z + (dz * (reach + 5.7)) / 2;
      const breadth = tier.districts === 1 ? 2.8 : 3.3;
      const half = (reach - 5.7) / 2;
      const w = Math.abs(dx) * half + Math.abs(dz) * breadth;
      const d = Math.abs(dz) * half + Math.abs(dx) * breadth;
      if (
        [z - d, z, z + d].some(
          (row) => Math.abs(x - riverX(row)) < w + riverWidth / 2 + 1.65,
        ) ||
        obstructs(segments, x, z, w, d) ||
        sites.some(
          (other) =>
            other !== site &&
            other.type !== "junction" &&
            Math.hypot(
              Math.max(0, Math.abs(other.x - x) - w),
              Math.max(0, Math.abs(other.z - z) - d),
            ) <
              (other.type === "city"
                ? Math.min(tier.radius, settlement(other.population).radius)
                : 6.56),
        )
      )
        continue;
      built++;
      local(0, 0, (direction * pi) / 2, () => {
        street((reach + 5.7) / 2, reach - 5.7, 1.1, false);
        local(7.16, -1.65, 0, () =>
          house(1.57, 1.51, 1.05, pick(walls), pick(tiles), OUTSKIRT),
        );
        local(7.35, 1.68, pi, () =>
          commercial(tier.districts < 4 ? 1.8 : 3.8, saffron, DISTRICT),
        );
        if (reach > 10)
          for (let side of [-1, 1])
            local(9.58, side * 1.83, side > 0 ? pi : 0, () =>
              house(1.55, 1.5, 1.7, pick(walls), pick(tiles), OUTSKIRT),
            );
        if (reach > 12)
          for (let side of [-1, 1])
            local(11.9, side * 2.0, side > 0 ? pi : 0, () =>
              house(1.76, 1.55, 1.38, pick(walls), pick(tiles), OUTSKIRT),
            );
      });
    }
  }
  function shed(x, z, angle, w, d, h, color) {
    local(x, z, angle, () => {
      block(color, 0, 0.09 + h / 2, 0, w, h, d);
      part(
        roof,
        slate,
        0,
        h + 0.09 + d * 0.13,
        0,
        w + 0.23,
        d * 0.26,
        d + 0.31,
      );
      block(zinc, 0, h + 0.08, d * 0.5, w + 0.08, 0.14, 0.12);
      for (let i of [-1, 1]) {
        block(
          glass,
          i * w * 0.23,
          h * 0.4 + 0.07,
          d * 0.5,
          w * 0.34,
          h * 0.79,
          0.09,
        );
        block(0x82adb9, i * w * 0.5, h * 0.65, 0, 0.055, 0.39, d * 0.86);
        for (let j of [-1, 0, 1])
          block(zinc, i * w * 0.5, h * 0.5, j * d * 0.25, 0.09, h, 0.08);
      }
      block(0x88afba, 0, h + 0.26 * d + 0.08, 0, w * 0.7, 0.26, 0.45);
      block(zinc, 0, h + 0.26 * d + 0.24, 0, w * 0.74, 0.08, 0.52);
    });
  }

  function warehouse(side) {
    lot(
      BUILDING,
      () => {
        local(side * 1.25, 4.35, 0, () => {
          shed(0, 0, 0, 1.96, 1.42, 1.32, 0x437480);
          // High-visibility canopy and raised loading dock at the two doors.
          block(saffron, 0, 1.21, 0.83, 2.04, 0.11, 0.45);
          block(zinc, 0, 0.13, 0.83, 2.04, 0.14, 0.45);
        });
      },
      "industrial-warehouse",
    );
  }

  function haul(x, z, angle, color) {
    lot(PROP, () => {
      local(x, z, angle, () => {
        block(slate, 0, 0.35, 0, 1.04, 0.24, 2.1);
        block(color, 0, 0.66, 0.77, 1.02, 0.62, 0.71);
        block(glass, 0, 0.89, 0.77, 1.04, 0.34, 0.73);
        block(color, 0, 1.1, 0.77, 1.09, 0.12, 0.76);
        block(color, 0, 0.72, -0.44, 1.2, 0.51, 1.42);
        block(0x76664d, 0, 0.99, -0.44, 1.03, 0.04, 1.28);
        for (let i of [-1, 1])
          for (let j of [-1, 1])
            tube(0x282e31, i * 0.52, 0.32, j * 0.68, 0.52, 0.22, 0.52, pi / 2);
      });
    });
  }

  function factory() {
    lot(LANDMARK, () => {
      shed(-2.2, -2.8, 0, 3.6, 2.65, 2.35, 0xb74a34);

      for (let i of [-1, 1]) {
        const x = -1.99 + i * 0.94;
        for (let j = 0; j < 7; j++) {
          const width = 1 - j * 0.06;
          tube(
            j % 2 ? ivory : red,
            x,
            0.51 + j * 0.86,
            -4.1,
            width,
            0.87,
            width,
          );
        }
        tube(slate, x, 6.17, -4.1, 0.8, 0.18, 0.8);
        for (let j = 0; j < 4; j++)
          part(
            stone,
            0xdedfdc,
            x + j * 0.39,
            6.64 + j * 0.36,
            -4.1,
            0.46 + j * 0.14,
            0.55 + j * 0.12,
            0.56 + j * 0.21,
          );
      }
    });
    lot(
      BUILDING,
      () => shed(2.1, -2.8, 0, 3.7, 2.65, 1.75, 0xcf633b),
      "brickworks",
    );
    for (let i = 0; i < 3; i++)
      for (let j = 0; j < 2; j++) {
        lot(
          PROP,
          () => {
            block(0xae4a22, 1.55 + i, 0.52, 1.81 + j * 1.41, 0.84, 0.83, 1.17);
            block(0xf48b54, 1.55 + i, 0.95, 1.81 + j * 1.41, 0.84, 0.04, 1.17);
          },
          "iso-container",
        );
      }
    haul(-2.88, 2.4, pi * 0.21, saffron);
  }

  function quarry() {
    for (let radius = 5.1; radius > 2.2; radius -= 1.1) {
      for (let i = 0; i < 18; i++) {
        const a = (i / 18) * pi * 2;
        if (Math.sin(a) > 0.28) continue;
        const h = (radius - 1.6) * (0.4 + random() * 0.42);
        lot(ROCK, () => {
          part(
            stone,
            pick([0x89857d, 0xb8afa0, 0xccc6b6, 0x9c988e]),
            Math.cos(a) * radius,
            h * 0.27,
            Math.sin(a) * radius,
            2.45,
            h * 1.42,
            2.42,
            0,
            a,
          );
        });
      }
    }
    haul(2.7, 2.63, -0.43, saffron);
    lot(LANDMARK, () => {
      local(-2.7, 1.83, -0.4, () => {
        block(slate, 0, 0.35, 0, 2, 0.56, 1.58);
        block(saffron, 0, 0.88, 0, 1.6, 0.69, 1.32);
        block(glass, -0.39, 1.49, 0, 0.68, 0.77, 1.17);
        block(saffron, -0.39, 1.9, 0, 0.79, 0.15, 1.26);
        block(saffron, 1.06, 1.91, 0, 0.32, 2.74, 0.44, -0.69);
        block(saffron, 2.42, 1.94, 0, 0.3, 2.56, 0.42, 0.49);
        block(slate, 3, 0.75, 0, 0.81, 0.65, 1.04, 0.21);
      });
    });
  }

  function heavyIndustry(renderer) {
    if (renderer === "coal-mine") {
      lot(LANDMARK, () => {
        shed(-2.2, -2.35, 0, 3.45, 2.6, 1.65, 0x646a67);
        block(slate, -2.3, 2.55, -2.35, 1.52, 4.85, 1.45);
        block(zinc, -2.3, 4.99, -2.35, 1.82, 0.26, 1.82);
        tube(0xcd993f, -2.3, 4.51, -2.35, 0.67, 1.58, 0.67, pi / 2);
      });
      for (let i = 0; i < 3; i++)
        lot(PROP, () =>
          part(stone, 0x383c46, 1.8 + i, 0.45, 1.7, 1.6, 1.13 + i * 0.14, 1.7),
        );
      return;
    }
    const steelworks = renderer === "steelworks";
    lot(LANDMARK, () =>
      shed(-2.1, -2.27, 0, 4.24, 3.05, 2.46, steelworks ? 0x875049 : 0x4a6970),
    );
    if (steelworks)
      lot(LANDMARK, () => {
        tube(slate, 2.2, 2.52, -2.44, 2.12, 4.86, 2.12);
        tube(zinc, 2.2, 4.35, -2.44, 2.23, 0.24, 2.23);
        part(pyramid, 0x876b56, 2.2, 5.38, -2.44, 2.26, 0.94, 2.26);
        tube(0xa36751, 2.2, 5.88, -2.44, 0.69, 0.94, 0.69);
      });
    for (let i = 0; i < 3; i++)
      lot(PROP, () => {
        const x = 1.15 + i * 1.1;
        if (steelworks)
          for (let j = 0; j < 3; j++)
            block(
              j % 2 ? zinc : slate,
              x,
              0.13 + j * 0.16,
              2.54,
              0.9,
              0.16,
              1.37,
            );
        else {
          block(0x9f742f, x, 0.54, 2.54, 0.89, 0.96, 1.14);
          block(slate, x, 0.14, 2.54, 0.98, 0.14, 1.26);
          block(saffron, x, 1.01, 2.54, 0.88, 0.08, 1.12);
        }
      });
  }

  function farm() {
    lot(BUILDING, () => {
      shed(-2.3, -2.61, 0, 3.21, 2.92, 1.96, red);
    });

    lot(LANDMARK, () => {
      local(2.86, -2.4, 0, () => {
        tube(ivory, 0, 1.83, 0, 1.86, 3.6, 1.86);
        part(pyramid, red, 0, 4.19, 0, 2.42, 1.21, 2.42);
        for (let i = 0; i < 4; i++) {
          const a = (i * pi) / 2 + 0.63;
          block(
            timber,
            Math.sin(a) * 1.25,
            3 + Math.cos(a) * 1.25,
            1.37,
            0.11,
            2.5,
            0.15,
            -a,
          );
          block(
            ivory,
            Math.sin(a) * 1.59,
            3 + Math.cos(a) * 1.59,
            1.45,
            0.42,
            1.83,
            0.09,
            -a,
          );
        }
        tube(timber, 0, 3, 1.54, 0.52, 0.34, 0.52, 0, 0, pi / 2);
      });
    });

    for (let j = 0; j < 2; j++)
      for (let i = 0; i < 3; i++)
        lot(PROP, () => {
          tube(
            0xf1ba4a,
            1.43 + i * 1.07,
            0.57,
            1.65 + j * 1.34,
            0.99,
            1.21,
            0.99,
            0,
            0,
            pi / 2,
          );
        });

    haul(-2.58, 2.65, 0.21, 0x4e9741);
  }

  function mill() {
    lot(BUILDING, () => {
      shed(-2.66, -2.68, 0, 3.07, 2.65, 3.61, 0xeab577);
    });

    for (let i = 0; i < 2; i++)
      for (let j = 0; j < 2; j++) {
        lot(LANDMARK, () => {
          const x = 1.64 + i * 1.87,
            z = -1.93 - j * 1.88;
          tube(zinc, x, 1.96, z, 1.71, 3.8, 1.71);
          for (let y of [1.12, 2.82, 3.72])
            tube(slate, x, y, z, 1.75, 0.09, 1.75);
          part(pyramid, slate, x, 4.09, z, 1.66, 0.57, 1.66);
        });
      }

    haul(-2.46, 2.44, -0.16, red);
    haul(1.71, 2.55, 0.09, ivory);
  }

  function logs(x, z) {
    lot(BUILDING, () => {
      for (let j = 0; j < 3; j++)
        for (let i = 0; i < 4 - j; i++) {
          const y = 0.32 + 0.38 * j,
            offset = z + 0.46 * (i + j * 0.5);
          tube(timber, x, y, offset, 0.46, 3.6, 0.46, pi / 2);
          tube(0xffcf83, x, y, offset, 0.33, 3.62, 0.33, pi / 2);
        }
    });
  }

  function lumber(saw) {
    if (saw)
      lot(LANDMARK, () => {
        shed(-2.6, -2.66, 0, 3.66, 2.86, 2.32, timber);
      });
    else
      for (let j = 0; j < 3; j++)
        for (let i = 0; i < 3; i++) {
          lot(BUILDING, () => {
            const x = -1.44 - i * 1.28,
              z = -1.51 - j * 1.19;
            tube(timber, x, 0.76, z, 0.27, 1.5, 0.27);
            for (let k = 0; k < 3; k++)
              part(
                pyramid,
                k % 2 ? 0x296041 : 0x367953,
                x,
                1.43 + k * 0.78,
                z,
                1.73 - 0.32 * k,
                2.3,
                1.73 - 0.32 * k,
              );
          });
        }
    logs(2.31, -3.18);
    logs(-2.43, 1.98);
    haul(2.41, 2.81, 0.32, saw ? saffron : red);
  }

  for (const [index, { x, z, type, warehouseLevel = 0 }] of sites.entries()) {
    if (type === "junction") continue;
    lots = [];
    origin = new THREE.Matrix4().makeTranslation(x, 0, z);
    const renderer = buildingRenderer(type);
    const tier =
      renderer === "town" ? settlement(sites[index].population) : undefined;
    const radius = tier?.radius ?? 6.56;
    const segments = approaches(sites, links, index, radius);
    if (tier) {
      // A growing town must leave neighbouring buildings' random layouts intact.
      const saved = state;
      state = (state ^ Math.imul(index + 1, 0x9e3779b1)) >>> 0;
      town(sites[index], tier, segments);
      state = saved;
    } else {
      tube(
        renderer === "quarry" ? 0xd3ba91 : 0xb6ac93,
        0,
        0.035,
        0,
        11.43,
        0.07,
        11.43,
      );
      if (renderer === "factory") factory();
      if (renderer === "quarry") quarry();
      if (renderer === "farm") farm();
      if (renderer === "mill") mill();
      if (renderer === "forest" || renderer === "sawmill")
        lumber(renderer === "sawmill");
      if (["coal-mine", "steelworks", "machine-works"].includes(renderer))
        heavyIndustry(renderer);
      if (warehouseLevel >= 1) warehouse(1);
      if (warehouseLevel >= 2) warehouse(-1);
    }
    pack(sites[index], segments, lots, batches, assetBatches, radius);
  }

  const group = new THREE.Group();
  const material = new THREE.MeshLambertMaterial();
  for (const [geometry, instances] of batches) {
    const mesh = new THREE.InstancedMesh(geometry, material, instances.length);
    instances.forEach(([matrix, color], index) => {
      mesh.setMatrixAt(index, matrix);
      mesh.setColorAt(index, new THREE.Color(color));
    });
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
  }
  const importedMeshes = new Map();
  for (const [id, instances] of assetBatches) {
    const [part] = imported.get(id);
    const mesh = new THREE.InstancedMesh(
      part.geometry,
      part.material,
      instances.length,
    );
    mesh.name = id;
    mesh.userData.sharedAsset = true;
    mesh.castShadow = mesh.receiveShadow = true;
    instances.forEach((matrix, index) => mesh.setMatrixAt(index, matrix));
    importedMeshes.set(id, mesh);
    group.add(mesh);
  }
  group.userData.setAssetLod = (next) => {
    for (const [id, mesh] of importedMeshes) {
      const [part] = next.get(id);
      mesh.geometry = part.geometry;
      mesh.material = part.material;
      mesh.boundingBox = mesh.boundingSphere = null;
    }
  };
  scene.add(group);
  return group;
}
