import { readFileSync, writeFileSync } from "node:fs";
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
  .join("\n");
const code = read("dist/" + script).replace(/<\/script/gi, "<\\/script");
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
