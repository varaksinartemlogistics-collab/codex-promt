import { count, megabytes, ms, rate } from "./perf.js";
import { $, icon } from "./ui.js";

// Whether the monitor is open is a display setting of this browser, not part
// of the game: it lives in localStorage and never enters a save.
export const storageKey = "te-perf-monitor";
// The panel redraws at most four times a second, so it does not slow the game.
export const interval = 250;

const rows = [
  ["fps", "Кадры в секунду"],
  ["low", "1% Low"],
  ["frame", "Время кадра"],
  ["sim", "Симуляция за кадр"],
  ["step", "Один шаг симуляции"],
  ["draw", "Отрисовка (процессор)"],
  ["cpu", "Игра за кадр (процессор)"],
  ["objects", "Объекты сцены"],
  ["calls", "Вызовы отрисовки"],
  ["triangles", "Треугольники"],
  ["memory", "Память JS"],
];

function remembered() {
  try {
    return localStorage.getItem(storageKey) === "1";
  } catch {
    return false;
  }
}
function remember(open) {
  try {
    if (open) localStorage.setItem(storageKey, "1");
    else localStorage.removeItem(storageKey);
  } catch {
    // Storage may be blocked, the setting then lasts until reload.
  }
}

// Collects every frame, draws only while the panel is open.
// Returns { frame(now, sim, draw, cpu, steps), gap() }.
export function perfPanel(v, monitor) {
  const root = $("#perf");
  const button = $("#perf-toggle");
  root.innerHTML = `<div class="perf-head">${icon("Gauge", 18)}<b>Производительность</b><button id="perf-close" title="Закрыть (F3)">${icon("X", 16)}</button></div>
${rows.map(([id, label]) => `<div class="perf-row"><span>${label}</span><b data-perf="${id}">—</b></div>`).join("")}
<div class="perf-note">Последние ${monitor.window.size} кадров. Кадры дольше 1 с (вкладка в фоне) не учитываются. F3 — показать или скрыть.</div>`;
  const cells = Object.fromEntries(
    rows.map(([id]) => [id, root.querySelector(`[data-perf="${id}"]`)]),
  );
  let open = false,
    shown = -Infinity;
  function put(id, text, value) {
    const cell = cells[id];
    if (cell.textContent !== text) cell.textContent = text;
    // Raw number for tests and tooling; absent when there is no data.
    if (value === null || value === undefined) delete cell.dataset.value;
    else cell.dataset.value = String(value);
  }
  function render() {
    const s = monitor.summary();
    const info = v.renderer.info;
    let objects = 0;
    v.scene.traverse(() => objects++);
    const heap = performance.memory?.usedJSHeapSize;
    put("fps", rate(s.fps), s.fps);
    put("low", rate(s.low), s.low);
    put(
      "frame",
      s.frames ? `${ms(s.frameAvg)} · макс ${ms(s.frameMax)}` : "—",
      s.frameAvg,
    );
    put(
      "sim",
      s.frames ? `${ms(s.simAvg)} · макс ${ms(s.simMax)}` : "—",
      s.simAvg,
    );
    put("step", ms(s.stepAvg), s.stepAvg);
    put("draw", ms(s.drawAvg), s.drawAvg);
    put("cpu", ms(s.cpuAvg), s.cpuAvg);
    put("objects", count(objects), objects);
    put("calls", count(info.render.calls), info.render.calls);
    put("triangles", count(info.render.triangles), info.render.triangles);
    put("memory", megabytes(heap), heap ?? null);
  }
  function set(next) {
    open = next;
    root.hidden = !open;
    button.classList.toggle("active", open);
    button.setAttribute("aria-pressed", String(open));
    remember(open);
    if (open) {
      shown = -Infinity;
      render();
    }
  }
  button.onclick = () => set(!open);
  $("#perf-close").onclick = () => set(false);
  addEventListener("keydown", (e) => {
    if (e.code !== "F3") return;
    e.preventDefault();
    if (!e.repeat) set(!open);
  });
  open = remembered();
  root.hidden = !open;
  button.classList.toggle("active", open);
  button.setAttribute("aria-pressed", String(open));
  if (open) render();
  return {
    frame(now, sim, draw, cpu, steps) {
      monitor.frame(now, sim, draw, cpu, steps);
      if (open && now - shown >= interval) {
        shown = now;
        render();
      }
    },
    gap: monitor.gap,
  };
}
