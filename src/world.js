import * as THREE from "three";

import { mapSize } from "./maps.js";
import { riverWidth, riverX } from "./river.js";

function randomSource(seed) {
  let n = 2166136261;
  for (const char of String(seed))
    n = Math.imul(n ^ char.charCodeAt(0), 16777619);
  return () => {
    n = (Math.imul(n, 1664525) + 1013904223) >>> 0;
    return n / 4294967296;
  };
}

// A repeating lattice sampled at several scales keeps forest edges and meadows continuous.
function makeNoise(random) {
  const values = Float32Array.from({ length: 65536 }, random);
  const at = (x, z) => values[(x & 255) + ((z & 255) << 8)];
  return (x, z) => {
    const i = Math.floor(x),
      j = Math.floor(z);
    const u = THREE.MathUtils.smoothstep(x - i, 0, 1);
    const v = THREE.MathUtils.smoothstep(z - j, 0, 1);
    return (
      (at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - v) +
      (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * v
    );
  };
}

function surface() {
  const positions = [],
    colors = [];
  function point([x, y, z, c]) {
    positions.push(x, y, z);
    colors.push(c.r, c.g, c.b);
  }
  return {
    quad(a, b, c, d) {
      point(a);
      point(d);
      point(b);
      point(b);
      point(d);
      point(c);
    },
    finish(scene, casts) {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute(
        "position",
        new THREE.Float32BufferAttribute(positions, 3),
      );
      geometry.setAttribute(
        "color",
        new THREE.Float32BufferAttribute(colors, 3),
      );
      geometry.computeVertexNormals();
      const mesh = new THREE.Mesh(
        geometry,
        new THREE.MeshLambertMaterial({ vertexColors: true }),
      );
      mesh.receiveShadow = true;
      mesh.castShadow = casts;
      scene.add(mesh);
      return mesh;
    },
  };
}

function instances(geometry, partitioned) {
  const tiles = new Map();
  const t = new THREE.Object3D();
  const tileSize = 48;
  return {
    add(x, y, z, w, h, d, yaw, color) {
      t.position.set(x, y, z);
      t.scale.set(w, h, d);
      t.rotation.y = yaw;
      t.updateMatrix();
      const key = partitioned
        ? `${Math.floor(x / tileSize)},${Math.floor(z / tileSize)}`
        : "";
      if (!tiles.has(key)) tiles.set(key, []);
      tiles.get(key).push([t.matrix.clone(), color]);
    },
    finish(scene, trunks, wind) {
      const material = new THREE.MeshLambertMaterial({ flatShading: true });
      if (wind) {
        material.onBeforeCompile = (shader) => {
          shader.uniforms.uForestTime = wind;
          shader.vertexShader =
            "uniform float uForestTime;\n" +
            shader.vertexShader.replace(
              "#include <begin_vertex>",
              `#include <begin_vertex>
              vec2 grove = instanceMatrix[3].xz;
              float sway = sin(dot(grove, vec2(0.17,0.12)) + uForestTime * 2.3);
              transformed.x += uForestTime < 0.0 ? 0.0 : sway * 0.065 * (transformed.y + 0.55);`,
            );
        };
      }
      for (const transforms of tiles.values()) {
        const mesh = new THREE.InstancedMesh(
          geometry,
          material,
          transforms.length,
        );
        transforms.forEach(([m, c], i) => {
          mesh.setMatrixAt(i, m);
          mesh.setColorAt(i, c);
        });
        mesh.userData.clearable = true;
        mesh.userData.trunks = trunks;
        mesh.castShadow = mesh.receiveShadow = true;
        scene.add(mesh);
      }
      if (!tiles.size) {
        geometry.dispose();
        material.dispose();
      }
    },
  };
}

export function createWorld(scene, seed, sites, size) {
  const { scale } = mapSize(size);
  const expanded = scale > 1;
  const random = randomSource(seed),
    noise = makeNoise(random);
  const pick = (arr) => arr[Math.floor(random() * arr.length)];
  const color = (hex, shade = 1) => new THREE.Color(hex).multiplyScalar(shade);
  const ground = surface(),
    detail = surface(),
    reflections = surface();
  const wind = { value: -1 },
    waterTime = { value: -1 };
  const trees = instances(new THREE.ConeGeometry(1, 1, 7), expanded);
  const crowns = instances(new THREE.DodecahedronGeometry(1), expanded);
  const stems = instances(new THREE.CylinderGeometry(0.7, 1, 1, 5), expanded);
  const rocks = instances(new THREE.IcosahedronGeometry(1), expanded);
  const basin = (x, z) => noise(x / 42 + 34, z / 36);
  const canopy = (x, z) =>
    noise(x / 13, z / 11) * 0.57 +
    noise(x / 4, z / 4) * 0.25 +
    basin(x, z) * 0.18;
  // The lakes lie past the buildable floodplain. Give the irregular shoreline
  // a shallow basin before the outer hills rise.
  const lake = (x, z) =>
    expanded &&
    Math.hypot(
      (x - 47 * scale) / (20 * scale),
      (z + 59 * scale) / (11 * scale),
    ) <
      1 + (noise(x / 8, z / 8) - 0.5) * 0.5;
  const height = (x, z) => {
    if (lake(x, z)) return -0.34;
    const edge = Math.max(Math.abs(x) - 64 * scale, Math.abs(z) - 44 * scale);
    const shore = Math.abs(x - riverX(z)) - riverWidth / 2;
    if (shore < 0.05) return -0.42;
    const rise = THREE.MathUtils.smoothstep(edge, 0, 55);
    return (
      rise *
      Math.max(
        0,
        noise(x / 30, z / 30) * 32 +
          noise(x / 13, z / 13) * 12 +
          noise(x / 6, z / 6) * 3 -
          10,
      ) *
      THREE.MathUtils.smoothstep(shore, 0, 22)
    );
  };
  function vertex(x, z) {
    const y = height(x, z);
    const shore = Math.abs(x - riverX(z)) - riverWidth / 2;
    let tint = color(0x78ae61).lerp(color(0xc0cb6e), noise(x / 15, z / 15));
    tint.lerp(
      color(0x468951),
      THREE.MathUtils.smoothstep(canopy(x, z), 0.38, 0.79),
    );
    tint.lerp(
      color(0xb3bc71),
      THREE.MathUtils.smoothstep(basin(x, z), 0.5, 0.85) * 0.48,
    );
    tint.lerp(color(0x878d88), THREE.MathUtils.smoothstep(y, 4, 15));
    tint.lerp(
      color(0xfafaf7),
      THREE.MathUtils.smoothstep(y + random() * 3, 22, 25),
    );
    tint.lerp(
      color(0xe4d096).lerp(color(0x729955), noise(x / 2.6, z / 4.7)),
      1 - THREE.MathUtils.smoothstep(shore, 0.12, 0.45 + noise(x, z) * 1.7),
    );
    if (lake(x, z))
      tint = color(0x267d9d).lerp(color(0x5daab1), noise(x / 9, z / 9));
    return [x, y, z, tint.multiplyScalar(0.92 + random() * 0.16)];
  }

  // Follow the same river centreline on both banks, with more triangles near water.
  const row = (z) => {
    const r = riverX(z);
    const points = [];
    function span(start, end, count) {
      for (let i = 0; i < count; i++)
        points.push(vertex(start + ((end - start) * i) / count, z));
    }
    span(-180 * scale, -65 * scale, 38);
    span(-65 * scale, r - 5, 85);
    span(r - 5, r - 3, 5);
    span(r - 3, r + 3, 1);
    span(r + 3, r + 5, 5);
    span(r + 5, 65 * scale, 35);
    span(65 * scale, 180 * scale, 38);
    points.push(vertex(180 * scale, z));
    return points;
  };
  let previous = row(-180 * scale),
    water;
  for (
    let z = -180 * scale;
    z <= 180 * scale;
    z += z < -60 * scale || z >= 60 * scale ? 3 : 1
  ) {
    const current = row(z);
    const flow = [-3.1, -2.8, -2.25, -1, 1, 2.25, 2.8, 3.1].map((offset) => {
      const depth = THREE.MathUtils.smoothstep(Math.abs(offset), 0.5, 3.1);
      const tint = color(0x198fae)
        .lerp(color(0x65dad0), depth)
        .multiplyScalar(0.93 + random() * 0.14);
      return [riverX(z) + offset, -0.35, z, tint];
    });
    if (water) {
      for (let i = 1; i < flow.length; i++)
        detail.quad(water[i - 1], water[i], flow[i], flow[i - 1]);
      for (let i = 1; i < current.length; i++)
        ground.quad(previous[i - 1], previous[i], current[i], current[i - 1]);
    }
    previous = current;
    water = flow;
  }
  ground.finish(scene, true);

  // Thin highlights run along the flow, avoiding the bridge deck even at shallow crossings.
  for (let i = 0; i < 600 * scale; i++) {
    const z = (random() * 116 - 58) * scale,
      offset = (random() - 0.5) * 5.45;
    const end = z + random() ** 2 * 1.5 + 0.12;
    const point = (z, dx) => [riverX(z) + offset + dx, -0.341, z, glint];
    const glint = color(pick([0x96ebe0, 0x68d5da, 0x55c6cb]));
    reflections.quad(
      point(z, 0),
      point(z, 0.055),
      point(end, 0.025),
      point(end, -0.01),
    );
  }

  const glints = reflections.finish(scene, false);
  glints.name = "river-reflections";
  glints.material.onBeforeCompile = (shader) => {
    shader.uniforms.uFlow = waterTime;
    shader.vertexShader =
      "uniform float uFlow;\n" +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        float phase = position.z * 1.6 + uFlow * 1.9;
        if (uFlow >= 0.0) transformed.z += sin(phase) * 0.24;`,
      );
  };

  // Actual corridors are cleared after generation. Future connections
  // must not cut empty strips through the forest before construction.
  const insideSite = (x, z) =>
    sites.some((s) => (s.x - x) ** 2 + (s.z - z) ** 2 < 7.25 ** 2);
  const fields = [];
  const farms = sites.filter(({ type }) => type === "farm");
  for (let i = 0; i < 210 * scale ** 2; i++) {
    const farm =
      farms.length && i % 4 !== 0 ? farms[i % farms.length] : undefined;
    const x = farm
      ? farm.x + (random() - 0.5) * 57
      : (random() * 112 - 56) * scale;
    const z = farm
      ? farm.z + (random() - 0.5) * 43
      : (random() * 78 - 39) * scale;
    if (
      Math.abs(x - riverX(z)) < 10 ||
      height(x, z) > 0.03 ||
      lake(x, z) ||
      canopy(x, z) > (farm ? 0.65 : 0.44)
    )
      continue;
    const angle = Math.round(noise(x / 26, z / 26) * 4) * 0.23 - 0.45;
    const w = 2.8 + random() * 2.55,
      h = 2.4 + random() * 1.65;
    const radius = Math.hypot(w, h);
    if (
      sites.some((a) => Math.hypot(a.x - x, a.z - z) < radius + 5.5) ||
      fields.some((f) => Math.hypot(f.x - x, f.z - z) < radius + f.radius)
    )
      continue;
    if (
      [-1, 1].some((dx) =>
        [-1, 1].some(
          (dz) =>
            height(x + dx * radius, z + dz * radius) > 0.03 ||
            Math.abs(x + dx * radius - riverX(z + dz * radius)) < 4,
        ),
      )
    )
      continue;
    const c = Math.cos(angle),
      s = Math.sin(angle);
    fields.push({ x, z, radius, c, s, w, h });
    const point = (u, v, tone) => [
      x + u * c - v * s,
      0.009,
      z + v * c + u * s,
      tone,
    ];
    const crop = pick([
      0xe7bc56, 0xd7b56b, 0x98b63d, 0xc0c852, 0xecc976, 0xb99055,
    ]);
    const second = pick([0xe7bc56, 0x98b63d, 0xc0c852, 0xb99055]);
    const count = Math.floor(w * 6);
    const split =
      w > 3.7 ? Math.floor(count * (0.32 + 0.36 * random())) : count;
    for (let n = 0; n < count; n++) {
      const left = w * ((2 * n) / count - 1),
        right = left + (2 * w) / count;
      if (n === split) continue;
      const variety = n < split ? crop : second;
      const light = color(variety, 1.05 + random() * 0.1),
        dark = color(variety, 0.69 + random() * 0.13);
      detail.quad(
        point(left, -h, light),
        point(right, -h, dark),
        point(right, h, dark),
        point(left, h, light),
      );
    }
  }
  detail.finish(scene, false);

  for (let i = 0; i < 17500 * scale ** 2; i++) {
    const x = (random() - 0.5) * (i < 12500 * scale ** 2 ? 140 : 250) * scale;
    const z = (random() - 0.5) * (i < 12500 * scale ** 2 ? 100 : 215) * scale;
    const density = canopy(x, z);
    const shore = Math.abs(x - riverX(z)) - riverWidth / 2;
    const y = height(x, z);
    if (shore < -0.45 || y > 12 || insideSite(x, z) || lake(x, z)) continue;
    if (
      fields.some(
        (f) =>
          Math.abs((x - f.x) * f.c + (z - f.z) * f.s) < f.w + 0.17 &&
          Math.abs((z - f.z) * f.c - (x - f.x) * f.s) < f.h + 0.17,
      )
    )
      continue;
    const angle = random() * 6.28;
    if (shore < 0.75 || random() < 0.019) {
      const r = random() ** 2 * 0.5 + 0.1;
      rocks.add(
        x,
        y - 0.05,
        z,
        r,
        r * 0.81,
        r * 1.1,
        angle,
        color(pick([0x929482, 0xb7b8ab, 0xa7a391])),
      );
      continue;
    }
    if (density < 0.51 + random() * 0.14 && random() > 0.012) continue;
    const size = 0.58 + random() * 0.76;
    const pine = noise(x / 13 + 20, z / 12) + random() * 0.45 > 0.61;
    stems.add(
      x,
      y + 0.24 * size,
      z,
      0.072 * size,
      1.05 * size,
      0.072 * size,
      angle,
      color(0x684d34),
    );
    if (pine) {
      const tint = color(
        pick([0x20684e, 0x2d764b, 0x3d7848, 0x195d4c, 0x387c5b]),
        0.8 + random() * 0.32,
      );
      trees.add(
        x,
        y + 0.85 * size,
        z,
        0.55 * size,
        1.17 * size,
        0.55 * size,
        angle,
        tint,
      );
      trees.add(
        x,
        y + 1.38 * size,
        z,
        0.41 * size,
        1.28 * size,
        0.41 * size,
        angle + 0.3,
        tint.clone().multiplyScalar(1.37),
      );
    } else {
      const tint = color(
        pick([0x619c3d, 0x88af39, 0x4d973e, 0x408940, 0x91b946]),
        0.85 + random() * 0.3,
      );
      crowns.add(
        x,
        y + 1.03 * size,
        z,
        0.63 * size,
        0.74 * size,
        0.63 * size,
        angle,
        tint,
      );
    }
  }
  for (const batch of [trees, crowns, stems, rocks])
    batch.finish(
      scene,
      batch === stems,
      batch === trees || batch === crowns ? wind : undefined,
    );
  return function animate(now, quality, playing) {
    const time = playing ? Math.floor(now / 50) / 20 : -1;
    const flow = quality === "low" ? -1 : time;
    const sway = quality === "high" ? time : -1;
    const redraw = flow !== waterTime.value || sway !== wind.value;
    waterTime.value = flow;
    wind.value = sway;
    return redraw;
  };
}
