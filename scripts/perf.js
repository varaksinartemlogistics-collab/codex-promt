// Performance monitor measurement in headless Chromium, on the built game.
// Takes the numbers from the in-game monitor (F3), the same ones a player sees.
//
//   npm run build && node scripts/perf.js [seconds]
//
// Maps: the default 1950 map and a crowded save (many rail and road lines,
// extra vehicles). Speeds 1× and 8×, high graphics and ?low. Headless Chrome
// renders with software WebGL, so this is a relative regression check, not a
// measurement on target hardware (docs/spec/part-10.md, section 30).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { chromium } from "playwright";
import { preview } from "vite";
import { network } from "./rail-stress.js";
import { addVehicle, build, buy, newGame, step } from "../src/sim.js";
import { qualities, storageKey } from "../src/graphics.js";
import { encode } from "../src/storage.js";

const seconds = +process.argv[2] || 12;

const attempt = (action) => {
  try {
    return action();
  } catch {
    return undefined;
  }
};

// The busiest of the stress networks, plus a road line for every pair of
// towns and enterprises that the road rules accept, and extra vehicles.
export function crowded() {
  let best;
  for (let trial = 0; trial < 12; trial++) {
    const g = network(trial, 60);
    if (!best || g.lines.length > best.lines.length) best = g;
  }
  const g = best;
  for (let a = 0; a < 9; a++)
    for (let b = a + 1; b < 9; b++)
      if (
        Math.hypot(g.sites[a].x - g.sites[b].x, g.sites[a].z - g.sites[b].z) <
        45
      ) {
        attempt(() => build(g, a, b, "road", 0));
        attempt(() => buy(g, a, b, "road"));
      }
  for (const line of [...g.lines])
    for (let k = 0; k < 2; k++) attempt(() => addVehicle(g, line.id));
  for (let t = 0; t < 400; t++) step(g);
  return g;
}

async function main() {
  const server = await preview({ preview: { host: "127.0.0.1", port: 0 } });
  let browser;
  const profiles = process.env.BENCHMARK_QUALITY
    ? [process.env.BENCHMARK_QUALITY]
    : qualities;
  if (!profiles.every((quality) => qualities.includes(quality)))
    throw Error("Unknown graphics profile");
  const speeds = process.env.BENCHMARK_SPEED
    ? [Number(process.env.BENCHMARK_SPEED)]
    : [1, 8];
  const save = process.env.BENCHMARK_SAVE;
  const hardware = process.env.REAL_GPU === "1";
  try {
    mkdirSync("artifacts", { recursive: true });
    if (!save) writeFileSync("artifacts/perf-crowded.json", encode(crowded()));
    browser = await chromium.launch({
      executablePath:
        process.env.CHROMIUM ||
        (existsSync("/usr/bin/chromium") ? "/usr/bin/chromium" : undefined),
      headless: !hardware,
      args: hardware ? [] : ["--enable-unsafe-swiftshader"],
    });
    const results = [];
    for (const map of save ? ["benchmark"] : ["default", "crowded"])
      for (const quality of profiles)
        for (const speed of speeds) {
          const page = await browser.newPage({
            viewport: { width: 1920, height: 1080 },
          });
          await page.addInitScript(
            ({ key, profile }) => localStorage.setItem(key, profile),
            { key: storageKey, profile: quality },
          );
          await page.goto(server.resolvedUrls.local[0]);
          await page.locator("#pause").waitFor();
          if (map !== "default") {
            await page.locator("#files").click();
            await page.locator("#upload").setInputFiles({
              name: "benchmark.json",
              mimeType: "application/json",
              buffer: readFileSync(save ?? "artifacts/perf-crowded.json"),
            });
            await page.locator("#panel").waitFor({ state: "hidden" });
          }
          const renderer = await page.evaluate(() => {
            const gl = document.createElement("canvas").getContext("webgl2");
            const debug = gl?.getExtension("WEBGL_debug_renderer_info");
            return debug
              ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL)
              : null;
          });
          await page.keyboard.press("F3");
          await page.locator(`[data-speed="${speed}"]`).click();
          // Let the window fill with 240 frames of this run.
          await page.waitForTimeout(seconds * 1000);
          const read = async (id) => {
            const value = await page
              .locator(`[data-perf="${id}"]`)
              .getAttribute("data-value");
            return value === null ? null : Number(value);
          };
          const row = {
            map,
            renderer,
            hardwareRequested: hardware,
            graphics: quality,
            speed,
            fps: await read("fps"),
            low1: await read("low"),
            frameMs: await read("frame"),
            simMs: await read("sim"),
            stepMs: await read("step"),
            drawMs: await read("draw"),
            cpuMs: await read("cpu"),
            objects: await read("objects"),
            calls: await read("calls"),
            triangles: await read("triangles"),
            heapMb: await read("memory").then((bytes) =>
              bytes === null ? null : Number((bytes / 1048576).toFixed(1)),
            ),
          };
          results.push(row);
          console.log(JSON.stringify(row));
          await page.close();
        }
    writeFileSync(
      "artifacts/perf-results.json",
      JSON.stringify(results, null, 2),
    );
  } finally {
    await browser?.close();
    server.httpServer.close();
  }
}

import { pathToFileURL } from "node:url";
if (import.meta.url === pathToFileURL(process.argv[1]).href) await main();
