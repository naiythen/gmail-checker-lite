// node bench/charts.js   Draws docs/speed-light.svg and docs/speed-dark.svg from bench/results.json.
const fs = require("fs"), path = require("path"), at = f => path.join(__dirname, f);
const { lite, plus } = JSON.parse(fs.readFileSync(at("results.json"), "utf8"));
const ROWS = [["Switch accounts", "switchMs"], ["Open the popup", "openAwakeMs"], ["Open the popup, first time", "openAsleepMs", "in a while"], ["Open one of the newest 10 emails", "openTopMailMs"], ["Open an email further down", "openLowerMailMs"]];
const THEMES = { light: { fg: "#1f2328", muted: "#59636e", line: "#d1d9e0", lite: "#257de0", plus: "#8c959f" }, dark: { fg: "#f0f6fc", muted: "#9198a1", line: "#3d444d", lite: "#338ced", plus: "#7d8590" } };
const W = 760, X = 250, MAXW = 420, BAR = 18, GAP = 2, BAND = 66, TOP = 46;
const max = Math.max(...ROWS.flatMap(([, k]) => [lite[k].median, plus[k].median]));
const bar = (y, ms, fill) => { const w = Math.max(3, ms / max * MAXW), r = Math.min(4, w / 2); return `<path fill="${fill}" d="M${X} ${y}h${w - r}a${r} ${r} 0 0 1 ${r} ${r}v${BAR - 2 * r}a${r} ${r} 0 0 1 -${r} ${r}h-${w - r}z"/>`; };
const n = ms => ms.toLocaleString("en") + " ms";
for (const [name, c] of Object.entries(THEMES)) {
  const H = TOP + ROWS.length * BAND, text = (x, y, s, fill, extra = "") => `<text x="${x}" y="${y}" fill="${fill}" ${extra}>${s}</text>`;
  const alt = ROWS.map(([a, k, b]) => `${a}${b ? " " + b : ""}: Lite ${n(lite[k].median)}, Checker Plus ${n(plus[k].median)}`).join(". ");
  let s = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" font-family="-apple-system,'Segoe UI',Helvetica,Arial,sans-serif" font-size="14"><title>${alt}</title>`;
  s += `<rect x="${X}" y="8" width="12" height="12" rx="2" fill="${c.lite}"/>${text(X + 18, 19, "Gmail Checker Lite", c.fg)}<rect x="${X + 170}" y="8" width="12" height="12" rx="2" fill="${c.plus}"/>${text(X + 188, 19, "Checker Plus for Gmail", c.fg)}`;
  ROWS.forEach(([a, k, b], i) => {
    const y = TOP + i * BAND, mid = y + BAR + GAP / 2;
    s += b ? text(X - 14, mid - 4, a, c.fg, 'text-anchor="end"') + text(X - 14, mid + 14, b, c.fg, 'text-anchor="end"') : text(X - 14, mid + 5, a, c.fg, 'text-anchor="end"');
    s += bar(y, lite[k].median, c.lite) + bar(y + BAR + GAP, plus[k].median, c.plus);
    s += text(X + Math.max(3, lite[k].median / max * MAXW) + 8, y + 14, n(lite[k].median), c.fg, 'font-weight="600"') + text(X + plus[k].median / max * MAXW + 8, y + BAR + GAP + 14, n(plus[k].median), c.muted);
  });
  s += `<path stroke="${c.line}" d="M${X - .5} ${TOP - 6}V${H - BAND + 2 * BAR + GAP + 6}"/></svg>\n`;
  fs.writeFileSync(at(`../docs/speed-${name}.svg`), s);
}
