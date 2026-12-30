import {
  createElement,
  Menu,
  Wallet,
  ChartNoAxesCombined,
  CalendarDays,
  Pause,
  Play,
  Building2,
  Pickaxe,
  Factory,
  Wheat,
  Wind,
  Trees,
  Logs,
  Plus,
  Minus,
  Scan,
  Layers,
  X,
  MapPinned,
  ChevronRight,
  TrainFront,
  Route,
  Truck,
  Waypoints,
  ChartPie,
  Goal,
  Save,
  Milestone,
  House,
  Users,
  Package,
  ArrowRight,
  Check,
  BusFront,
  Settings2,
  FolderOpen,
  Download,
  Upload,
  Eye,
  Gauge,
} from "lucide";
const icons = {
  Menu,
  Wallet,
  ChartNoAxesCombined,
  CalendarDays,
  Pause,
  Play,
  city: Building2,
  junction: Waypoints,
  quarry: Pickaxe,
  brick: Factory,
  farm: Wheat,
  mill: Wind,
  forest: Trees,
  sawmill: Logs,
  Plus,
  Minus,
  Scan,
  Layers,
  X,
  MapPinned,
  ChevronRight,
  TrainFront,
  Route,
  Truck,
  Waypoints,
  ChartPie,
  Goal,
  Save,
  Milestone,
  House,
  Users,
  Package,
  ArrowRight,
  Check,
  BusFront,
  Settings2,
  FolderOpen,
  Download,
  Upload,
  Eye,
  Gauge,
};
export const icon = (name, size = 20) =>
  createElement(icons[name], { width: size, height: size, "stroke-width": 2 })
    .outerHTML;
export const money = (n) => n.toLocaleString("ru-RU") + " ₽";
export const $ = (s) => document.querySelector(s);
export function siteLabels(sites) {
  $("#labels").innerHTML = sites
    .map(
      (s, i) =>
        `<button data-site="${i}" class="pin ${s.type}${s.siding ? " siding" : ""}" title="${s.siding ? "Разъезд · " : ""}${s.name}">${icon(s.type, 16)}<span>${s.name}</span></button>`,
    )
    .join("");
}
export function layout(sites) {
  $("#ui").innerHTML = `
 <div id="labels"></div>
 <header>
 <div class="glass brand"><button id="menu" title="Меню">${icon("Menu")}</button><svg viewBox="0 0 40 36" width="38" fill="#35e4d3"><path d="M1 30 17 4h7L8 30zm11 0L26 7l13 23h-8l-5-10-6 10z"/></svg>Transport Empire</div>
 <button class="glass" id="funds">${icon("Wallet")}<b id="balance"></b><i></i>${icon("ChartNoAxesCombined")}<span id="profit"></span></button>
 <div class="glass time">${icon("CalendarDays", 18)}<b id="date"></b><i></i><button id="pause" title="Пауза">${icon("Pause", 16)}</button>${[1, 2, 4, 8].map((n) => `<button data-speed="${n}">${n}×</button>`).join("")}</div>
 </header>
 <aside class="glass" id="panel" hidden></aside>
 <div class="controls glass"><button id="home" title="Обзор карты">${icon("Scan")}</button><button id="plus" title="Приблизить">${icon("Plus")}</button><button id="minus" title="Отдалить">${icon("Minus")}</button><button id="layers" title="Подписи объектов">${icon("Layers")}</button><button id="perf-toggle" title="Монитор производительности (F3)" aria-pressed="false">${icon("Gauge")}</button></div>
 <div class="glass" id="perf" hidden></div>
 <nav class="glass"></nav><div id="toast" hidden></div>`;
  siteLabels(sites);
}
