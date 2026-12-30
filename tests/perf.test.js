import test from "node:test";
import assert from "node:assert/strict";
import {
  accepts,
  createMonitor,
  createWindow,
  fps,
  low,
  maxFrameMs,
  megabytes,
  ms,
  rate,
  summarize,
} from "../src/perf.js";
const near = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) < e, `${a} ≠ ${b}`);
const sample = (frame, sim = 0, draw = 0, steps = 0, cpu = 0) => ({
  frame,
  sim,
  draw,
  cpu,
  steps,
});
test("steady 60 FPS gives 60 FPS, 1% Low 60 and flat frame time", () => {
  const s = summarize(Array.from({ length: 240 }, () => sample(1000 / 60)));
  near(s.fps, 60);
  near(s.low, 60);
  near(s.frameAvg, 1000 / 60);
  near(s.frameMax, 1000 / 60);
  assert.equal(s.frames, 240);
});
test("average FPS is frames over time, not the mean of per-frame FPS", () => {
  // 99 frames of 10 ms and one of 1000 ms: 100 frames in 1990 ms.
  const frames = [...Array(99).fill(10), 1000];
  near(fps(frames), 100000 / 1990);
  assert.ok(fps(frames) < 51);
});
test("1% Low averages the slowest 1% of frames", () => {
  // 200 frames: the worst 1% is two frames, 100 ms and 50 ms, mean 75 ms.
  const frames = [...Array(198).fill(10), 100, 50];
  near(low(frames), 1000 / 75);
  near(fps(frames), 200000 / (1980 + 150));
  // 1% of 240 rounds up to three frames.
  const w = [...Array(237).fill(10), 40, 30, 20];
  near(low(w), 1000 / 30);
});
test("1% Low is never above the average and never below the worst frame", () => {
  let seed = 7;
  const random = () =>
    (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32;
  for (let run = 0; run < 50; run++) {
    const frames = Array.from(
      { length: 1 + Math.floor(random() * 400) },
      () => 8 + random() * 40 + (random() < 0.02 ? 200 : 0),
    );
    assert.ok(low(frames) <= fps(frames) + 1e-9);
    assert.ok(low(frames) >= 1000 / Math.max(...frames) - 1e-9);
  }
});
test("empty window has no numbers instead of NaN or zero", () => {
  const s = summarize([]);
  assert.equal(s.frames, 0);
  for (const k of [
    "fps",
    "low",
    "frameAvg",
    "frameMax",
    "simAvg",
    "simMax",
    "stepAvg",
    "drawAvg",
    "cpuAvg",
  ])
    assert.equal(s[k], null, k);
  assert.equal(fps([]), null);
  assert.equal(low([]), null);
  const m = createMonitor();
  assert.equal(m.summary().fps, null);
  assert.equal(ms(null), "—");
  assert.equal(rate(null), "—");
});
test("one frame is a valid window", () => {
  const s = summarize([sample(20, 2, 3, 4, 6)]);
  near(s.fps, 50);
  near(s.low, 50);
  near(s.frameAvg, 20);
  near(s.frameMax, 20);
  near(s.simAvg, 2);
  near(s.stepAvg, 0.5);
  near(s.drawAvg, 3);
  near(s.cpuAvg, 6);
  // The rest of the frame is waiting for the display or the graphics card.
  near(s.frameAvg - s.cpuAvg, 14);
});
test("the first frame has no predecessor and is not counted", () => {
  const m = createMonitor();
  assert.equal(m.frame(1000), false);
  assert.equal(m.window.length, 0);
  assert.equal(m.frame(1016), true);
  assert.equal(m.window.length, 1);
  near(m.summary().frameAvg, 16);
});
test("a hidden tab or a pause longer than one second is dropped, a 300 ms hitch is kept", () => {
  assert.equal(maxFrameMs, 1000);
  assert.ok(accepts(1000));
  assert.ok(!accepts(1000.5));
  assert.ok(!accepts(0) && !accepts(-5) && !accepts(NaN) && !accepts(Infinity));
  const m = createMonitor();
  let t = 0;
  m.frame(t);
  for (let i = 0; i < 100; i++) m.frame((t += 16));
  m.frame((t += 5 * 60 * 1000)); // tab was in the background for five minutes
  for (let i = 0; i < 100; i++) m.frame((t += 16));
  m.frame((t += 300)); // a real freeze
  const s = m.summary();
  assert.equal(m.window.dropped, 1);
  assert.equal(s.frames, 201);
  near(s.frameMax, 300);
  assert.ok(s.low < 40 && s.fps > 55, JSON.stringify(s));
});
test("gap() and reset() restart the frame chain", () => {
  const m = createMonitor();
  m.frame(0);
  m.frame(16);
  m.gap();
  assert.equal(m.frame(50000), false);
  assert.equal(m.frame(50016), true);
  assert.equal(m.window.length, 2);
  m.reset();
  assert.equal(m.window.length, 0);
  assert.equal(m.window.dropped, 0);
});
test("the window keeps the last 240 frames in order", () => {
  const w = createWindow(240);
  for (let i = 1; i <= 500; i++) w.push(sample((i % 100) + 1));
  const list = w.list();
  assert.equal(list.length, 240);
  assert.equal(w.length, 240);
  assert.equal(list[0].frame, (261 % 100) + 1);
  assert.equal(list.at(-1).frame, (500 % 100) + 1);
  const small = createWindow(3);
  [10, 20, 30, 40].forEach((f) => small.push(sample(f)));
  assert.deepEqual(
    small.list().map((s) => s.frame),
    [20, 30, 40],
  );
});
test("old frames leave the window, so a freeze stops counting", () => {
  const m = createMonitor(240);
  let t = 0;
  m.frame(t);
  m.frame((t += 400));
  for (let i = 0; i < 240; i++) m.frame((t += 16));
  const s = m.summary();
  near(s.frameMax, 16);
  near(s.low, 62.5);
});
test("simulation time per frame and per step", () => {
  const s = summarize([
    sample(16, 0, 1, 0),
    sample(16, 2, 1, 2),
    sample(16, 3, 1, 1),
    sample(16, 0, 1, 0),
  ]);
  near(s.simAvg, 1.25);
  near(s.simMax, 3);
  near(s.stepAvg, 5 / 3);
  assert.equal(s.steps, 3);
  // Paused: no steps, no per-step time, but per-frame time is a real zero.
  const paused = summarize([sample(16), sample(16)]);
  assert.equal(paused.stepAvg, null);
  assert.equal(paused.simAvg, 0);
});
test("invalid simulation or draw time becomes zero, invalid frame is dropped", () => {
  const w = createWindow();
  assert.ok(w.push({ frame: 16, sim: NaN, draw: -3, steps: 2.9 }));
  assert.ok(!w.push({ frame: NaN }));
  assert.ok(!w.push(null));
  assert.deepEqual(w.list(), [sample(16, 0, 0, 2)]);
  assert.equal(w.dropped, 2);
});
test("formatting is Russian, with a placeholder for missing data", () => {
  assert.equal(ms(4.567), "4,57 мс");
  assert.equal(ms(16.667), "16,7 мс");
  assert.equal(ms(24.14), "24,1 мс");
  assert.equal(rate(59.97), "60,0 FPS");
  assert.equal(rate(144.4), "144 FPS");
  assert.equal(megabytes(48 * 1048576), "48,0 МБ");
  assert.equal(megabytes(undefined), "нет данных");
  assert.equal(megabytes(0), "нет данных");
});
