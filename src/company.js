import { cargoFor, freightName, lineVehicle, vehicleFor } from "./content.js";
import { awaitsPlatform, busyAssignment, platformStatus } from "./platforms";
import { depotEnds, recall, release } from "./depots";
import { originIndex } from "./terminals";
import { offer } from "./market-panel.js";
import {
  batchOnLine,
  isFeeder,
  isOnward,
  readyUnits,
  yardBatches,
  yardCapacity,
  yardUsed,
} from "./cargo.js";
import { journal } from "./cargo-panel.js";
import { blockWait, sidingWait } from "./blocks.js";
import { held } from "./schedule.js";
import { normalPriority, priorityLabels } from "./priority.js";
import { schedulePanel } from "./schedule-panel.js";
import { Plane, Raycaster, Vector2, Vector3 } from "three";
import { addJunction, isJunction } from "./junctions.js";
import { affectedTrees } from "./network.js";
import { alignment, itinerary } from "./alignment.js";
import {
  build,
  buy,
  addVehicle,
  loadingLimits,
  setLoadingLimit,
  setPriority,
  price,
  plan,
  sell,
  route,
  roadDelay,
  accepts,
  previewService,
  tripRevenue,
  orderWagons,
  resale,
} from "./sim";
import {
  baseWagons,
  fitsLong,
  maxWagons,
  orderedWagons,
  wagonCost,
  wagonLoad,
  wagons,
} from "./consist";
import { icon, money, $ } from "./ui";
import { infrastructure } from "./infrastructure";
import { position } from "./traffic";
const tools = [
  ["road", "Milestone", "Дороги"],
  ["rail", "TrainFront", "Железная дорога"],
  ["infra", "Settings2", "Участки"],
  ["new", "Route", "Маршруты"],
  ["fleet", "Truck", "Транспорт"],
  ["stats", "ChartPie", "Финансы"],
  ["files", "Save", "Сохранения"],
];
export function company({
  g,
  v,
  openPanel,
  close,
  live,
  tracks,
  redrawNetwork,
  refreshPins,
  files,
  inspect,
}) {
  let conflict = false,
    bend = 0,
    mode = "road",
    active = "",
    start,
    end,
    following,
    timer,
    placing = false;
  const name = (i) => g.sites[i]?.name;
  const nav = $("nav");
  nav.innerHTML = tools
    .map(
      ([key, pic, text]) =>
        `<button id="${key}">${icon(pic, 23)}${text}</button>`,
    )
    .join("");
  const hint = document.createElement("div");
  hint.id = "hint";
  hint.className = "glass";
  hint.hidden = true;
  const goal = document.createElement("button");
  goal.id = "goal";
  goal.className = "glass";
  $("#ui").append(hint, goal);
  function toast(message) {
    clearTimeout(timer);
    $("#toast").textContent = message;
    $("#toast").hidden = false;
    timer = setTimeout(() => ($("#toast").hidden = true), 3200);
  }
  function reset() {
    editing.reset();
    placing = false;
    conflict = false;
    active = "";
    start = end = undefined;
    hint.hidden = true;
    hint.classList.remove("conflict");
    document
      .querySelectorAll("nav button,.pin")
      .forEach((el) => el.classList.remove("active", "selected"));
  }
  // Choices besides a direct service: hand cargo over at b, or take it on from a.
  function transfers(a, b) {
    const from = g.sites[a],
      to = g.sites[b];
    const list = [];
    if (isJunction(from) || isJunction(to)) return list;
    const onward = new Set(
      [
        ...yardBatches(g, a)
          .filter((batch) => batch.dest === b)
          .map((batch) => batch.origin),
        ...g.lines
          .filter((l) => isFeeder(l) && l.b === a && l.via.dest === b)
          .map((l) => l.via.origin),
      ].filter((origin) => origin !== a),
    );
    for (const origin of onward)
      list.push({
        via: { origin, dest: b },
        label: `Вывезти: ${freightName(g.sites[origin].type)} (${name(origin)})`,
      });
    if (cargoFor(from.type))
      g.sites.forEach((site, dest) => {
        if (dest !== a && dest !== b && accepts(from.type, site.type))
          list.push({
            via: { origin: a, dest },
            label: "Перегрузка → " + site.name,
          });
      });
    return list;
  }
  function planning(key, a, b, kind = mode, via) {
    close();
    active = key;
    bend = 0;
    start = a;
    end = b;
    mode = key === "new" ? kind : key;
    $("#" + key).classList.add("active");
    $("#labels").hidden = false;
    for (const n of [a, b])
      if (n != null) $('[data-site="' + n + '"]').classList.add("selected");
    hint.hidden = false;
    const purchasing = key === "new";
    const choices = purchasing && b != null ? transfers(a, b) : [];
    const direct = b != null && accepts(g.sites[a].type, g.sites[b].type);
    // Waiting cargo is the reason to open a pair that has no direct service.
    if (!via && !direct && choices[0]?.via.origin !== a) via = choices[0]?.via;
    const passenger =
      !via && g.sites[a]?.type === "city" && g.sites[b]?.type === "city";
    const vehicle = vehicleFor(mode, passenger).name;
    const selectors = purchasing
      ? `<button id="byRoad" class="${mode === "road" ? "active" : ""}">Авто</button><button id="byRail" class="${mode === "rail" ? "active" : ""}">Поезд</button>`
      : "";
    let action = "";
    if (b != null) {
      const cost = purchasing ? price(mode, passenger) : 0;
      action =
        (purchasing
          ? '<button id="swap" title="Поменять станции местами" aria-label="Поменять станции местами">⇄</button>' +
            (choices.length
              ? '<select id="via" aria-label="Получатель груза"></select>'
              : "") +
            '<span id="cargo"></span>'
          : '<label>Изгиб <input id="bend" type="range" min="-32" max="32" step="1" value="0"></label><button id="autoBend" title="Подобрать свободный изгиб">Автоподбор</button><span id="distance"></span>') +
        `<button id="confirm" class="primary">${purchasing ? vehicle : "Построить"} · ${money(cost)}</button>`;
    }
    hint.innerHTML =
      selectors +
      `<span>${a == null ? "Выберите точку отправления" : name(a) + " → " + (name(b) || "выберите назначение")}</span>` +
      action +
      (!purchasing && b == null
        ? '<button id="place-node">Добавить узел</button>'
        : "") +
      `<button id="cancel">${icon("X", 17)}</button>`;
    $("#cancel").onclick = close;
    if ($("#place-node")) {
      $("#place-node").onclick = () => {
        placing = !placing;
        $("#place-node").classList.toggle("active", placing);
        $("#place-node").textContent = placing
          ? "Нажмите на карту"
          : "Добавить узел";
      };
    }
    if ($("#bend")) {
      let cost, detail, lastBalance;
      function updateFunds() {
        lastBalance = g.balance;
        const short = g.balance < cost;
        $("#confirm").disabled = conflict || short;
        $("#distance").textContent = conflict
          ? detail
          : short
            ? "Недостаточно средств"
            : detail;
      }
      const refreshCost = (auto = false) => {
        const slider = $("#bend"),
          confirm = $("#confirm");
        bend = auto ? 0 : +slider.value / 100;
        try {
          const proposal = plan(g, a, b, mode, auto ? undefined : bend);
          bend = proposal.link.bend;
          conflict = false;
          const trees = affectedTrees(v.scene, alignment(g, proposal.link));
          detail =
            proposal.distance.toFixed(1) +
            " ед." +
            (trees ? " · Под вырубку — " + trees : " · Без вырубки");
          cost = proposal.cost;
          confirm.textContent = "Построить · " + money(proposal.cost);
        } catch (error) {
          conflict = true;
          detail = error.message;
          confirm.textContent = "Построить";
        }
        updateFunds();
        slider.value = Math.round(bend * 100);
        hint.classList.toggle("conflict", conflict);
        $("#autoBend").classList.toggle("active", auto && !conflict);
      };
      $("#bend").oninput = () => refreshCost();
      $("#autoBend").onclick = () => refreshCost(true);
      refreshCost(true);
      live(() => {
        if (lastBalance !== g.balance) updateFunds();
      });
    }
    if (purchasing) {
      $("#byRoad").onclick = () => planning(key, a, b, "road", via);
      $("#byRail").onclick = () => planning(key, a, b, "rail", via);
      const select = $("#via");
      if (select) {
        const same = (x) =>
          via && x.via.origin === via.origin && x.via.dest === via.dest;
        // With cargo waiting and no direct service there is nothing else to pick.
        if (direct || choices[0].via.origin === a)
          select.add(
            new Option(direct ? "Прямая доставка" : "Без перегрузки", "-1"),
          );
        choices.forEach((x, i) =>
          select.add(new Option(x.label, i, false, same(x))),
        );
        select.onchange = () =>
          planning(key, a, b, mode, choices[+select.value]?.via);
      }
      if (b != null) {
        const from = g.sites[a].type,
          to = g.sites[b].type;
        $("#swap").onclick = () => planning(key, b, a, mode);
        try {
          if (!via && !accepts(from, to))
            throw Error(
              accepts(to, from)
                ? "Поменяйте станции местами"
                : "Нет подходящего груза",
            );
          const line = previewService(g, a, b, mode, via);
          const cargo = $("#cargo");
          cargo.textContent =
            line.cargo +
            " · " +
            line.capacity +
            (isFeeder(line) ? " · оплата после вывоза" : "");
          if (isFeeder(line))
            cargo.title =
              "Первое плечо: груз ляжет на склад перегрузки. Выручка придёт, когда вторая линия довезёт его получателю.";
          const cityDelivery = !via && !passenger && to === "city";
          const cost = price(mode, passenger, line.vehicle);
          $("#confirm").textContent =
            lineVehicle(line).name + " · " + money(cost);
          let lastBalance, lastOffer;
          live(() => {
            if (cityDelivery) {
              const quote = offer(g, line);
              if (lastOffer !== quote) {
                lastOffer = quote;
                cargo.innerHTML = `${line.cargo} · ${line.capacity}<br><small>Прогноз: ${quote}</small>`;
                cargo.title =
                  "Прогноз выручки при наличии товара. Ставка фиксируется при отправлении, оплата — при доставке.";
              }
            }
            if (lastBalance === g.balance) return;
            lastBalance = g.balance;
            $("#confirm").disabled = cost > g.balance;
            $("#confirm").title =
              cost > g.balance ? "Недостаточно средств" : "";
          });
        } catch (error) {
          conflict = true;
          hint.classList.add("conflict");
          $("#confirm").disabled = true;
          $("#cargo").textContent = error.message;
        }
      }
    }
    if (b != null)
      $("#confirm").onclick = () => {
        try {
          if (purchasing) {
            const line = buy(g, a, b, mode, via);
            close();
            update();
            if (isFeeder(line)) {
              onward(line.b, line.via.dest, line.via);
              return toast("Подвоз открыт. Теперь нужен вывоз с перегрузки");
            }
            toast("Линия №" + line.id + " открыта · " + line.cargo);
          } else {
            build(g, a, b, mode, bend);
            tracks();
            if (isJunction(g.sites[b])) planning(mode, b);
            else if (isJunction(g.sites[a])) close();
            else planning("new", a, b, mode);
          }
        } catch (err) {
          toast(err.message);
        }
      };
  }
  // Offer the second leg by whichever mode already connects the two points.
  function onward(a, b, via) {
    for (const kind of ["road", "rail"]) {
      try {
        route(g, a, b, kind);
      } catch {
        continue;
      }
      return planning("new", a, b, kind, via);
    }
    planning("road", a, b);
  }
  function select(i) {
    if (!active) return inspect(i);
    const site = g.sites[i];
    if (isJunction(site) && (active === "new" || site.mode !== mode))
      return toast("Выберите подходящую станцию или узел");
    if (start == null || end != null || i === start) planning(active, i);
    else planning(active, start, i);
  }
  const map = $("#map");
  const ray = new Raycaster();
  const floor = new Plane(new Vector3(0, 1, 0), 0);
  let press;
  map.addEventListener("pointerdown", (event) => {
    press = event.button === 0 ? event : undefined;
  });
  map.addEventListener("pointerup", (event) => {
    if (
      !press ||
      !placing ||
      event.button !== 0 ||
      event.pointerId !== press.pointerId ||
      Math.hypot(event.clientX - press.clientX, event.clientY - press.clientY) >
        5
    )
      return;
    const rect = map.getBoundingClientRect();
    ray.setFromCamera(
      new Vector2(
        (2 * (event.clientX - rect.left)) / rect.width - 1,
        1 - (2 * (event.clientY - rect.top)) / rect.height,
      ),
      v.camera,
    );
    const point = ray.ray.intersectPlane(floor, new Vector3());
    if (!point) return;
    try {
      const index = addJunction(g, mode, point);
      refreshPins();
      if (start == null) planning(mode, index);
      else planning(mode, start, index);
    } catch (error) {
      toast(error.message);
    }
  });
  function lineActions(line) {
    const labels = ["По готовности", "До 6 ч", "До 12 ч", "До 24 ч"];
    const options = loadingLimits
      .map(
        (ticks, index) =>
          `<option value="${ticks}" ${ticks === (line.loadingLimit ?? 0) ? "selected" : ""}>${labels[index]}</option>`,
      )
      .join("");
    return `<label class="loading-rule">До полной загрузки
      <select aria-label="Ожидание загрузки линии №${line.id}" data-loading="${line.id}" ${line.selling ? "disabled" : ""}>${options}</select>
    </label>${line.mode === "rail" ? priorityChoice(line) : ""}${line.mode === "rail" ? consistChoice(line) : ""}<button data-duplicate="${line.id}">Добавить транспорт · ${money(price(line.mode, line.passenger, line.vehicle))}</button>${depotEnds(g, line).length ? `<button data-depot="${line.id}"></button>` : ""}`;
  }
  function priorityChoice(line) {
    const current = line.priority ?? normalPriority;
    const options = [1, 2, 3]
      .map(
        (value) =>
          `<option value="${value}" ${value === current ? "selected" : ""}>${priorityLabels[value]}</option>`,
      )
      .join("");
    return `<label class="loading-rule">Приоритет поездов
      <select aria-label="Приоритет линии №${line.id}" data-priority="${line.id}" ${line.selling ? "disabled" : ""}>${options}</select>
    </label>`;
  }
  function consistChoice(line) {
    let options = "";
    for (let count = baseWagons; count <= maxWagons; count++)
      options += `<option value="${count}">${count} вагон${count < 5 ? "а" : "ов"} · ${count * wagonLoad(line)} ед.</option>`;
    return `<label class="loading-rule">Состав
      <select aria-label="Состав линии №${line.id}" data-wagons="${line.id}">${options}</select><small></small>
    </label>`;
  }
  // Which compositions can be ordered now, and what stands in the way.
  function showConsist(l) {
    const select = $(`[data-wagons="${l.id}"]`);
    const current = orderedWagons(l);
    const long = fitsLong(g, l);
    for (const option of select.options) {
      const added = Number(option.value) - current;
      option.disabled = added > 0 && (!long || g.balance < added * wagonCost);
    }
    if (select.value !== String(current) && document.activeElement !== select)
      select.value = current;
    select.disabled = l.selling;
    const note =
      l.wagonsNext !== undefined
        ? `Сейчас ${wagons(l)}, сменят на конечной`
        : long
          ? `Вагон ${money(wagonCost)}, рейс дороже на 20% за каждый лишний`
          : "Для 4 и 5 вагонов удлините платформы на обеих конечных";
    const hint = select.nextElementSibling;
    if (hint.textContent !== note) hint.textContent = note;
  }
  function depotNote(l) {
    if (l.depot === "parked") return "В депо · " + name(originIndex(l));
    if (l.depot === "stabled")
      return "Ждёт по расписанию в депо · " + name(originIndex(l));
    return "";
  }
  // Where a queued train stands: at its terminal or out at a passing siding.
  function waiting(game, l) {
    if (awaitsPlatform(l)) {
      const at = originIndex(l);
      const own = busyAssignment(game, l);
      if (own) return `Ждёт платформу ${own} · ${name(at)}`;
      const { busy, total } = platformStatus(game, at);
      if (busy >= total) return "Ждёт платформу · " + name(at);
    }
    if (blockWait(game, l)) return "Ждёт блок-участок";
    if (l.queuedAt == null) return "";
    const siding = sidingWait(game, l);
    return siding === undefined
      ? "Путь занят"
      : "Ждёт на разъезде · " + name(siding);
  }
  function legNote(l) {
    if (!l.via) return "";
    return isFeeder(l)
      ? `<br>Подвоз на перегрузку · получатель ${name(l.via.dest)}`
      : `<br>Вывоз с перегрузки · отправитель ${name(l.via.origin)}`;
  }
  // Why a transhipment vehicle stands empty at its loading point.
  function transferStatus(l) {
    if (!l.via || !l.wait || l.returning) return "";
    if (isFeeder(l))
      return yardUsed(g, l.b) >= yardCapacity(g.sites[l.b])
        ? "Склад перегрузки полон"
        : "";
    return readyUnits(g, l.a, l.via.origin, l.via.dest) ? "" : "Ждёт партию";
  }
  function batches() {
    openPanel("Партии грузов", '<div id="journal"></div>');
    let last;
    live(() => {
      const html = journal(g);
      if (html !== last) $("#journal").innerHTML = last = html;
    });
  }
  function schedules() {
    openPanel("Расписания линий", '<div id="timetable"></div>');
    live(schedulePanel($("#timetable"), g, toast));
  }
  function fleet() {
    openPanel(
      "Транспорт",
      '<button id="batches">Партии грузов</button><button id="schedules">Расписания</button>' +
        (g.lines
          .map(
            (l) =>
              `<section><b>№${l.id} · ${l.cargo} · ${l.vehicle ? lineVehicle(l).name : l.mode === "road" ? "Авто" : "Поезд"}</b><p>${l.path.map(name).join(" → ")}${legNote(l)}</p><p id="line${l.id}"></p><button data-watch="${l.id}">${icon("Eye", 16)}Следить</button><button data-sell="${l.id}">${l.selling ? "После рейса" : "Продать"}</button>${lineActions(l)}</section>`,
          )
          .join("") ||
          "<p>Парк пуст. Выберите «Маршруты», вид транспорта и две связанные станции.</p>"),
    );
    $("#batches").onclick = batches;
    $("#schedules").onclick = schedules;
    live(() => {
      if ($("#panel").querySelectorAll("section").length !== g.lines.length)
        return fleet();
      const markets = new Map();
      for (const l of g.lines) {
        if (l.mode === "rail") showConsist(l);
        const add = $(`[data-duplicate="${l.id}"]`);
        add.disabled =
          l.selling || g.balance < price(l.mode, l.passenger, l.vehicle);
        const depot = $(`[data-depot="${l.id}"]`);
        if (depot) {
          const label =
            l.depot === "parked"
              ? "Вывести из депо"
              : l.depot === "recall"
                ? "Отменить заезд в депо"
                : "В депо";
          if (depot.textContent !== label) depot.textContent = label;
          depot.disabled = l.selling;
        }
        const batch = l.passenger ? undefined : batchOnLine(g, l);
        const contract =
          (batch ? " · Партия №" + batch.id : "") +
          (l.order !== undefined || (batch && isOnward(l))
            ? " · К оплате " + money(tripRevenue(g, l))
            : !l.via &&
                !l.passenger &&
                !l.returning &&
                l.wait &&
                g.sites[l.b].type === "city"
              ? " · Прогноз: " + offer(g, l, markets)
              : "");
        $("#line" + l.id).textContent =
          `${depotNote(l) || waiting(g, l) || transferStatus(l) || (l.loadingSince != null && g.tick - l.loadingSince < l.loadingLimit ? "Ждёт загрузки" : "") || (l.wait === 1 && held(g, l) ? "Ждёт по расписанию" : "") || roadDelay(g, l) || (l.wait ? "Остановка" : l.returning ? "Обратно" : "В пути")}${l.depot === "recall" ? " · идёт в депо" : ""}${l.platform ? " · платформа " + l.platform : ""} · ${l.load}/${l.capacity} · ${l.trips} рейс. · ${money(l.profit)}${contract}`;
      }
    });
    for (const line of g.lines) {
      $(`[data-loading="${line.id}"]`).onchange = (event) => {
        setLoadingLimit(g, line.id, Number(event.target.value));
      };
      const priority = $(`[data-priority="${line.id}"]`);
      if (priority)
        priority.onchange = (event) => {
          try {
            setPriority(g, line.id, Number(event.target.value));
          } catch (error) {
            toast(error.message);
          }
        };
      const consist = $(`[data-wagons="${line.id}"]`);
      if (consist)
        consist.onchange = () => {
          try {
            orderWagons(g, line.id, Number(consist.value));
            consist.blur();
            // Show the new length even while time stands still.
            redrawNetwork();
          } catch (error) {
            toast(error.message);
          }
        };
      const depot = $(`[data-depot="${line.id}"]`);
      if (depot)
        depot.onclick = () => {
          try {
            if (line.depot === "parked" || line.depot === "recall")
              release(g, line.id);
            else recall(g, line.id);
            // The train leaves or enters the map even while time stands still.
            redrawNetwork();
          } catch (error) {
            toast(error.message);
          }
        };
      $(`[data-duplicate="${line.id}"]`).onclick = () => {
        try {
          const vehicle = addVehicle(g, line.id);
          fleet();
          toast("Транспорт №" + vehicle.id + " добавлен");
        } catch (error) {
          toast(error.message);
        }
      };
    }
    $("#panel")
      .querySelectorAll("[data-watch]")
      .forEach(
        (el) =>
          (el.onclick = () => {
            following = g.lines.find((l) => l.id === +el.dataset.watch);
            v.camera.zoom = 3;
            close();
            toast("Обзор карты или Esc — выйти из слежения");
          }),
      );
    $("#panel")
      .querySelectorAll("[data-sell]")
      .forEach(
        (el) =>
          (el.onclick = () => {
            const id = +el.dataset.sell,
              l = g.lines.find((l) => l.id === id);
            if (!l || l.selling) return;
            el.textContent = "За " + money(resale(l)) + "?";
            el.onclick = () => {
              sell(g, id);
              fleet();
            };
          }),
      );
  }
  const editing = infrastructure({
    g,
    openPanel,
    live,
    toast,
    redrawNetwork,
    refreshPins,
  });
  $("#infra").onclick = () => editing.open();
  $("#fleet").onclick = fleet;
  $("#road").onclick = () => planning("road");
  $("#rail").onclick = () => planning("rail");
  $("#new").onclick = () => planning("new");
  $("#stats").onclick = $("#funds").onclick;
  $("#files").onclick = files;
  const stop = () => (following = null);
  goal.addEventListener("click", stop);
  $("#home").addEventListener("click", stop);
  $("#map").addEventListener("pointerdown", stop);
  addEventListener("keydown", (e) => {
    if (["Escape", "KeyW", "KeyS", "KeyA", "KeyD"].includes(e.code)) stop();
  });
  let previousGoal;
  function update() {
    if (following && g.lines.includes(following)) {
      const p = position(g, following);
      v.center.set(p.x, 0, p.z);
    }
    const tasks = [
      [1, 2, "Доставьте камень на завод"],
      [2, 0, "Отправьте кирпич в Берёзов"],
      [0, 3, "Свяжите города автобусом"],
    ];
    const i = tasks.findIndex(
      ([a, b]) => !g.lines.some((l) => !l.via && l.a === a && l.b === b),
    );
    const done = tasks.every(([a, b]) =>
      g.lines.some((l) => !l.via && l.a === a && l.b === b && l.trips),
    );
    const stage = done ? 4 : i < 0 ? 3 : i;
    if (stage !== previousGoal) {
      previousGoal = stage;
      const [a, b, text] = tasks[stage] || [
        null,
        null,
        done ? "Первая сеть запущена" : "Дождитесь первых рейсов",
      ];
      goal.innerHTML =
        icon(done ? "Check" : "Goal", 24) +
        `<span><small>ПЕРВЫЕ ПЕРЕВОЗКИ · ${Math.min(stage, 3)}/3</small>${text}</span>` +
        icon("ChevronRight", 16);
      goal.onclick = () => {
        if (stage >= 3) return fleet();
        v.reset();
        for (const kind of ["road", "rail"]) {
          try {
            route(g, a, b, kind);
            return planning("new", a, b, kind);
          } catch {}
        }
        planning("road", a, b);
      };
    }
  }
  function path() {
    if (editing.link) return editing.path();
    if (end == null) return null;
    try {
      if (active !== "new") return alignment(g, { a: start, b: end, bend });
      return itinerary(g, route(g, start, end, mode), mode);
    } catch {
      return null;
    }
  }
  return {
    select,
    reset,
    update,
    toast,
    planning,
    path,
    stop,
    onward,
    get conflict() {
      return conflict || editing.conflict;
    },
    get mark() {
      return editing.mark;
    },
  };
}
