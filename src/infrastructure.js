import { alignment } from "./alignment.js";
import { demolish, linesUsingLink, previewRebuild, rebuild } from "./sim.js";
import { $, money } from "./ui.js";

export function infrastructure({ g, openPanel, live, toast, redrawNetwork }) {
  let selected, preview, conflict;
  function reset() {
    selected = preview = undefined;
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
           <div id="segment-actions"></div>`
        : "<p>Сеть пуста. Постройте дорогу или железнодорожный путь.</p>",
    );
    $("#infra").classList.add("active");
    if (!link) return;
    selected = link;
    preview = alignment(g, link);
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
    function propose() {
      const bend = Number(slider.value) / 100;
      cost = undefined;
      message = "Измените изгиб, чтобы увидеть стоимость перестройки.";
      conflict = false;
      preview = alignment(g, link);
      if (bend === before) return;
      try {
        preview = alignment(g, { ...link, bend });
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
      propose();
      refresh();
    };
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
    live(refresh);
  }
  return {
    open,
    reset,
    path: () => preview,
    get link() {
      return selected;
    },
    get conflict() {
      return conflict;
    },
  };
}
