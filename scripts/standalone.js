import { readFileSync, readdirSync, writeFileSync } from "node:fs";
const read = (path) => readFileSync(path, "utf8");
const html = read("dist/index.html");
const [, script] = html.match(/<script [^>]+src="\.\/([^"]+)"/);
const [, style] = html.match(/<link rel="stylesheet" [^>]+href="\.\/([^"]+)"/);
const css = read("dist/" + style).replace(
  /url\(\.\/(.+?\.woff2)\)/g,
  (_, name) =>
    "url(data:font/woff2;base64," +
    readFileSync("dist/assets/" + name).toString("base64") +
    ")",
);
const notices = ["three", "lucide", "@fontsource/manrope"]
  .map((pkg) => read("node_modules/" + pkg + "/LICENSE"))
  .concat(read("THIRD_PARTY_ASSETS.md"), read("assets/licenses/CC0-1.0.txt"))
  .join("\n");
const modelFile =
  /new URL\("([a-z0-9_-]+\.glb)",\s*import\.meta\.url\)\.href/gi;
const embeddedModels = new Set();
const code = read("dist/" + script)
  .replace(modelFile, (_, name) => {
    embeddedModels.add(name);
    return JSON.stringify(
      "data:model/gltf-binary;base64," +
        readFileSync("dist/assets/" + name).toString("base64"),
    );
  })
  .replace(/<\/script/gi, "<\\/script");
for (const name of readdirSync("dist/assets")) {
  if (name.endsWith(".glb") && !embeddedModels.has(name)) {
    throw new Error("GLB was not embedded: " + name);
  }
}
const packed = html
  .replace(
    /<script [^>]+><\/script>/,
    () => '<script type="module">' + code + "</script>",
  )
  .replace(/<link rel="stylesheet"[^>]+>/, () => "<style>" + css + "</style>")
  .replace(
    "</body>",
    () =>
      '<template id="licenses">' +
      notices.replaceAll("&", "&amp;").replaceAll("<", "&lt;") +
      "</template></body>",
  );
writeFileSync("dist/Transport-Empire.html", packed);
