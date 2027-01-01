import assert from "node:assert/strict";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { chromium } from "playwright";
import { createServer } from "vite";

const server = await createServer({ server: { host: "127.0.0.1", port: 0 } });
let browser;
try {
  await server.listen();
  browser = await chromium.launch({
    executablePath:
      process.env.CHROMIUM ||
      (existsSync("/usr/bin/chromium") ? "/usr/bin/chromium" : undefined),
    args: ["--enable-unsafe-swiftshader"],
  });
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
  });
  const entry = server.resolvedUrls.local[0] + "asset-study";
  await page.route(entry, (route) =>
    route.fulfill({
      body: "<!doctype html><title>Asset study</title>",
      contentType: "text/html",
    }),
  );
  await page.goto(entry);
  const study = await page.evaluate(async () => {
    const [models, simulation, sites, traffic, world, links, presentation] =
      await Promise.all([
        import("/src/asset-models.js"),
        import("/src/sim.js"),
        import("/src/sites.js"),
        import("/src/traffic.js"),
        import("/src/world.js"),
        import("/src/network.js"),
        import("/src/view.js"),
      ]);
    const { assetModels, modelLod, availableModel } = models;
    const { newGame, build, buy } = simulation;
    const canvas = document.createElement("canvas");
    document.body.style.margin = "0";
    document.body.append(canvas);
    const v = presentation.view(canvas);
    const context = v.renderer.getContext();
    const debug = context.getExtension("WEBGL_debug_renderer_info");
    const renderer = debug
      ? context.getParameter(debug.UNMASKED_RENDERER_WEBGL)
      : context.getParameter(context.RENDERER);
    const definitions = await Promise.all([0, 1, 2].map(assetModels));
    const game = newGame(1950);
    buy(game, 0, 6, "road");
    buy(game, 5, 6, "road");
    build(game, 1, 2, "rail", 0);
    buy(game, 1, 2, "rail");
    game.sites[2].warehouseLevel = 1;
    const initialLines = game.lines;
    const urbanLots = Array.from({ length: 42 }, (_, i) => ({
      type: "city",
      x: ((i % 7) - 3) * 15,
      z: (Math.floor(i / 7) - 2.5) * 15,
    }));
    game.lines = Array.from({ length: 100 }, (_, i) => {
      const original = initialLines[i % initialLines.length];
      return {
        ...original,
        id: i + 1,
        distance: original.length * (0.25 + (0.5 * (i % 23)) / 23),
        queuedAt: null,
        wait: 0,
      };
    });
    function clear() {
      for (const child of [...v.scene.children]) {
        if (child.isLight) continue;
        child.traverse((obj) => {
          if (obj.isInstancedMesh) obj.dispose();
          if (!obj.userData.sharedAsset) {
            obj.geometry?.dispose();
            if (obj.material)
              for (const material of [obj.material].flat()) material.dispose();
          }
        });
        child.removeFromParent();
      }
    }
    const results = [];
    for (const [label, imported] of [
      ["Procedural", new Map()],
      ["GLB LOD0", definitions[0]],
      ["GLB LOD1", definitions[1]],
      ["GLB LOD2", definitions[2]],
    ]) {
      v.setQuality("medium");
      const lots = sites.createSites(
        v.scene,
        urbanLots,
        game.seed,
        [],
        imported,
      );
      const update = traffic.createTraffic(v.scene, game);
      update(imported);
      const urbanInstances = lots.children
        .filter((mesh) => mesh.name.startsWith("city-"))
        .reduce((sum, mesh) => sum + mesh.count, 0);
      v.draw(0, true);
      results.push({
        label,
        urbanInstances,
        calls: v.renderer.info.render.calls,
        triangles: v.renderer.info.render.triangles,
      });
      clear();
    }
    game.lines = initialLines;
    for (const line of game.lines)
      Object.assign(line, {
        wait: 0,
        queuedAt: null,
        distance: line.length * 0.5,
      });
    const display = definitions[0];
    world.createWorld(v.scene, game.seed, game.sites);
    links.network(v, game)();
    sites.createSites(v.scene, game.sites, game.seed, game.links, display);
    traffic.createTraffic(v.scene, game)(display);
    v.setQuality("high");
    window.captureAssetStudy = (target) => {
      const zoom = target === "map" ? 1 : 5.25;
      v.camera.zoom = zoom;
      v.center.set(0, 0, 0);
      if (target === "city") v.center.set(game.sites[0].x, 0, game.sites[0].z);
      if (target === "industry")
        v.center.set(game.sites[2].x, 0, game.sites[2].z);
      if (target === "rail") {
        const train = game.lines.at(-1);
        const point = traffic.position(game, train);
        v.center.set(point.x, 0, point.z);
      }
      v.draw(0, true);
      return canvas.toDataURL("image/png").split(",")[1];
    };
    return {
      renderer,
      results,
      levelSizes: definitions.map((level) => level.size),
      selectedLods: ["low", "medium", "high"].map((quality) =>
        modelLod(quality, 5),
      ),
      epochs: [1950, 1970].map(
        (year) => !!availableModel(display, "iso-container", year),
      ),
    };
  });
  assert.deepEqual(study.levelSizes, [7, 7, 7]);
  assert.deepEqual(study.selectedLods, [2, 1, 0]);
  assert.deepEqual(study.epochs, [false, true]);
  assert.ok(
    study.results.slice(1).every((sample) => sample.urbanInstances >= 450),
  );
  assert.ok(study.results[3].triangles < study.results[1].triangles);
  console.log(JSON.stringify(study, null, 2));
  mkdirSync("artifacts", { recursive: true });
  for (const view of ["map", "city", "industry", "rail"]) {
    const png = await page.evaluate(
      (name) => window.captureAssetStudy(name),
      view,
    );
    writeFileSync(`artifacts/assets-${view}.png`, Buffer.from(png, "base64"));
  }
} finally {
  await browser?.close();
  await server.close();
}
