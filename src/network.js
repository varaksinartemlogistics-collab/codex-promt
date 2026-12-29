import { alignment, length } from "./alignment.js";
import * as T from "three";
import { onBridge } from "./river.js";
// Remove complete instances including trunk and crown at a shared (x,z).
// Reapplying links on load reconstructs the same cleared corridor.
export function clearCorridor(scene, points) {
  return corridor(scene, points, true);
}
export function affectedTrees(scene, points) {
  return corridor(scene, points, false);
}
function corridor(scene, points, remove) {
  let trees = 0;
  const margin = 2;
  const xs = points.map((p) => p.x),
    zs = points.map((p) => p.z);
  const left = Math.min(...xs) - margin,
    right = Math.max(...xs) + margin;
  const top = Math.min(...zs) - margin,
    bottom = Math.max(...zs) + margin;
  const matrix = new T.Matrix4(),
    color = new T.Color();
  for (const mesh of scene.children) {
    if (!mesh.userData.clearable || (!remove && !mesh.userData.trunks))
      continue;
    const initial = mesh.count;
    for (let i = initial - 1; i >= 0; i--) {
      mesh.getMatrixAt(i, matrix);
      const x = matrix.elements[12],
        z = matrix.elements[14];
      if (x < left || x > right || z < top || z > bottom) continue;
      for (let j = 1; j < points.length; j++) {
        const a = points[j - 1],
          b = points[j],
          dx = b.x - a.x,
          dz = b.z - a.z;
        const t = Math.max(
          0,
          Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz)),
        );
        if ((x - a.x - t * dx) ** 2 + (z - a.z - t * dz) ** 2 >= margin ** 2)
          continue;
        if (mesh.userData.trunks) trees++;
        if (!remove) break;
        mesh.count--;
        if (i !== mesh.count) {
          mesh.getMatrixAt(mesh.count, matrix);
          mesh.setMatrixAt(i, matrix);
          mesh.getColorAt(mesh.count, color);
          mesh.setColorAt(i, color);
        }
        break;
      }
    }
    if (mesh.count !== initial) {
      mesh.instanceMatrix.needsUpdate = mesh.instanceColor.needsUpdate = true;
      mesh.boundingSphere = null;
    }
  }
  return trees;
}
// Clip each stripe against the other link's oriented footprint. Tests on
// just the centreline miss long overlaps at shallow angles and at merges.
function cutStripe(x, z, ux, uz, other, start, end) {
  const dx = x - other.p.x,
    dz = z - other.p.z;
  const radius = other.link.mode === "rail" ? 0.8 : 1.06;
  function slab(origin, rate, lo, hi) {
    if (Math.abs(rate) < 1e-10) return origin >= lo && origin <= hi;
    const a = (lo - origin) / rate,
      b = (hi - origin) / rate;
    start = Math.max(start, Math.min(a, b));
    end = Math.min(end, Math.max(a, b));
    return start < end;
  }
  if (
    slab(
      dx * other.ux + dz * other.uz,
      ux * other.ux + uz * other.uz,
      other.first ? -radius : -0.15,
      other.len + (other.last ? radius : 0.15),
    ) &&
    slab(
      dz * other.ux - dx * other.uz,
      uz * other.ux - ux * other.uz,
      -radius,
      radius,
    )
  )
    return [start, end];
}

// Signed extension at the miter where two offset edge lines meet.
function turn(a, b) {
  return (a.ux * b.uz - a.uz * b.ux) / (1 + a.ux * b.ux + a.uz * b.uz);
}

function markings(segments, sites) {
  const parts = [];
  for (const [i, s] of segments.entries()) {
    if (s.link.mode !== "road") continue;
    const { ux, uz, p, offset, len } = s;
    const startInset = sites[s.link.a].type === "city" ? 6.1 : 1.2;
    const endInset = sites[s.link.b].type === "city" ? 6.1 : 1.2;
    // The local city street grid extends six units from the hub (sites.js).
    for (const lane of [-0.74, 0, 0.74]) {
      let start = Math.max(
        startInset - offset,
        s.first ? 0 : lane * turn(segments[i - 1], s),
      );
      const end = Math.min(
        s.total - endInset - offset,
        s.last ? len : len - lane * turn(s, segments[i + 1]),
      );
      if (start >= end) continue;
      const x = p.x - lane * uz,
        z = p.z + lane * ux;
      const gaps = [];
      for (const other of segments) {
        if (other.link === s.link) continue;
        if (
          other.minX > s.maxX ||
          other.maxX < s.minX ||
          other.minZ > s.maxZ ||
          other.maxZ < s.minZ
        )
          continue;
        const cut = cutStripe(x, z, ux, uz, other, start, end);
        if (cut) gaps.push(cut);
      }
      function stripe(a, b) {
        if (b - a < 0.015) return;
        parts.push({
          matrix: new T.Matrix4()
            .makeScale(b - a, 0.01, lane ? 0.045 : 0.056)
            .setPosition((a + b) / 2, 0.125, lane)
            .premultiply(s.frame),
          color: new T.Color(lane ? 0xe5e4d7 : 0xfff6cf),
        });
      }
      function visible(a, b) {
        if (lane) return stripe(a, b);
        // Keep the dash phase continuous across bends and clipped intervals.
        const first =
          Math.floor((offset + a - 0.07) / 1.24) * 1.24 + 0.07 - offset;
        for (let d = first; d < b; d += 1.24)
          stripe(Math.max(a, d), Math.min(b, d + 0.66));
      }
      gaps.sort((a, b) => a[0] - b[0]);
      for (const [lo, hi] of gaps) {
        if (lo > start) visible(start, lo);
        start = Math.max(start, hi);
      }
      if (start < end) visible(start, end);
    }
  }
  return parts;
}

export function network(view, game) {
  const box = new T.BoxGeometry();
  const mat = new T.MeshStandardMaterial();
  const disc = new T.CylinderGeometry(1, 1, 1, 32);
  const capped = new Set();
  const segments = [];
  let count = 0,
    paint;
  function addMesh(geometry, parts) {
    if (!parts.length) return;
    const mesh = new T.InstancedMesh(geometry, mat, parts.length);
    parts.forEach(({ matrix, color }, i) => {
      mesh.setMatrixAt(i, matrix);
      mesh.setColorAt(i, color);
    });
    mesh.castShadow = mesh.receiveShadow = true;
    view.scene.add(mesh);
    return mesh;
  }
  return () => {
    if (count === game.links.length) return;
    const caps = [];
    while (count < game.links.length) {
      const link = game.links[count++],
        mode = link.mode;
      const points = alignment(game, link),
        total = length(points),
        parts = [];
      clearCorridor(view.scene, points);
      if (mode === "road") {
        for (const id of [link.a, link.b]) {
          if (capped.has(id)) continue;
          capped.add(id);
          const { x, z } = game.sites[id];
          for (const [radius, y, h, color] of [
            [0.94, 0.045, 0.09, 0xb8b093],
            [0.81, 0.1, 0.04, 0x50565d],
          ]) {
            caps.push({
              matrix: new T.Matrix4()
                .makeScale(radius, h, radius)
                .setPosition(x, y, z),
              color: new T.Color(color),
            });
          }
        }
      }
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
        segments.push({
          link,
          total,
          minX: Math.min(p.x, q.x) - 1.5,
          maxX: Math.max(p.x, q.x) + 1.5,
          minZ: Math.min(p.z, q.z) - 1.5,
          maxZ: Math.max(p.z, q.z) + 1.5,
          p,
          len,
          frame,
          offset,
          ux: dx / len,
          uz: dz / len,
          first: idx === 1,
          last: idx === points.length - 1,
        });
        function beam(x, y, z, w, h, d, color) {
          const before = w === len && (rail || idx > 1) ? 0.06 : 0;
          const after =
            w === len && (rail || idx < points.length - 1) ? 0.06 : 0;
          parts.push({
            matrix: new T.Matrix4()
              .makeScale(w + before + after, h, d)
              .setPosition(x + (after - before) / 2, y, z)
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
        }
        for (let x = (0.25 - (offset % 0.5) + 0.5) % 0.5; x < len; x += 0.5) {
          const rx = p.x + (x * dx) / len,
            rz = p.z + (x * dz) / len;
          if (!onBridge(rx, rz)) continue;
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
      addMesh(box, parts);
    }
    addMesh(disc, caps);
    // New links can intersect existing markings. Replace only this shared batch.
    if (paint) {
      paint.removeFromParent();
      paint.dispose();
    }
    paint = addMesh(box, markings(segments, game.sites));
    view.renderer.shadowMap.needsUpdate = true;
  };
}
