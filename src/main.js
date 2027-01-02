import { freightName } from "./content.js";
import { marketPanel } from "./market-panel.js";
import { yardPanel } from "./cargo-panel.js";
import { warehousePanel } from "./warehouse-panel";
import { terminalPanel } from "./terminal-panel";
import "./style.css";
import { navigation } from "./navigation";
import { report } from "./finance";
import { statement } from "./statement";
import { loanPanel } from "./loan-panel.js";
import { company } from "./company";
import { library } from "./files";
import { save, load } from "./storage";
import { createTraffic } from "./traffic";
import { assetModels, availableModel, modelLod } from "./asset-models.js";
import {
  qualities,
  qualityNames,
  qualityNotes,
  saveQuality,
} from "./graphics.js";
import { view } from "./view";
import { calendarYear, clock, date } from "./clock";
import { createMonitor } from "./perf.js";
import { perfPanel } from "./perf-panel.js";
import { Vector3 } from "three";
import {
  removeJunction,
  sidingCost,
  sidingProblem,
  signalGreens,
} from "./junctions.js";
import {
  roadSignals,
  signalGreen,
  clearanceTicks,
  cycleTicks,
} from "./road-signals.js";
import { sidingTracks } from "./sidings.js";
import { secondTracks } from "./double-visual.js";
import { platformModels } from "./platforms.js";
import { newGame, setSignalGreen, step, upgradeSiding } from "./sim";
import { createWorld } from "./world";
import { settlement } from "./cities";
import { createSites } from "./sites";
import { signals } from "./signals";
import { network } from "./network";
import { layout, siteLabels, icon, $, money } from "./ui";
const v = view($("#map"));
const restored = await load("auto").catch(() =>
  load("auto.bak").catch(() => null),
);
const g = restored || newGame(1950);
const useImportedModels = !new URLSearchParams(location.search).has(
  "procedural",
);
const gameYear = () => calendarYear(g.tick);
let importedModels = new Map();
let modelYear;
let requestedLod;
let towns, refreshSites, cityTiers;
const cityLayout = () =>
  g.sites
    .filter((s) => s.type === "city")
    .map((s) => settlement(s.population).population)
    .join(",");
let traffic,
  updateSignals,
  tracks,
  dirty = true;
function removeModel(group) {
  const resources = new Set();
  group.traverse((obj) => {
    if (obj.isInstancedMesh) obj.dispose();
    if (obj.userData.sharedAsset) return;
    if (obj.geometry) resources.add(obj.geometry);
    if (obj.material)
      for (const material of [obj.material].flat()) resources.add(material);
  });
  group.removeFromParent();
  resources.forEach((r) => r.dispose());
}
function init() {
  v.setMapSize(g.size);
  cityTiers = cityLayout();
  createWorld(
    v.scene,
    g.seed,
    g.sites.filter((s) => s.type !== "junction"),
    g.size,
  );
  let gates, loops, stops, seconds;
  towns = undefined;
  const extend = network(v, g);
  refreshSites = () => {
    if (towns) removeModel(towns);
    modelYear = gameYear();
    const available = new Map(
      [...importedModels].filter(([id]) =>
        availableModel(importedModels, id, modelYear),
      ),
    );
    towns = createSites(v.scene, g.sites, g.seed, g.links, available);
    v.renderer.shadowMap.needsUpdate = true;
    dirty = true;
  };
  tracks = () => {
    refreshSites();
    extend();
    if (gates) removeModel(gates);
    gates = signals(g);
    v.scene.add(gates);
    updateSignals = gates.userData.update;
    if (loops) removeModel(loops);
    loops = sidingTracks(g);
    v.scene.add(loops);
    if (seconds) removeModel(seconds);
    seconds = secondTracks(g);
    v.scene.add(seconds);
    if (stops) removeModel(stops);
    stops = platformModels(g);
    v.scene.add(stops);
    dirty = true;
  };
  tracks();
  traffic = createTraffic(v.scene, g);
  dirty = true;
  v.renderer.shadowMap.needsUpdate = true;
}
init();
function refreshAssetLod() {
  if (!useImportedModels) return;
  const lod = modelLod(v.quality, v.camera.zoom);
  if (requestedLod === lod) return;
  requestedLod = lod;
  assetModels(lod).then((models) => {
    if (requestedLod !== lod) return;
    const newModels = [...models.keys()].some((id) => !importedModels.has(id));
    // If just one LOD fails, keep the already rendered model as its fallback.
    importedModels = new Map([...importedModels, ...models]);
    if (newModels) refreshSites();
    else towns.userData.setAssetLod(importedModels);
    v.renderer.shadowMap.needsUpdate = true;
    dirty = true;
  });
}
function clearScene() {
  for (const child of [...v.scene.children])
    if (!child.isLight) removeModel(child);
}
function replace(next) {
  close();
  time(0);
  v.reset();
  clearScene();
  Object.keys(g).forEach((k) => delete g[k]);
  Object.assign(g, next);
  init();
  refreshPins();
  advance = clock(tick, 4);
  last = performance.now();
  perf.gap();
}
layout(g.sites);
const perf = perfPanel(v, createMonitor());
let pins = [];
let speed = 1,
  previous = 1,
  last = performance.now(),
  refresh = () => {};
let steps = 0;
const tick = () => {
  steps++;
  step(g);
};
let advance = clock(tick, 4);
const panel = $("#panel");
function close() {
  business.reset();
  panel.hidden = true;
  refresh = () => {};
}
function openPanel(title, html) {
  close();
  panel.innerHTML = `<h2>${title}<button id="close">${icon("X")}</button></h2>${html}`;
  panel.hidden = false;
  $("#close").onclick = close;
}
function time(n) {
  speed = n;
  if (n) previous = n;
  document
    .querySelectorAll("[data-speed]")
    .forEach((el) =>
      el.classList.toggle("active", +el.dataset.speed === speed),
    );
  $("#pause").classList.toggle("active", !n);
  $("#pause").innerHTML = icon(n ? "Pause" : "Play", 17);
}
$("#pause").onclick = () => time(speed ? 0 : previous);
document
  .querySelectorAll("[data-speed]")
  .forEach((el) => (el.onclick = () => time(+el.dataset.speed)));
time(restored ? 0 : 1);
$("#plus").onclick = () => v.zoom(1.3);
$("#minus").onclick = () => v.zoom(1 / 1.3);
$("#home").onclick = v.reset;
$("#layers").onclick = () => ($("#labels").hidden = !$("#labels").hidden);
$("#menu").onclick = () => {
  openPanel(
    "Управление",
    `<p>Перетаскивайте карту мышью или используйте WASD. Колесо меняет масштаб, правая кнопка мыши поворачивает камеру.</p><p>Пробел — пауза. Esc — закрыть окно.</p>
    <label>Качество графики <select id="graphics">${qualities
      .map(
        (q) =>
          `<option value="${q}"${q === v.quality ? " selected" : ""}>${qualityNames[q]}</option>`,
      )
      .join("")}</select></label>
    <p id="graphics-note">${qualityNotes[v.quality]}</p>
    <small>TRANSPORT EMPIRE · 0.4.0-alpha.1</small>`,
  );
  $("#graphics").onchange = (event) => {
    const quality = event.target.value;
    v.setQuality(quality);
    saveQuality(quality);
    $("#graphics-note").textContent = qualityNotes[quality];
    business.toast("Качество графики: " + qualityNames[quality]);
  };
};
$("#funds").onclick = () => {
  openPanel(
    "Финансы",
    '<div id="statement"></div><section id="loan"></section>',
  );
  const updateStatement = statement($("#statement"), g);
  const updateLoan = loanPanel($("#loan"), g, (m) => business.toast(m));
  live(() => {
    updateStatement();
    updateLoan();
  });
};
addEventListener("keydown", (e) => {
  if (e.target.matches("input, select, textarea")) return;
  if (e.code === "Escape") close();
  if (e.code === "Space") {
    e.preventDefault();
    if (!e.repeat) $("#pause").click();
  }
});
function inspectJunction(i) {
  const s = g.sites[i];
  const links = g.links.filter(({ a, b }) => a === i || b === i).length;
  const rail = s.mode === "rail";
  const light = rail ? undefined : roadSignals(g).find((x) => x.site === i);
  const cycle = () =>
    `Подходов: ${light.approaches.length}, полный цикл ${cycleTicks(g, light)} шагов. Между фазами все стоят ${clearanceTicks} шагов.`;
  const choices = (selected) =>
    signalGreens
      .map(
        (t) =>
          `<option value="${t}"${t === selected ? " selected" : ""}>${t} шагов</option>`,
      )
      .join("");
  // One road link per approach: the neighbour at its other end names it.
  const approachRows = light
    ? light.approaches
        .map((approach) => {
          const other =
            approach.link.a === i ? approach.link.b : approach.link.a;
          return `<label>${g.sites[other]?.name ?? "Подход"} <select id="signal-green-${other}" data-approach="${other}">${choices(signalGreen(g, light, approach))}</select></label>`;
        })
        .join("")
    : "";
  const approachBox = light
    ? `<label>Зелёный на каждый подход <select id="signal-green">${choices(signalGreen(g, light))}</select></label>
       <div class="signal-approaches"><small>СВОИ ДЛИТЕЛЬНОСТИ ПО ПОДХОДАМ</small>${approachRows}</div>
       <p id="signal-note">${cycle()}</p>`
    : "";
  openPanel(
    s.siding ? "Разъезд · " + s.name : s.name,
    `<p>${s.siding ? "Два пути, по одному поезду в каждую сторону. Участки до него и после занимаются по отдельности." : rail ? "Железнодорожный узел" : "Дорожный узел"}</p>
    ${approachBox}
    ${rail && !s.siding ? `<button id="siding">Построить разъезд · ${money(sidingCost)}</button><p id="siding-note"></p>` : ""}
    ${s.siding && links >= 2 ? "" : '<button id="extend-node" class="primary">Проложить участок</button>'}
    ${links ? "" : '<button id="remove-node">Убрать узел</button>'}`,
  );
  if (light) {
    const retune = (act) => {
      try {
        act();
        $("#signal-note").textContent = cycle();
        for (const approach of light.approaches) {
          const neighbour =
            approach.link.a === i ? approach.link.b : approach.link.a;
          $("#signal-green-" + neighbour).value = String(
            signalGreen(g, light, approach),
          );
        }
        business.toast("Светофор перенастроен");
      } catch (error) {
        business.toast(error.message);
      }
    };
    $("#signal-green").onchange = (event) =>
      retune(() => setSignalGreen(g, i, +event.target.value));
    for (const select of document.querySelectorAll("[data-approach]"))
      select.onchange = (event) =>
        retune(() =>
          setSignalGreen(
            g,
            i,
            +event.target.value,
            +event.target.dataset.approach,
          ),
        );
  }
  if ($("#extend-node"))
    $("#extend-node").onclick = () => business.planning(s.mode, i);
  if ($("#remove-node"))
    $("#remove-node").onclick = () => {
      removeJunction(g, i);
      refreshPins();
      redrawNetwork();
      close();
    };
  const upgrade = $("#siding");
  if (!upgrade) return;
  upgrade.onclick = () => {
    try {
      upgradeSiding(g, i);
      tracks();
      refreshPins();
      inspect(i);
      business.toast("Разъезд построен");
    } catch (error) {
      business.toast(error.message);
    }
  };
  live(() => {
    const problem = sidingProblem(g, i);
    const short = g.balance < sidingCost;
    upgrade.disabled = !!problem || short;
    const note =
      problem ??
      (short
        ? "Недостаточно средств"
        : "На разъезде встречные поезда расходятся, а попутные идут друг за другом.");
    if ($("#siding-note").textContent !== note)
      $("#siding-note").textContent = note;
  });
}
function inspect(i) {
  const s = g.sites[i];
  if (s.type === "junction") return inspectJunction(i);
  openPanel(
    s.name,
    `<div id="info"></div>${s.type === "city" ? '<section id="market"></section>' : ""}<section id="terminal"></section><section id="yard" hidden></section>${s.type === "city" ? "" : '<section id="warehouse"></section>'}<button id="focus" class="primary">Показать крупнее</button>`,
  );
  const updateTerminal = terminalPanel(
    g,
    i,
    () => inspect(i),
    (m) => business.toast(m),
    () => tracks(),
  );
  const updateWarehouse = warehousePanel(
    g,
    i,
    () => {
      tracks();
      inspect(i);
    },
    (m) => business.toast(m),
  );
  const updateMarket = marketPanel(g, i, business.planning);
  const updateYard = yardPanel(
    g,
    i,
    (from, to, via) => business.onward(from, to, via),
    (m) => business.toast(m),
  );
  let lastInfo;
  refresh = () => {
    updateMarket();
    const info = `<p>${s.type === "city" ? settlement(s.population).name + " · жителей " + s.population.toLocaleString("ru-RU") : "Принято сырья · " + s.delivered}</p><p>${freightName(s.type)} · ${s.stock}</p>`;
    if (lastInfo !== info) $("#info").innerHTML = lastInfo = info;
    updateTerminal();
    updateWarehouse();
    updateYard();
  };
  refresh();
  $("#focus").onclick = () => {
    business.stop();
    v.center.set(s.x, 0, s.z);
    v.camera.zoom = 2.6;
  };
}
function live(fn) {
  refresh = fn;
  fn();
}
const files = library({
  g,
  openPanel,
  replace,
  toast: (m) => business.toast(m),
});
function redrawNetwork() {
  clearScene();
  init();
}
const business = company({
  g,
  v,
  openPanel,
  close,
  live,
  tracks: () => tracks(),
  redrawNetwork,
  refreshPins,
  files,
  inspect,
});
if (restored) business.toast("Продолжение игры · нажмите ▶ для запуска");
const drawNav = navigation(g, v, business);
function refreshPins() {
  siteLabels(g.sites);
  pins = [...document.querySelectorAll(".pin")];
  pins.forEach((pin, i) => (pin.onclick = () => business.select(i)));
}
refreshPins();
setInterval(() => {
  if (speed && !document.hidden)
    save("auto", g).catch((e) => business.toast(e.message));
}, 60000);
let cachedLength,
  priorTick = -1,
  priorLines = -1;
last = performance.now();
const point = new Vector3();
function frame(now) {
  const dt = Math.max(0, now - last) / 1000;
  last = now;
  steps = 0;
  const frameStart = performance.now();
  advance(dt, speed);
  const simTime = performance.now() - frameStart;
  $("#date").textContent = date(g.tick);
  $("#balance").textContent = money(g.balance);
  if (cachedLength !== g.ledger.length || dirty) {
    cachedLength = g.ledger.length;
    const profit = report(g).reduce((a, r) => a + r.income - r.expenses, 0);
    $("#profit").textContent = money(profit);
    $("#profit").classList.toggle("loss", profit < 0);
    $("#profit").title = "Прибыль от перевозок за всё время";
  }
  refresh();
  business.update();
  refreshAssetLod();
  const year = gameYear();
  if (g.tick !== priorTick && cityLayout() !== cityTiers) redrawNetwork();
  if (year !== modelYear) {
    const unlocked = [...importedModels.keys()].some(
      (id) =>
        availableModel(importedModels, id, year) !==
        availableModel(importedModels, id, modelYear),
    );
    if (unlocked) refreshSites();
    else modelYear = year;
  }
  const changed =
    priorLines !== g.lines.length || (g.lines.length && g.tick !== priorTick);
  if (changed || dirty) {
    traffic(importedModels);
    updateSignals();
  }
  const drawStart = performance.now();
  v.draw(dt, changed || dirty);
  const drawTime = performance.now() - drawStart;
  drawNav();
  priorTick = g.tick;
  priorLines = g.lines.length;
  dirty = false;
  pins.forEach((pin, i) => {
    const s = g.sites[i];
    point
      .set(
        s.x,
        s.type === "junction" ? 0.3 : 3.8,
        s.z - (s.type === "junction" ? 0 : 2.8),
      )
      .project(v.camera);
    pin.style.transform = `translate(${((point.x + 1) * innerWidth) / 2}px,${((1 - point.y) * innerHeight) / 2}px) translate(-50%,-100%)`;
  });
  perf.frame(now, simTime, drawTime, performance.now() - frameStart, steps);
  requestAnimationFrame(frame);
}
document.addEventListener("visibilitychange", () => {
  last = performance.now();
  perf.gap();
});
requestAnimationFrame(frame);
