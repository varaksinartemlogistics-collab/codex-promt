import * as THREE from "three";
import { alignment } from "./alignment.js";
import { buildingRenderer } from "./content.js";
import { industryComplex, productionActive } from "./industry-complex.js";
import { warehouseLimit } from "./warehouses.js";

// Candidate translations in order of increasing displacement, independent of
// the order links were built. No randomness is consumed while fitting a lot.
const offsets = [];
for (let i = -30; i <= 30; i++)
  for (let j = -30; j <= 30; j++)
    offsets.push({ x: i * 0.4, z: j * 0.4, cost: i * i + j * j });
offsets.sort((a, b) => a.cost - b.cost);

function approaches(sites, links, index, size) {
  const segments = [];
  const site = sites[index];
  for (const link of links) {
    if (link.a !== index && link.b !== index) continue;
    const points = alignment({ sites, size }, link);
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1],
        b = points[i];
      const dx = (b.x - a.x) / 2,
        dz = (b.z - a.z) / 2;
      const x = a.x + dx,
        z = a.z + dz;
      const length = Math.hypot(dx, dz);
      if (Math.hypot(x - site.x, z - site.z) > 8 + length) continue;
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
  PROP = 2,
  ROCK = 3;

function pack(site, segments, lots, batches, assetBatches, features) {
  const occupied = [];
  const town = site.type === "city";
  // Landmarks first, then buildings, then incidental props. Keep the quarry
  // rock faces overlapping each other, but carve gaps for every approach.
  lots.sort((a, b) => a.priority - b.priority);
  nextLot: for (const { parts, priority, model, rotation, feature } of lots) {
    const bounds = new THREE.Box3();
    for (const [geometry, matrix] of parts) {
      if (!geometry.boundingBox) geometry.computeBoundingBox();
      bounds.union(geometry.boundingBox.clone().applyMatrix4(matrix));
    }
    const c = bounds.getCenter(new THREE.Vector3());
    const half = bounds.getSize(new THREE.Vector3()).multiplyScalar(0.5);
    const rock = priority === ROCK;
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
        if (!rock && (rx + w) ** 2 + (rz + d) ** 2 > 6.56 ** 2) continue;
        if (town && (rx < w + 0.82 || rz < d + 0.82)) continue;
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
        if (feature) {
          features.push({
            ...feature,
            site,
            x,
            z,
            w,
            d,
            height: bounds.max.y * scale,
          });
          if (feature.kind === "stock") continue nextLot;
        }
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
  size,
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
  const roofSize = roof.boundingBox.getSize(new THREE.Vector3());
  roof.center().scale(1 / roofSize.x, 1 / roofSize.y, 1 / roofSize.z);
  const batches = new Map();
  const assetBatches = new Map();
  const features = [];
  const transform = new THREE.Object3D();
  let origin, lots, current;
  // Collect a complete building, including trim, roof and windows, before
  // choosing a location. Ground pads and local streets stay fixed.
  function lot(priority, draw, model, feature) {
    current = [];
    draw();
    const available = imported.has(model);
    lots.push({
      parts: current,
      priority,
      feature,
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

  function house(w, d, h, wall, top) {
    lot(
      BUILDING,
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
      h >= 2.4 ? "city-apartments" : "city-house",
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

  function town() {
    tube(0xcdc0a3, 0, 0.036, 0, 11.4, 0.07, 11.4);
    for (let i = 0; i < 2; i++)
      local(0, 0, (i * pi) / 2, () => {
        block(0x848582, 0, 0.076, 0, 12, 0.025, 1.52);
        for (let j of [-1, 1]) block(ivory, 0, 0.08, j * 0.77, 12, 0.03, 0.07);
      });
    for (let i = 0; i < 4; i++)
      local(0, 0, (i * pi) / 2, () => {
        local(2, -2.14, 0, () => {
          if (i === 0) lot(LANDMARK, clocktower);
          else
            house(2.06, 1.88, pick([1.8, 2.5, 3.3]), pick(walls), pick(tiles));
        });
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

  function heavyIndustry(definition) {
    const { process, bays, yards, stackColor, footprint } = definition;
    const steelworks = process === "blast-furnace";
    const mine = process === "headframe";
    block(0xa6a193, 0, 0.045, 0, footprint * 0.84, 0.08, footprint * 0.77);
    // Service lane and short loading track on the same station apron.
    block(slate, 0, 0.1, 0.71, footprint * 0.78, 0.018, 0.95);
    block(0xdac27d, 0, 0.114, 0.36, footprint * 0.72, 0.006, 0.036);
    block(0x7d7771, 0, 0.083, -0.8, footprint * 0.75, 0.024, 0.76);
    for (const offset of [-0.22, 0.22])
      block(zinc, 0, 0.118, -0.8 + offset, footprint * 0.75, 0.038, 0.05);
    for (let x = -footprint * 0.34; x <= footprint * 0.34; x += 0.4)
      block(timber, x, 0.1, -0.8, 0.1, 0.026, 0.7);

    for (let bay = 0; bay < bays; bay++)
      lot(BUILDING, () => {
        const x = (bay - (bays - 1) / 2) * 2.45;
        shed(
          x,
          -3.1,
          0,
          2.65,
          2.85,
          steelworks ? 2.5 : 1.65,
          steelworks ? 0x875049 : 0x5d747b,
        );
        block(zinc, x, 0.69, -1.67, 1.15, 1.27, 0.14);
      });

    if (steelworks || mine)
      lot(
        LANDMARK,
        () => {
          if (mine) {
            block(slate, -2.1, 2.55, -2.35, 1.52, 4.85, 1.45);
            block(zinc, -2.1, 4.99, -2.35, 1.82, 0.26, 1.82);
            tube(0xcd993f, -2.1, 4.51, -2.35, 0.67, 1.58, 0.67, pi / 2);
          } else {
            tube(slate, -2.1, 2.75, 2.05, 2.18, 5.2, 2.18);
            tube(zinc, -2.1, 4.25, 2.05, 2.23, 0.29, 2.23);
            part(pyramid, 0x876b56, -2.1, 5.72, 2.05, 2.26, 1, 2.26);
            tube(0xa36751, -2.1, 6.34, 2.05, 0.52, 0.96, 0.52);
            tube(0xb67850, -0.91, 3.48, 2.05, 0.19, 1.65, 0.19, pi / 2);
          }
        },
        undefined,
        steelworks ? { kind: "smoke" } : undefined,
      );
    for (let yard = 0; yard < yards; yard++) {
      lot(BUILDING, () => {
        const x = 1.05 + yard * 1.76;
        tube(0x889c99, x, 0.8, 3.6, 1.14, 1.48, 1.14);
        tube(zinc, x, 1.51, 3.6, 1.2, 0.18, 1.2);
        tube(0xaf7753, x, 0.63, 2.92, 0.13, 0.92, 0.13, 0, 0, pi / 2);
      });
      lot(
        PROP,
        () => {
          block(stackColor, yard * 1.45 + 0.9, 0.52, 2.0, 1.3, 0.84, 1.07);
        },
        undefined,
        { kind: "stock", color: stackColor },
      );
    }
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
    const complex = industryComplex(type);
    if (renderer === "town") town();
    else {
      tube(
        renderer === "quarry" ? 0xd3ba91 : 0xb6ac93,
        0,
        0.035,
        0,
        complex?.footprint ?? 11.43,
        0.07,
        complex?.footprint ?? 11.43,
      );
      if (renderer === "factory") factory();
      if (renderer === "quarry") quarry();
      if (renderer === "farm") farm();
      if (renderer === "mill") mill();
      if (renderer === "forest" || renderer === "sawmill")
        lumber(renderer === "sawmill");
      if (complex) heavyIndustry(complex);
      if (warehouseLevel >= 1) warehouse(1);
      if (warehouseLevel >= 2) warehouse(-1);
    }
    pack(
      sites[index],
      approaches(sites, links, index, size),
      lots,
      batches,
      assetBatches,
      features,
    );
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
  group.userData.updateIndustry = industrialEffects(group, features);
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

function industrialEffects(group, features) {
  const yards = features.filter(({ kind }) => kind === "stock");
  const vents = features.filter(({ kind }) => kind === "smoke");
  if (!features.length) return () => false;

  const bins = new THREE.InstancedMesh(
    new THREE.BoxGeometry(),
    new THREE.MeshLambertMaterial(),
    yards.length,
  );
  bins.name = "industrial-warehouse-stock";
  yards.forEach(({ color }, index) =>
    bins.setColorAt(index, new THREE.Color(color)),
  );
  bins.frustumCulled = false;
  bins.receiveShadow = true;
  group.add(bins);

  const plumes = new THREE.InstancedMesh(
    new THREE.IcosahedronGeometry(1, 0),
    new THREE.MeshBasicMaterial({
      color: 0xc3b7a3,
      transparent: true,
      opacity: 0.23,
      depthWrite: false,
    }),
    vents.length * 5,
  );
  plumes.name = "industrial-smoke";
  plumes.frustumCulled = false;
  plumes.count = 0;
  group.add(plumes);

  const matrix = new THREE.Matrix4();
  const levels = [];
  let previousFrame = -1;
  return (now, tick, quality, playing) => {
    let stockChanged = false;
    for (const [index, { site, x, z, w, d }] of yards.entries()) {
      const level = Math.min(
        5,
        Math.ceil((5 * site.stock) / warehouseLimit(site)),
      );
      if (levels[index] === level) continue;
      levels[index] = level;
      stockChanged = true;
      matrix
        .makeScale(level ? 2 * w : 0, level * 0.17, 2 * d)
        .setPosition(x, 0.1 + level * 0.085, z);
      bins.setMatrixAt(index, matrix);
    }
    if (stockChanged) bins.instanceMatrix.needsUpdate = true;

    const frame = playing && quality !== "low" ? Math.floor(now / 70) : -1;
    if (frame === previousFrame) return stockChanged;
    previousFrame = frame;
    let count = 0;
    for (const { site, x, z, height } of vents) {
      if (frame < 0 || !productionActive(site, tick)) continue;
      const puffs = quality === "high" ? 5 : 3;
      for (let i = 0; i < puffs; i++) {
        const age = (frame * 0.033 + i / puffs) % 1;
        const scale = 0.13 + 0.7 * age;
        matrix
          .makeScale(scale, scale * 0.85, scale)
          .setPosition(
            x + age * 1.65,
            height + 0.2 + age * 4.1,
            z + Math.sin(age * 5) * 0.39,
          );
        plumes.setMatrixAt(count++, matrix);
      }
    }
    const redraw = plumes.count !== count || count > 0;
    plumes.count = count;
    if (redraw) plumes.instanceMatrix.needsUpdate = true;
    return stockChanged || redraw;
  };
}
