import { readFileSync, writeFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const scriptTags = /^  <script defer src="([^"]+)"><\/script>\n/gm;
const stylesheetTag = /^  <link rel="stylesheet" href="([^"]+)">$/m;
const index = read("index.html");
const scripts = [...index.matchAll(scriptTags)].map(([, path]) =>
  `  <script>\n${read(path).trimEnd()}\n  </script>\n`,
);

const standalone = index
  .replace("<head>", "<head>\n  <!-- 由 build-standalone.mjs 生成。 -->")
  .replace(stylesheetTag, (_, path) => `  <style>\n${read(path).trimEnd()}\n  </style>`)
  .replace(scriptTags, "")
  .replace(/^<\/body>$/m, () => `${scripts.join("\n")}</body>`);

writeFileSync(new URL("双缝干涉三维演示-单文件版.html", import.meta.url), standalone);
