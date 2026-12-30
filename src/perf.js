// Performance monitor core. Pure functions and a ring buffer, no DOM, so Node
// tests can feed synthetic frames.

export const windowSize = 240;
// A frame longer than this is a paused or hidden tab, not a slow frame: the
// browser stops requestAnimationFrame there, and one such gap would otherwise
// ruin the average and the 1% Low for the next 240 frames. Real hitches below
// one second are kept, they are exactly what 1% Low shows.
export const maxFrameMs = 1000;
// The worst share of frames that 1% Low averages.
export const lowShare = 0.01;

const finite = (n) => Number.isFinite(n) && n >= 0;
const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;

// A frame is counted only when its duration is a positive number up to
// maxFrameMs. The same rule applies to the whole sample, so frame, simulation
// and draw time always describe the same frames.
export const accepts = (frameMs) =>
  Number.isFinite(frameMs) && frameMs > 0 && frameMs <= maxFrameMs;

// Sliding window of the last `size` accepted frames.
// A sample is { frame, sim, draw, cpu, steps }: milliseconds of the whole frame,
// of the simulation, of drawing and of all game work in the frame, plus the
// number of simulation steps.
export function createWindow(size = windowSize) {
  const samples = [];
  let head = 0,
    dropped = 0;
  return {
    size,
    get dropped() {
      return dropped;
    },
    get length() {
      return samples.length;
    },
    push(sample) {
      if (!sample || !accepts(sample.frame)) {
        dropped++;
        return false;
      }
      const clean = {
        frame: sample.frame,
        sim: finite(sample.sim) ? sample.sim : 0,
        draw: finite(sample.draw) ? sample.draw : 0,
        cpu: finite(sample.cpu) ? sample.cpu : 0,
        steps: finite(sample.steps) ? Math.floor(sample.steps) : 0,
      };
      if (samples.length < size) samples.push(clean);
      else {
        samples[head] = clean;
        head = (head + 1) % size;
      }
      return true;
    },
    // Oldest first.
    list() {
      return samples.length < size
        ? samples.slice()
        : [...samples.slice(head), ...samples.slice(0, head)];
    },
    clear() {
      samples.length = 0;
      head = 0;
      dropped = 0;
    },
  };
}

// Average FPS is frames over total time, 1000 / mean frame time. It is not the
// mean of per-frame FPS, which overstates a window with a few long frames.
export const fps = (frames) => (frames.length ? 1000 / mean(frames) : null);

// 1% Low FPS: the average of the slowest 1% of frames (at least one), as FPS.
// A 240-frame window therefore averages its three slowest frames.
export function low(frames, share = lowShare) {
  if (!frames.length) return null;
  const n = Math.max(1, Math.ceil(frames.length * share));
  const worst = frames
    .slice()
    .sort((a, b) => b - a)
    .slice(0, n);
  return 1000 / mean(worst);
}

// Summary of a list of samples. Every field is null when the list is empty;
// simulation fields are null when no step ran in the window.
export function summarize(samples) {
  const empty = {
    frames: 0,
    fps: null,
    low: null,
    frameAvg: null,
    frameMax: null,
    simAvg: null,
    simMax: null,
    stepAvg: null,
    steps: 0,
    drawAvg: null,
    cpuAvg: null,
  };
  if (!samples.length) return empty;
  const frames = samples.map((s) => s.frame);
  const steps = samples.reduce((n, s) => n + s.steps, 0);
  const simTotal = samples.reduce((n, s) => n + s.sim, 0);
  return {
    frames: frames.length,
    fps: fps(frames),
    low: low(frames),
    frameAvg: mean(frames),
    frameMax: Math.max(...frames),
    simAvg: simTotal / samples.length,
    simMax: Math.max(...samples.map((s) => s.sim)),
    stepAvg: steps ? simTotal / steps : null,
    steps,
    drawAvg: mean(samples.map((s) => s.draw)),
    cpuAvg: mean(samples.map((s) => s.cpu)),
  };
}

// Collector. `now` is the requestAnimationFrame timestamp. The first frame
// after creation, reset() or a hidden tab has no predecessor and is not counted.
export function createMonitor(size = windowSize) {
  const win = createWindow(size);
  let previous = null;
  return {
    window: win,
    frame(now, sim = 0, draw = 0, cpu = 0, steps = 0) {
      const first = previous === null;
      const frame = now - previous;
      previous = now;
      return !first && win.push({ frame, sim, draw, cpu, steps });
    },
    // Called when a gap in frames is expected (tab hidden, map replaced).
    gap() {
      previous = null;
    },
    summary: () => summarize(win.list()),
    reset() {
      previous = null;
      win.clear();
    },
  };
}

const ru = (n, digits) =>
  n.toLocaleString("ru-RU", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
export const ms = (n) => (n === null ? "—" : ru(n, n < 10 ? 2 : 1) + " мс");
export const rate = (n) => (n === null ? "—" : ru(n, n < 100 ? 1 : 0) + " FPS");
export const count = (n) =>
  n === null || n === undefined ? "нет данных" : n.toLocaleString("ru-RU");
export const megabytes = (bytes) =>
  Number.isFinite(bytes) && bytes > 0
    ? ru(bytes / 1048576, 1) + " МБ"
    : "нет данных";
