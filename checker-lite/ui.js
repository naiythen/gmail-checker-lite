// Shared UI helpers for popup.js and reader.js (load first).
const BASE = "https://mail.google.com/mail";

// Mail content is untrusted: only ever set via textContent.
const h = (tag, props = {}, ...kids) => {
  const el = Object.assign(document.createElement(tag), props);
  el.append(...kids);
  return el;
};

// A page newer than the running background script (files updated without reloading the extension) gets wrong replies, e.g. an
// email that renders as "undefined". Detect it and reload the extension, which restarts the background script.
let backendOk = null;
async function ensureFreshBackend() {
  if (backendOk) return true;
  const r = await chrome.runtime.sendMessage({ type: "hello" }).catch(() => null);
  if (!r || r.build === BUILD) return (backendOk = true); // no reply at all isn't a version mismatch: the next request reports it
  chrome.runtime.reload(); // an old background script doesn't know "hello": it answers without a build number
  return false;
}

// ---- icons: 24px grid, one stroke ----
const SVGNS = "http://www.w3.org/2000/svg";
const ICONS = {
  check: ["M5 12.5l4.5 4.5L19 7.5"],
  archive: ["M4 7.5h16V10H4z", "M5.5 10v8a1 1 0 0 0 1 1h11a1 1 0 0 0 1-1v-8", "M10 14h4"],
  trash: ["M4.5 7h15", "M9 7V5h6v2", "M6.8 7l.8 12h8.8l.8-12", "M10.3 11v5", "M13.7 11v5"],
  external: ["M8 16l9-9", "M9 7h8v8"],
  refresh: ["M19 11.5a7 7 0 1 0-1.7 5.2", "M19.2 5.5v6h-6"],
  back: ["M19 12H5", "M11 6l-6 6 6 6"],
  alert: ["M12 8.5v4.5", "M12 16.6v.01", "M10.3 4.6L3.6 16.6a2 2 0 0 0 1.7 3h13.4a2 2 0 0 0 1.7-3L13.7 4.6a2 2 0 0 0-3.4 0z"],
};

function icon(name, size = 18) {
  const s = document.createElementNS(SVGNS, "svg");
  for (const [k, v] of Object.entries({ viewBox: "0 0 24 24", width: size, height: size, fill: "none", stroke: "currentColor", "stroke-width": "1.6", "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" })) s.setAttribute(k, v);
  for (const d of ICONS[name]) { const p = document.createElementNS(SVGNS, "path"); p.setAttribute("d", d); s.append(p); }
  return s;
}

// Icon-only button with an accessible name; `variant` can be "danger" (hover turns red).
const iconBtn = (name, label, onclick, variant = "") =>
  h("button", { className: "ibtn " + variant, title: label, type: "button", onclick }, icon(name, 17), h("span", { className: "sr", textContent: label }));

// "sample@gmail.com" -> {local:"sample", domain:"@gmail.com"}
const splitEmail = e => { const i = String(e).indexOf("@"); return i < 0 ? { local: e, domain: "" } : { local: e.slice(0, i), domain: e.slice(i) }; };

const nf = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });
const fmtCount = n => (n >= 10000 ? nf.format(n) : (n || 0).toLocaleString("en"));

// ---- time ----
const fmtShort = ms => {
  if (!ms) return "";
  const d = new Date(ms);
  return d.toDateString() === new Date().toDateString()
    ? d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
    : d.toLocaleDateString([], { month: "short", day: "numeric" });
};
const fmtFull = ms => ms ? new Date(ms).toLocaleString([], { weekday: "short", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }) : "";
