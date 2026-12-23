// In-popup message reader. Needs ui.js (h, BASE, ensureFreshBackend) loaded first.

// Gmail print view -> readable plain text. Plain text only: no HTML from the mail is ever inserted into the page.
function textOf(node) {
  const c = node.cloneNode(true);
  c.querySelectorAll("font[color='#550055'],script,style").forEach(e => e.remove()); // quoted earlier messages
  c.querySelectorAll("br").forEach(b => b.replaceWith("\n"));
  c.querySelectorAll("div,p,tr,li,blockquote").forEach(e => { e.prepend("\n"); e.append("\n"); });
  return c.textContent.replace(/[ \t ]+/g, " ").replace(/ ?\n ?/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

// Full-fidelity rendering. The mail's HTML only ever goes into a sandboxed iframe with scripting disabled
// (no allow-scripts), and is also stripped of active content first as a second layer.
function cleanHtml(node) {
  const c = node.cloneNode(true);
  c.querySelectorAll("script,iframe,frame,frameset,object,embed,applet,form,link,meta,base,noscript").forEach(e => e.remove());
  c.querySelectorAll("*").forEach(e => {
    for (const a of [...e.attributes]) {
      const v = a.value.trim().toLowerCase();
      if (a.name.startsWith("on") || ((a.name === "href" || a.name === "src" || a.name === "action" || a.name === "xlink:href") && /^(javascript:|data:text\/html|vbscript:)/.test(v))) e.removeAttribute(a.name);
    }
  });
  return c.innerHTML;
}

// Emails are laid out inside an iframe at their own width, then the whole frame is scaled down to fit (never CSS zoom:
// measurements stay reliable, so nothing gets clipped). Re-fits are debounced and event-driven.
function mailFrame(html, id) {
  const wrap = h("div", { className: "msg-wrap" });
  const f = h("iframe", { className: "msg-frame" });
  wrap.append(f);
  // allow-same-origin only so this page can measure the frame; without allow-scripts nothing inside it can run.
  f.setAttribute("sandbox", "allow-same-origin allow-popups allow-popups-to-escape-sandbox");
  f.srcdoc = `<!doctype html><html><head><meta charset="utf-8"><base href="${BASE}/u/${id}/" target="_blank">` +
    `<style>html{overflow:hidden}html,body{margin:0}body{padding:12px;background:#fff;color:#202124;font:14px/1.5 system-ui,Arial,sans-serif;overflow-wrap:anywhere}img{max-width:100%;height:auto}</style></head><body>${html}</body></html>`;
  let started = false;
  const start = () => {
    const d = f.contentDocument;
    if (started || !d || !d.body || d.URL !== "about:srcdoc" || d.readyState === "loading") return;
    started = true;
    let timer;
    const cw = f.contentWindow;
    // Gmail's print view wraps mail in a block with overflow:hidden, which cuts wide emails off at the frame width and hides
    // them from scrollWidth. Lift it wherever it is hiding sideways overflow (but not on boxes clipped vertically on purpose,
    // like hidden preheader text).
    const unclip = () => {
      for (const e of d.body.querySelectorAll("*")) {
        if (e.clientWidth > 0 && e.scrollWidth > e.clientWidth + 2 && e.scrollHeight <= e.clientHeight + 2 && cw.getComputedStyle(e).overflowX !== "visible") {
          e.style.setProperty("overflow", "visible", "important");
        }
      }
    };
    const fit = () => {
      const w = wrap.clientWidth;
      if (!w) return;
      f.style.transform = "";
      f.style.width = w + "px"; // measure at the available width first
      unclip();
      const sw = Math.max(d.documentElement.scrollWidth, d.body.scrollWidth);
      const scale = sw > w + 1 ? w / sw : 1;
      if (scale < 1) f.style.width = sw + "px"; // wide newsletter: lay out at its own width, then shrink the frame
      const hh = Math.ceil(Math.max(d.documentElement.scrollHeight, d.body.scrollHeight)) + 4; // measured after the width is final
      f.style.height = hh + "px";
      f.style.transformOrigin = "0 0";
      f.style.transform = scale < 1 ? `scale(${scale})` : "";
      wrap.style.height = Math.ceil(hh * scale) + "px";
    };
    const later = () => {
      if (!wrap.isConnected) return liveFits.delete(later);
      clearTimeout(timer);
      timer = setTimeout(fit, 80);
    };
    fit();
    // No ResizeObserver here: it caused "loop completed with undelivered notifications". Re-fit on the events that can change size instead.
    d.addEventListener("load", later, true);  // images/fonts that finish loading later
    d.addEventListener("error", later, true); // broken images collapse
    liveFits.add(later);                      // window resize, see below
    setTimeout(later, 500);
    setTimeout(later, 2500);
  };
  // Show the mail as soon as its text is parsed. The frame's "load" event waits for every image, which can take seconds.
  const early = () => { start(); if (!started && f.isConnected) setTimeout(early, 5); };
  setTimeout(early, 0);
  f.addEventListener("load", start); // fallback
  return wrap;
}

const liveFits = new Set();
window.addEventListener("resize", () => liveFits.forEach(fn => fn()));

function parseThread(html) {
  const doc = new DOMParser().parseFromString(html, "text/html"); // inert: never loads images or runs scripts
  const nodes = [...doc.querySelectorAll(".maincontent .message")];
  if (!nodes.length) return [{ from: "", date: "", text: textOf(doc.body), html: "" }];
  return nodes.map(n => {
    const tds = [...n.querySelector("tr").querySelectorAll("td")].map(t => t.textContent.trim());
    const body = n.querySelector("tbody > tr:last-child table td");
    return { from: tds[0] || "", date: tds.length > 1 ? tds[tds.length - 1] : "", text: body ? textOf(body) : "", html: body ? cleanHtml(body) : "" };
  });
}

const threadKey = (id, m) => `${id}:${m.id}:${m.issued}`; // the time is part of it, so a conversation with a new reply loads again
const threadCache = new Map(); // threadKey -> promise of its messages, so a click joins a load that's already running

function loadThread(id, m) {
  const key = threadKey(id, m);
  if (!threadCache.has(key)) {
    const p = fetchMessages(id, m);
    threadCache.set(key, p);
    p.catch(() => threadCache.delete(key)); // a failed load is retried on the next click
  }
  return threadCache.get(key);
}

async function fetchMessages(id, m) {
  if (!(await ensureFreshBackend())) throw new Error("The extension was updated and is restarting. Reopen it in a moment.");
  const r = await chrome.runtime.sendMessage({ type: "thread", id, mailId: m.id, issued: m.issued });
  // Never parse a reply that isn't message HTML: parseThread(undefined) would render the literal word "undefined".
  if (!r || !r.ok || typeof r.html !== "string") throw new Error((r && r.error) || "Gmail sent back no message content. Reload the extension and try again.");
  if (!r.html.trim()) throw new Error("Gmail returned an empty message. Try Open in Gmail.");
  return parseThread(r.html);
}

// Loads mail text before it's clicked, a few at a time. Gmail doesn't mark mail as read for this, and images stay unloaded until
// the mail is opened, so senders can't tell.
let warmQueue = [], warming = 0;
function warm(list, first) {
  warmQueue = first ? [...list, ...warmQueue] : list;
  while (warming < 3 && warmQueue.length) {
    const { a, m } = warmQueue.shift();
    if (threadCache.has(threadKey(a.id, m))) continue;
    warming++;
    loadThread(a.id, m).catch(() => {}).finally(() => { warming--; warm([], true); });
  }
}

// "Bob Sender <bob@example.com>" -> {name, addr}
const parseFrom = s => {
  s = s == null ? "" : String(s);
  const m = s.match(/^(.*?)\s*<([^>]+)>\s*$/);
  return m ? { name: m[1].replace(/^"|"$/g, "") || m[2], addr: m[2] } : { name: s || "Unknown sender", addr: "" };
};

// Fills `box` with the message(s).
async function showThread(box, id, mail) {
  box.replaceChildren(h("div", { className: "loading", role: "status", textContent: "Loading message…" }));
  try {
    const msgs = await loadThread(id, mail);
    box.replaceChildren(...msgs.map(m => {
      const f = parseFrom(m.from);
      return h("article", { className: "msg" },
        h("div", { className: "msg-head" }, h("b", { className: "cut", textContent: f.name }), h("span", { className: "cut", textContent: f.addr }),
          m.date ? h("time", { textContent: m.date }) : ""),
        m.html ? mailFrame(m.html, id) : h("div", { className: "msg-text", textContent: m.text || "No content to show here. Open it in Gmail." }));
    }));
  } catch (e) {
    box.replaceChildren(h("div", { className: "empty", role: "alert" }, h("b", { textContent: "Couldn't load this message" }), String(e.message || e)));
  }
}
