import { mapSize } from "./maps.js";
import { inDepot } from "./terminals.js";
import { crossings, closed } from "./crossings.js";
import { alignment } from "./alignment.js";
import { Vector3 } from "three";
import { riverX, riverWidth } from "./river.js";
import { position } from "./traffic";
import { $ } from "./ui";
export function navigation(g, v, business) {
  const mini = document.createElement("canvas");
  mini.width = 440;
  mini.height = 276;
  mini.id = "mini";
  mini.title = "Карта сети · нажмите для перемещения";
  const preview = document.createElement("canvas");
  preview.id = "preview";
  $("#ui").append(mini, preview);
  const ctx = mini.getContext("2d");
  const overlay = preview.getContext("2d");
  const point = new Vector3();
  mini.onclick = (e) => {
    business.stop();
    const r = mini.getBoundingClientRect();
    const { scale } = mapSize(g.size);
    v.center.set(
      ((e.clientX - r.left) / r.width - 0.5) * 140 * scale,
      0,
      ((e.clientY - r.top) / r.height - 0.5) * 88 * scale,
    );
    v.camera.zoom = Math.max(v.camera.zoom, 1.65);
  };
  function plan(path, mark) {
    if (!path) {
      preview.hidden = true;
      return;
    }
    preview.hidden = false;
    if (preview.width !== innerWidth || preview.height !== innerHeight) {
      preview.width = innerWidth;
      preview.height = innerHeight;
    }
    overlay.clearRect(0, 0, innerWidth, innerHeight);
    overlay.beginPath();
    for (const s of path) {
      point.set(s.x, 0.32, s.z).project(v.camera);
      overlay.lineTo(
        ((point.x + 1) * innerWidth) / 2,
        ((1 - point.y) * innerHeight) / 2,
      );
    }
    overlay.setLineDash([]);
    overlay.lineWidth = 9;
    overlay.strokeStyle = "#003d42aa";
    overlay.stroke();
    overlay.setLineDash([14, 7]);
    overlay.strokeStyle = business.conflict ? "#ff6559" : "#49ffe3";
    overlay.lineWidth = 5;
    overlay.stroke();
    if (!mark) return;
    point.set(mark.x, 0.32, mark.z).project(v.camera);
    overlay.setLineDash([]);
    overlay.beginPath();
    overlay.arc(
      ((point.x + 1) * innerWidth) / 2,
      ((1 - point.y) * innerHeight) / 2,
      10,
      0,
      Math.PI * 2,
    );
    overlay.fillStyle = mark.ok ? "#49ffe3" : "#ff6559";
    overlay.fill();
    overlay.lineWidth = 3;
    overlay.strokeStyle = "#003d42";
    overlay.stroke();
  }
  return () => {
    plan(business.path(), business.mark);
    if (innerWidth < 1060) return;
    const { scale } = mapSize(g.size);
    ctx.setTransform(440 / (140 * scale), 0, 0, 276 / (88 * scale), 220, 138);
    ctx.fillStyle = "#153338";
    ctx.fillRect(-70 * scale, -44 * scale, 140 * scale, 88 * scale);
    ctx.beginPath();
    for (let z = -44 * scale; z <= 44 * scale; z++) ctx.lineTo(riverX(z), z);
    ctx.strokeStyle = "#326d85";
    ctx.lineWidth = riverWidth;
    ctx.stroke();
    for (const l of g.links) {
      ctx.beginPath();
      for (const p of alignment(g, l)) ctx.lineTo(p.x, p.z);
      ctx.lineWidth = 1.05;
      ctx.strokeStyle = l.mode === "road" ? "#9ebbad" : "#efa874";
      ctx.stroke();
    }
    function dot(p, r, color) {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(p.x, p.z, r * Math.sqrt(scale), 0, Math.PI * 2);
      ctx.fill();
    }
    for (const s of g.sites)
      dot(s, s.population ? 2.45 : 1.75, s.population ? "#41eed4" : "#f6c769");
    for (const l of g.lines)
      if (!inDepot(l)) dot(position(g, l), 1.25, "white");
    for (const crossing of crossings(g))
      if (closed(g, crossing)) dot(crossing, 1.8, "#ff6559");
    ctx.save();
    ctx.translate(v.center.x, v.center.z);
    ctx.rotate(-v.yaw);
    const w = (2 * v.camera.right) / v.camera.zoom,
      h = (2 * v.camera.top) / v.camera.zoom / (v.camera.position.y / 145);
    ctx.lineWidth = 0.85;
    ctx.strokeStyle = "#ffffffbb";
    ctx.strokeRect(-w / 2, -h / 2, w, h);
    ctx.restore();
  };
}
