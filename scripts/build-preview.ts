/**
 * Packages the game as a few static files that run practice mode anywhere, with
 * no server. Run `bun run build` first, because it reuses the site's stylesheet.
 *
 *   bun scripts/build-preview.ts [folder]
 */
import { mkdir, readdir, rm } from "node:fs/promises";
import { join } from "node:path";

const root = join(import.meta.dir, "..");
const out = process.argv[2] ?? join(root, "preview");

async function filesIn(folder: string): Promise<string[]> {
  const entries = await readdir(folder, { recursive: true, withFileTypes: true });
  return entries.filter((entry) => entry.isFile()).map((entry) => join(entry.parentPath, entry.name));
}

const styles = (await filesIn(join(root, ".next/static"))).filter((file) => file.endsWith(".css"));
if (styles.length === 0) throw new Error("No stylesheet found. Run `bun run build` first.");
const css = (await Promise.all(styles.map((file) => Bun.file(file).text()))).join("\n")
  // The preview loads its font from Google Fonts, so these files aren't there.
  .replace(/@font-face\s*\{[^}]*\}/g, "");

const entry = join(root, ".preview-entry.tsx");
await Bun.write(entry, `
import { createRoot } from "react-dom/client";
import { Shell } from "@/components/shell";
createRoot(document.getElementById("root")!).render(<Shell start={null} />);
`);
const result = await Bun.build({
  entrypoints: [entry], target: "browser", minify: true,
  define: {
    "process.env.NODE_ENV": '"production"', "process.env.NEXT_PUBLIC_PREVIEW": '"1"',
    "process.env.NEXT_PUBLIC_GAME_SERVER": '""', "process.env.NEXT_PUBLIC_TEST_HOOKS": '""',
  },
});
await rm(entry);
if (!result.success) throw new AggregateError(result.logs, "The preview didn't build");

await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
await Bun.write(join(out, "empyre.js"), await result.outputs[0].text());
await Bun.write(join(out, "empyre.css"), css);
await Bun.write(join(out, "index.html"), `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Empyre</title>
<meta name="claude:search" content="A playable preview of Empyre, a 3D browser game on tiny round planets. Pick a character, choose or design a planet, then walk around it, dance, fly with a jetpack, or fight bots in a deathmatch. Low-poly planets in space with day and night, like a small social shooter.">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content">
<meta name="theme-color" content="#17120f">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Archivo:wdth,wght@62..125,100..900&display=swap">
<link rel="stylesheet" href="empyre.css">
<style>:root{--font-archivo:"Archivo";color-scheme:dark}</style>
</head>
<body>
<div id="root"><p class="poster" style="position:absolute;inset:0;display:grid;place-items:center;font-size:clamp(3.5rem,19vw,15rem)">Empyre</p></div>
<script type="module" src="empyre.js"></script>
</body>
</html>
`);
for (const file of await filesIn(out)) console.log(file, `${Math.round(Bun.file(file).size / 1024)} KB`);
