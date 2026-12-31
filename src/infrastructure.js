import { alignment } from "./alignment.js";
import {
  demolish,
  insertJunction,
  buildSecondTrack,
  insertSiding,
  linesUsingLink,
  previewRebuild,
  rebuild,
  removeSecondTrack,
} from "./sim.js";
import { sidingCost } from "./junctions.js";
import { doubleProblem, doubleTrackCost } from "./double-track.js";
import { liftConflict } from "./blocks.js";
import { splice } from "./splice.js";
import { $, money } from "./ui.js";

export function infrastructure({
  g,
  openPanel,
  live,
  toast,
  redrawNetwork,
  refreshPins,
}) {
  let selected, preview, conflict, mark;
  function reset() {
    selected = preview = mark = undefined;
    conflict = false;
  }
  function name(link) {
    return g.sites[link.a].name + " ↔ " + g.sites[link.b].name;
  }
  function open(link = g.links[0]) {
    const choices = g.links
      .map((item, index) => {
        const mode = item.mode === "road" ? "Дорога" : "Рельсы";
        return `<option value="${index}" ${item === link ? "selected" : ""}>${mode} · ${name(item)}</option>`;
      })
      .join("");
    openPanel(
      "Участки сети",
      link
        ? `<label class="infrastructure-select">Участок <select id="segment">${choices}</select></label>
           <section id="double-box" hidden></section>
           <div id="segment-actions"></div>
           <section id="splice-box" hidden></section>`
        : "<p>Сеть пуста. Постройте дорогу или железнодорожный путь.</p>",
    );
    $("#infra").classList.add("active");
    if (!link) return;
    selected = link;
    mark = undefined;
    preview = alignment(g, link);
    const updates = [];
    function commit(change, message) {
      try {
        const next = change();
        redrawNetwork();
        open(next);
        toast(message);
      } catch (error) {
        toast(error.message);
      }
    }
    updates.push(doubling(link, commit));
    updates.push(splicing(link, commit));
    edit(link, commit, updates);
    live(() => updates.forEach((update) => update()));
  }
  // A second track on a railway link, also under running trains.
  function doubling(link, commit) {
    if (link.mode !== "rail") return () => {};
    const box = $("#double-box");
    box.hidden = false;
    if (link.double) {
      box.innerHTML = `<small>ВТОРОЙ ПУТЬ</small>
        <p id="double-status" aria-live="polite"></p>
        <button id="single-track">Снять второй путь</button>
        <div id="single-confirmation" hidden>
          <p>Второй путь разберут, стоимость строительства не возвращается. Линии и поезда останутся, встречные снова будут ждать друг друга.</p>
          <button id="confirm-single">Подтвердить снос второго пути</button>
          <button id="cancel-single">Оставить второй путь</button>
        </div>`;
      const button = $("#single-track");
      const confirmation = $("#single-confirmation");
      button.onclick = () => {
        confirmation.hidden = false;
        refresh();
        $("#cancel-single").focus();
      };
      $("#cancel-single").onclick = () => {
        confirmation.hidden = true;
        refresh();
        button.focus();
      };
      $("#confirm-single").onclick = () =>
        commit(() => removeSecondTrack(g, link), "Второй путь снят");
      function refresh() {
        const meet = liftConflict(g, link);
        const status = meet
          ? "Поезда линий " +
            meet.map(({ id }) => "№" + id).join(" и ") +
            " сейчас сходятся на участке. Снять второй путь можно, когда они разойдутся."
          : "Участок двухпутный: встречные поезда не мешают друг другу. Линии и поезда можно не снимать.";
        if ($("#double-status").textContent !== status)
          $("#double-status").textContent = status;
        button.disabled = !!meet || !confirmation.hidden;
      }
      refresh();
      return refresh;
    }
    box.innerHTML = `<small>ВТОРОЙ ПУТЬ</small>
      <p id="double-status" aria-live="polite"></p>
      <button id="double-track">Построить второй путь · ${money(doubleTrackCost)}</button>`;
    $("#double-track").onclick = () =>
      commit(() => buildSecondTrack(g, link), "Второй путь построен");
    return () => {
      const problem = doubleProblem(g, link);
      const status = problem
        ? problem + "."
        : "Поезда можно не снимать. Встречные поезда на участке из двух путей не будут ждать друг друга.";
      if ($("#double-status").textContent !== status)
        $("#double-status").textContent = status;
      $("#double-track").disabled = !!problem;
    };
  }
  // Choose a place on the track for a node, where a branch can start, or for
  // a passing siding. Works under running vehicles.
  function splicing(link, commit) {
    const box = $("#splice-box");
    const rail = link.mode === "rail";
    box.hidden = false;
    const spots = [];
    for (let percent = 1; percent < 100; percent++)
      if (!splice(g, link, percent / 100, false).problem) spots.push(percent);
    if (!spots.length) {
      box.innerHTML = `<small>УЗЕЛ НА УЧАСТКЕ</small><p id="splice-status">Врезать узел здесь негде: ${splice(g, link, 0.5, false).problem.toLowerCase()}.</p>`;
      return () => {};
    }
    box.innerHTML = `<small>УЗЕЛ НА УЧАСТКЕ</small>
      <label>Место <input id="splice-at" type="range" min="${spots[0]}" max="${spots.at(-1)}" step="1"></label>
      <p id="splice-status" aria-live="polite"></p>
      <button id="splice-node" class="primary">Врезать узел · бесплатно</button>
      ${rail ? `<button id="splice">Врезать разъезд · ${money(sidingCost)}</button>` : ""}`;
    const slider = $("#splice-at");
    slider.value = spots.reduce((best, p) =>
      Math.abs(p - 50) < Math.abs(best - 50) ? p : best,
    );
    let problem, sidingProblem;
    function place() {
      const share = slider.value / 100;
      const result = splice(g, link, share, false);
      problem = result.problem;
      if (rail && !problem) sidingProblem = splice(g, link, share).problem;
      mark = { ...result.node, ok: !problem };
    }
    function refresh() {
      const short = g.balance < sidingCost;
      const vehicles = rail ? "Поезда" : "Машины";
      let status =
        problem ??
        `${vehicles} можно не снимать: путь остаётся на месте. От узла можно построить ответвление.`;
      if (rail && !problem && sidingProblem)
        status += ` Разъезд здесь не встанет: ${sidingProblem.toLowerCase()}.`;
      else if (rail && !problem && short)
        status += " На разъезд недостаточно средств.";
      if ($("#splice-status").textContent !== status)
        $("#splice-status").textContent = status;
      $("#splice-node").disabled = !!problem;
      if (rail) $("#splice").disabled = !!problem || !!sidingProblem || short;
    }
    slider.oninput = () => {
      place();
      refresh();
    };
    $("#splice-node").onclick = () =>
      commit(() => {
        const next = insertJunction(g, link, slider.value / 100);
        refreshPins();
        return next;
      }, "Узел построен: от него можно вести новый участок");
    if (rail)
      $("#splice").onclick = () =>
        commit(() => {
          const next = insertSiding(g, link, slider.value / 100);
          refreshPins();
          return next;
        }, "Разъезд построен");
    place();
    return refresh;
  }
  function edit(link, commit, updates) {
    $("#segment").onchange = (event) => open(g.links[+event.target.value]);
    const users = linesUsingLink(g, link);
    const actions = $("#segment-actions");
    if (users.length) {
      conflict = true;
      actions.textContent =
        "Участок используется линиями " +
        users.map(({ id }) => "№" + id).join(", ") +
        ". Перестройка и снос доступны после их снятия с маршрута.";
      return;
    }

    actions.innerHTML = `
      <label>Изгиб <input id="rebuild-bend" type="range" min="-32" max="32" step="1"></label>
      <p id="rebuild-status" aria-live="polite"></p>
      <button id="rebuild" class="primary" disabled>Перестроить</button>
      <button id="demolish">Снести участок</button>
      <div id="demolish-confirmation" hidden>
        <p>Участок исчезнет. Стоимость строительства не возвращается.</p>
        <button id="confirm-demolish">Подтвердить снос</button>
        <button id="cancel-demolish">Оставить участок</button>
      </div>`;
    const slider = $("#rebuild-bend");
    const apply = $("#rebuild");
    const confirmation = $("#demolish-confirmation");
    const before = link.bend ?? 0;
    slider.value = Math.round(before * 100);
    let cost, message;
    // A half left by a siding has a course no slider position describes.
    let moved = false;
    function propose() {
      const bend = Number(slider.value) / 100;
      cost = undefined;
      message = "Измените изгиб, чтобы увидеть стоимость перестройки.";
      conflict = false;
      preview = alignment(g, link);
      if (bend === before && !(link.shape && moved)) return;
      try {
        preview = alignment(g, { ...link, bend, shape: undefined });
        const proposal = previewRebuild(g, link, bend);
        cost = proposal.cost;
        message = proposal.distance.toFixed(1) + " ед. · " + money(cost);
      } catch (error) {
        conflict = true;
        message = error.message;
      }
    }
    function refresh() {
      const unaffordable = cost !== undefined && cost > g.balance;
      const status = unaffordable
        ? message + " · Недостаточно средств"
        : message;
      if ($("#rebuild-status").textContent !== status)
        $("#rebuild-status").textContent = status;
      apply.disabled =
        cost === undefined || unaffordable || !confirmation.hidden;
    }
    slider.oninput = () => {
      moved = true;
      propose();
      refresh();
    };
    apply.onclick = () =>
      commit(
        () => rebuild(g, link, Number(slider.value) / 100),
        "Участок перестроен",
      );
    $("#demolish").onclick = () => {
      confirmation.hidden = false;
      refresh();
      $("#cancel-demolish").focus();
    };
    $("#cancel-demolish").onclick = () => {
      confirmation.hidden = true;
      refresh();
      $("#demolish").focus();
    };
    $("#confirm-demolish").onclick = () =>
      commit(() => demolish(g, link), "Участок снесён");
    propose();
    updates.push(refresh);
  }
  return {
    open,
    reset,
    path: () => preview,
    get mark() {
      return mark;
    },
    get link() {
      return selected;
    },
    get conflict() {
      return conflict;
    },
  };
}
