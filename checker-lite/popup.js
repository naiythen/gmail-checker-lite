// ui.js provides: BASE, h, icon, iconBtn, splitEmail, fmt*. reader.js provides: showThread, ...
const $ = id => document.getElementById(id);
let viewing = null;   // {a, m} while reading a message inside the popup
let shownView = null; // key of the message currently built in the reading pane (avoids rebuilding/reloading it on background refreshes)
let listScroll = 0;   // list scroll position, restored after reading a message
let accounts = [];
let selected = "all"; // "all" or an account id
let inSettings = false; // the settings page is open in the right pane
let settings = { notify: "all", readOnOpen: false }; // theme is kept by theme.js
let newVersion = ""; // a newer version on GitHub, if the background check found one
let ready = false;    // true once Gmail has been asked: until then an empty account list means "still looking"
const CAT_DEFS = [["personal", "Primary"], ["promo", "Promotions"], ["social", "Social"], ["updates", "Updates"], ["forums", "Forums"]];
let catData = {};     // account id -> {personal, promo, ...} (undefined = not loaded, null = failed)
const cat = {};       // account id -> selected category key
const curCat = () => cat[selected] || "personal";
// Show the tabs if the background check found mail outside Primary, or it has arrived since. Primary alone doesn't count:
// the plain list already shows that mail, and tabs appearing late would push it down.
const hasCats = id => !!accounts.find(a => a.id === id)?.cats || Object.entries(catData[id] || {}).some(([k, x]) => k !== "personal" && x && (x.unread || x.mails.length));
const open = url => { chrome.tabs.create({ url }); window.close(); };
const inboxUrl = (a, m) => `${BASE}/u/${a.id}/#inbox${m ? "/" + m.id : ""}`;

async function loadCats(id, again) {
  if (id === "all" || (catData[id] !== undefined && !again)) return;
  const r = await chrome.runtime.sendMessage({ type: "categories", id }).catch(() => null);
  if (r && r.ok) { for (const x of Object.values(r.cats)) prune(id, x); catData[id] = r.cats; }
  else catData[id] ??= null; // a failed reload keeps what's on screen
  if (selected === id) render(accounts);
}

// Mail acted on in this popup. Every list that arrives later is filtered too, because a refresh or category load that was
// already in flight when you clicked still contains the mail and would otherwise put it back.
const removed = new Set(); // "accountId:mailId"
function prune(id, x) {
  if (!x || !x.mails) return;
  const n = x.mails.length;
  x.mails = x.mails.filter(m => !removed.has(id + ":" + m.id));
  x.unread = Math.max(0, (x.unread || 0) - (n - x.mails.length));
}

// Apply the removal locally first so the UI never waits on the network.
function optimisticRemove(a, m) {
  removed.add(a.id + ":" + m.id);
  for (const x of Object.values(catData[a.id] || {})) prune(a.id, x);
  prune(a.id, accounts.find(x => x.id === a.id));
}

// "sample", plus the domain when it isn't the usual gmail.com
const nameOf = email => {
  const { local, domain } = splitEmail(email);
  return [local, domain && domain !== "@gmail.com" ? h("small", { textContent: domain }) : ""];
};
const why = a => a.error === "unauthorized" ? "Signed out. Sign in to Gmail for this account, then refresh." : "Couldn't reach Gmail just now. This is the last mail it sent.";

// ---------- accounts ----------
function renderRail() {
  const total = accounts.reduce((s, a) => s + (a.unread || 0), 0);
  const entry = (id, name, count, title, error) => h("button", {
    className: "acct" + (id === "all" ? " all" : "") + (!inSettings && selected === id ? " sel" : ""), type: "button", title, ariaCurrent: String(!inSettings && selected === id), onclick: () => selectAccount(id),
  }, h("span", { className: "name cut" }, ...name), error ? h("span", { className: "err" }, icon("alert", 15)) : "", h("span", { className: "count", textContent: count ? fmtCount(count) : "" }));
  $("settings").classList.toggle("sel", inSettings);
  $("settings").ariaCurrent = String(inSettings);
  $("accts").replaceChildren(entry("all", ["All accounts"], total, "All accounts"),
    ...accounts.map(a => entry(a.id, nameOf(a.email), a.unread, a.error ? `${a.email}: ${why(a)}` : a.email, a.error)));
}

// ---------- category tabs ----------
function renderCats() {
  const box = $("cats");
  box.replaceChildren();
  if (inSettings || viewing || selected === "all" || !hasCats(selected)) return;
  const data = catData[selected];
  for (const [k, label] of CAT_DEFS) {
    const x = data && data[k];
    if (data ? !x || (k === "forums" && !x.unread) : k === "forums") continue;
    box.append(h("button", { className: "cat" + (curCat() === k ? " sel" : ""), type: "button", role: "tab", ariaSelected: String(curCat() === k),
      onclick: () => { cat[selected] = k; listScroll = 0; render(accounts); $("mails").scrollTop = 0; } },
      label, x && x.unread ? h("span", { textContent: fmtCount(x.unread) }) : ""));
  }
}

function selectAccount(id) {
  viewing = null;
  inSettings = false;
  listScroll = 0;
  selected = id;
  chrome.storage.local.set({ selectedAccount: id });
  render(accounts);
  $("mails").scrollTop = 0;
  loadCats(id);
}

// ---------- actions ----------
function collapseRow(row) {
  const done = () => { row.remove(); if (!$("mails").querySelector(".mail") && !viewing) renderMails(); };
  row.style.height = row.offsetHeight + "px";
  row.getBoundingClientRect(); // commit the starting height so the transition runs
  row.classList.add("removing");
  row.addEventListener("transitionend", e => { if (e.propertyName === "height") done(); });
  setTimeout(() => row.isConnected && done(), 380); // fallback if transitionend never fires
}

async function doAction(a, m, action, row) {
  const wasReading = !!viewing;
  optimisticRemove(a, m);
  renderRail(); renderCats();
  if (wasReading) { viewing = null; render(accounts); } // straight back to the list; the row is already gone
  else if (row) collapseRow(row);
  const r = await chrome.runtime.sendMessage({ type: "action", id: a.id, mailId: m.id, action }).catch(err => ({ ok: false, error: String(err) }));
  if (!r.ok) { removed.delete(a.id + ":" + m.id); $("msg").textContent = `${r.error} The list was restored.`; return refresh(false, true); } // roll back by re-syncing with Gmail
  // Feeds only carry the newest 20: fetch the next ones before the list runs dry.
  const { rows, unread } = visible();
  if (rows.length < 8 && unread > rows.length) refresh(false, true);
}

const track = name => { chrome.runtime.sendMessage({ type: "track", name }).catch(() => {}); };

function openMail(a, m) {
  track("mail_open");
  viewing = { a, m, read: settings.readOnOpen };
  if (viewing.read) markRead(a, m);
  render(accounts);
}

// Opening counts as reading: off the unread list right away, while the mail itself stays on screen.
async function markRead(a, m) {
  optimisticRemove(a, m);
  const r = await chrome.runtime.sendMessage({ type: "action", id: a.id, mailId: m.id, action: "read" }).catch(err => ({ ok: false, error: String(err) }));
  if (r.ok) return;
  removed.delete(a.id + ":" + m.id);
  $("msg").textContent = `${r.error} This email is still unread.`;
  if (viewing && viewing.m === m) { viewing.read = false; const b = document.querySelector(".mark-read"); if (b) b.hidden = false; }
  refresh(false, true);
}

const ACTS = [["read", "check", "Mark as read", ""], ["archive", "archive", "Archive", ""], ["delete", "trash", "Delete", "danger"]];

// ---------- rows ----------
function mailRow(a, m, showAccount) {
  m = { ...m, from: m.from || "Unknown sender", title: m.title || "(no subject)", summary: m.summary || "" }; // never show "undefined"
  const row = h("div", { className: "mail" });
  const body = h("button", { className: "body", type: "button", onclick: () => openMail(a, m) },
    h("span", { className: "from cut" }, m.from, showAccount ? h("small", { textContent: splitEmail(a.email).local }) : ""),
    h("span", { className: "time", title: fmtFull(m.issued), textContent: fmtShort(m.issued) }),
    h("span", { className: "text cut" }, h("b", { textContent: m.title }), m.summary));
  const acts = h("div", { className: "acts" },
    iconBtn("external", "Open in Gmail", () => open(inboxUrl(a, m))),
    ...ACTS.map(([action, ic, label, variant]) => iconBtn(ic, label, () => doAction(a, m, action, row), variant)));
  row.addEventListener("pointerenter", () => warm([{ a, m }], true));
  row.append(body, acts);
  return row;
}

const emptyState = (title, text) => h("div", { className: "empty" }, h("b", { textContent: title }), text);

// Reading view: replaces the list in the right pane.
function renderReader(box) {
  const { a, m } = viewing;
  const body = h("div", { className: "reader-body" });
  const act = ([action, ic, label, variant]) => action === "read"
    ? h("button", { className: "btn mark-read", type: "button", hidden: !!viewing.read, onclick: () => doAction(a, m, action) }, "Mark as read")
    : iconBtn(ic, label, () => doAction(a, m, action), variant);
  box.append(
    h("div", { className: "reader-bar" },
      h("button", { className: "btn", type: "button", onclick: () => { viewing = null; render(accounts); } }, icon("back", 16), "Back"),
      h("span", { className: "spacer" }),
      h("button", { className: "btn", type: "button", onclick: () => open(inboxUrl(a, m)) }, "Open in Gmail"),
      ...ACTS.map(act)),
    h("h2", { className: "reader-subject", textContent: m.title }),
    h("div", { className: "reader-meta", textContent: `To ${a.email}` }),
    body);
  showThread(body, a.id, m);
}

// ---------- settings ----------
function saveSetting(k, v) {
  settings[k] = v;
  chrome.storage.local.set({ settings });
}

function renderSettings(box) {
  const row = (title, text, control) => h("label", { className: "setting" }, h("span", {}, h("b", { textContent: title }), h("small", { textContent: text })), control);
  const pick = (value, options, onpick) => {
    const s = h("select", { onchange: () => onpick(s.value) }, ...options.map(([v, label]) => h("option", { value: v, textContent: label })));
    s.value = value;
    return s;
  };
  const read = h("input", { type: "checkbox", checked: settings.readOnOpen, onchange: () => saveSetting("readOnOpen", read.checked) });
  box.append(
    row("Theme", "Colors of this window.", pick(getTheme(), [["system", "Same as system"], ["light", "Light"], ["dark", "Dark"]], setTheme)),
    row("Notifications", "Which new mail shows a notification. The unread count on the icon always updates.", pick(settings.notify, [["all", "All new mail"], ["codes", "Verification codes only"], ["off", "Off"]], v => saveSetting("notify", v))),
    row("Mark as read when opened", "Opening an email here also marks it as read in Gmail and takes it off the list.", read),
    updateRow());
}

// Your version, and how to get the next one. Replaces itself after a check.
const DOWNLOAD_URL = "https://github.com/naiythen/gmail-checker-lite/archive/refs/heads/main.zip";
function updateRow(note) {
  const btn = (label, onclick) => h("button", { className: "btn", type: "button", onclick }, label);
  const version = chrome.runtime.getManifest().version;
  const check = btn("Check now", async () => {
    check.disabled = true;
    check.textContent = "Checking…";
    const r = await chrome.runtime.sendMessage({ type: "update" }).catch(() => null);
    if (r && r.ok) setNewVersion(r.version);
    row.replaceWith(updateRow(!r || !r.ok ? (r && r.error) || "The check didn't finish. Try again." : "You have the latest version."));
  });
  const row = h("div", { className: "setting", id: "updates" },
    h("span", {}, h("b", { textContent: newVersion ? `Version ${newVersion} is available` : `Version ${version}` }),
      h("small", { textContent: newVersion ? `You have ${version}. Download and unzip it, copy the files in its checker-lite folder over the ones in yours, then reload.` : note || "Checks GitHub for a newer version every 6 hours." })),
    h("div", { className: "btns" }, ...(newVersion ? [btn("Download", () => chrome.tabs.create({ url: DOWNLOAD_URL, active: false })), btn("Reload", () => chrome.runtime.reload())] : [check])));
  return row;
}

function setNewVersion(v) {
  newVersion = v || "";
  $("update").hidden = !newVersion;
  $("update").textContent = `Update to ${newVersion}`;
}

function openSettings() {
  viewing = null;
  inSettings = true;
  $("msg").textContent = "";
  render(accounts);
}

function renderHeader(acct) {
  $("title").replaceChildren(...(acct ? [acct.email] : ["All accounts", h("small", { textContent: "newest unread first" })]));
  $("open").onclick = () => open(`${BASE}/u/${acct ? acct.id : 0}/#inbox`);
}

// What the list shows right now: its rows, how many are unread in total, and whether that category is still loading.
function visible() {
  const pool = selected === "all" ? accounts : accounts.filter(a => a.id === selected);
  const inCat = selected !== "all" && hasCats(selected);
  const c = inCat && catData[selected] && catData[selected][curCat()];
  const loading = inCat && !catData[selected] && curCat() !== "personal";
  const rows = loading ? [] : c ? c.mails.map(m => ({ a: pool[0], m })) : pool.flatMap(a => (a.mails || []).map(m => ({ a, m })));
  if (selected === "all") rows.sort((x, y) => y.m.issued - x.m.issued);
  return { pool, rows, loading, inCat, unread: c ? c.unread : pool.reduce((s, a) => s + (a.unread || 0), 0) };
}

function renderMails() {
  const box = $("mails");
  $("open").hidden = !!viewing || inSettings; // the reader has its own "Open in Gmail"
  $("refresh").hidden = inSettings;
  if (inSettings) {
    if (shownView === "settings") return; // a background refresh must not rebuild a control that's in use
    if (shownView === null) listScroll = box.scrollTop;
    shownView = "settings";
    $("title").replaceChildren("Settings");
    box.replaceChildren();
    return renderSettings(box);
  }
  const key = viewing ? viewing.a.id + ":" + viewing.m.id : null;
  if (viewing) {
    if (shownView === key && box.firstChild) return; // same message already on screen: don't rebuild (no flicker, keeps scroll)
    if (shownView === null) listScroll = box.scrollTop; // entering the reader from the list
    box.replaceChildren();
    renderReader(box);
    box.scrollTop = 0; // every newly opened email starts at the top
    shownView = key;
    return;
  }
  const keep = shownView !== null ? listScroll : box.scrollTop; // back from the reader, or a background refresh: keep the position
  shownView = null;
  box.replaceChildren();
  const acct = accounts.find(a => a.id === selected);
  renderHeader(acct);

  if (!accounts.length) return box.append(ready ? emptyState("No Gmail accounts found", "Sign in to Gmail in this browser, then refresh.") : h("div", { className: "loading", role: "status", textContent: "Looking for your Gmail accounts…" }));
  const { pool, rows, loading, inCat, unread } = visible();
  const errs = pool.filter(a => a.error);
  for (const a of errs) box.append(h("div", { className: "notice", role: "status" }, icon("alert", 16), h("span", { textContent: selected === "all" ? `${a.email}: ${why(a)}` : why(a) })));
  if (loading) box.append(h("div", { className: "loading", role: "status", textContent: "Loading…" }));
  else if (!rows.length && unread) box.append(emptyState(`${fmtCount(unread)} older unread`, "Refresh to load the next ones, or open Gmail to see them all."));
  else if (!rows.length && !errs.length) box.append(emptyState("No unread mail", inCat ? `Nothing new in ${CAT_DEFS.find(c => c[0] === curCat())[1]}.` : "New mail shows up here within a minute."));
  for (const { a, m } of rows) box.append(mailRow(a, m, selected === "all"));
  warm(rows.slice(0, 10)); // about one screenful
  box.scrollTop = keep;
}

function render(list) {
  for (const a of list) prune(a.id, a);
  accounts = list;
  if (selected !== "all" && !accounts.some(a => a.id === selected)) selected = "all";
  renderRail();
  renderCats();
  renderMails();
}

async function refresh(redetect, keepMsg) {
  if (!keepMsg) $("msg").textContent = ""; // a failed action's error must survive the re-sync that follows it
  $("refresh").classList.add("spin");
  const r = await chrome.runtime.sendMessage({ type: "refresh", redetect }).catch(err => ({ ok: false, error: String(err) }));
  $("refresh").classList.remove("spin");
  ready = true;
  if (!r.ok) { $("msg").textContent = r.error; return render(accounts); }
  for (const id of Object.keys(catData)) if (id !== String(selected)) delete catData[id]; // the open one stays on screen until its reload arrives
  render(r.accounts);
  loadCats(selected, true);
}

// static chrome
$("refresh").append(icon("refresh", 17));
$("refresh").onclick = () => refresh(true);
$("settings").onclick = $("update").onclick = openSettings;

(async () => {
  ensureFreshBackend(); // after an update, this reloads the extension
  // show cached state instantly, then refresh in the background if it's stale
  const s = await chrome.storage.local.get(["accounts", "state", "selectedAccount", "settings", "latestVersion"]);
  if (s.latestVersion && isNewer(s.latestVersion, chrome.runtime.getManifest().version)) setNewVersion(s.latestVersion);
  const state = s.state || {};
  settings = { ...settings, ...s.settings };
  track("popup_open");
  if (s.selectedAccount !== undefined) selected = s.selectedAccount;
  render((s.accounts || []).map(a => ({ ...state[a.id], ...a })));
  loadCats(selected);
  const newest = Math.max(0, ...Object.values(state).map(x => x.ts || 0));
  if (Date.now() - newest > 5000 || !accounts.length) refresh(false); // always show current Gmail data when the popup opens
})();
