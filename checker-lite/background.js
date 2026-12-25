// Files updated on disk while Chrome still runs the old manifest: the "idle" permission is missing until the extension reloads.
if (!chrome.idle) chrome.runtime.reload();

importScripts("parse.js", "build.js", "codes.js", "analytics.js", "update.js");
try { importScripts("ga-key.js"); } catch { /* a copy without the key simply sends nothing */ }

const BASE = "https://mail.google.com/mail";
const MAX_ACCOUNTS = 20;
const PROBE_BATCH = 5;        // account indexes probed in parallel during detection
const POLL_CONCURRENCY = 3;   // accounts fetched in parallel per poll (the original fired all at once)
const FETCH_TIMEOUT = 15000;
const REDETECT_MS = 30 * 60 * 1000;
const MIN_REDETECT_MS = 5 * 60 * 1000;

const get = async k => (await chrome.storage.local.get(k))[k];
const set = (k, v) => chrome.storage.local.set({ [k]: v });

// Gmail's tabs are separate Atom feeds (same labels the original extension used)
// Verified against the real tabs: Primary is "^sq_ig_i_personal" (inbox + Primary tab). "^smartlabel_personal" is a looser classifier label that misses much of Primary.
const CATS = { personal: "^sq_ig_i_personal", promo: "^smartlabel_promo", social: "^smartlabel_social", updates: "^smartlabel_notification", forums: "^smartlabel_group" };
const catCache = new Map();

// Only fetched when the popup opens an account, never during background polling.
async function fetchCategories(id) {
  const c = catCache.get(id);
  if (c && Date.now() - c.t < 10000) return c.v;
  const keys = Object.keys(CATS);
  const res = await Promise.all(keys.map(k => fetchFeed(id, CATS[k]).catch(() => null)));
  const v = {};
  keys.forEach((k, i) => (v[k] = res[i] && { unread: res[i].unread, mails: res[i].entries }));
  catCache.set(id, { t: Date.now(), v });
  return v;
}

async function fetchFeed(idx, label = "", raw) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), FETCH_TIMEOUT);
  try {
    const r = await fetch(`${BASE}/u/${idx}/feed/atom${label ? "/" + encodeURIComponent(label) : ""}`, { credentials: "include", cache: "no-store", signal: ctl.signal });
    // Signed-out accounts redirect to accounts.google.com, and an index past the last account redirects to u/0 (someone else's mail).
    if (r.status === 401 || !r.url.includes(`/mail/u/${idx}/`)) throw new Error("unauthorized");
    if (!r.ok) throw new Error("http " + r.status);
    const f = parseFeed(await r.text());
    return raw ? f : dropGone(f);
  } finally { clearTimeout(t); }
}

// Mail the user just deleted/archived/marked read. A poll already in flight (or Gmail's feed lagging) can still list it and make it pop back, so hide it for 2 minutes.
const gone = new Map(); // mailId -> time
function dropGone(f) {
  const now = Date.now();
  for (const [k, t] of gone) if (now - t > 120000) gone.delete(k);
  const entries = f.entries.filter(e => !gone.has(e.id));
  return { ...f, entries, unread: Math.max(0, f.unread - (f.entries.length - entries.length)) };
}

async function pool(items, n, fn) {
  const out = []; let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) { const k = i++; out[k] = await fn(items[k]); }
  }));
  return out;
}

// Probe u/0..u/19 in small parallel batches, once. The original probed one at a time and redid this on every refresh.
const sleep = ms => new Promise(r => setTimeout(r, ms));

// One retry for transient failures (timeouts, 429s); "unauthorized" is a real answer and is not retried.
async function probe(id) {
  for (let attempt = 0; ; attempt++) {
    try { return { id, f: await fetchFeed(id) }; }
    catch (e) {
      const err = String(e.message || e);
      if (err === "unauthorized" || attempt) return { id, err };
      await sleep(700);
    }
  }
}

async function detectAccounts() {
  const before = (await get("accounts")) || [];
  const found = [], log = [];
  for (let start = 0; start < MAX_ACCOUNTS; start += PROBE_BATCH) {
    const res = await Promise.all(Array.from({ length: PROBE_BATCH }, (_, k) => probe(start + k)));
    // Nothing answered at all: we're offline (e.g. just woke up). Keep the accounts we know instead of forgetting them.
    if (res.every(r => !r.f && r.err !== "unauthorized")) throw new Error("offline");
    for (const r of res) {
      log.push(`u${r.id}: ${r.f ? (r.f.email ? "ok" : "no email in feed") : r.err}`);
      const old = before.find(a => a.id === r.id);
      const email = r.f ? r.f.email : r.err !== "unauthorized" && old ? old.email : ""; // a timeout doesn't mean the account is gone
      if (email && !found.some(a => a.email === email)) found.push({ id: r.id, email, feed: r.f, old: old && old.email === email ? old : null });
    }
    // only a batch of genuine sign-out answers means "no more accounts"; transient errors keep probing
    if (res.every(r => r.err === "unauthorized")) break;
  }
  // An account "uses tabs" if any non-Primary category feed has unread mail; then badge/notifications follow Primary only.
  await pool(found, POLL_CONCURRENCY, async a => {
    const c = await fetchCategories(a.id);
    const others = ["promo", "social", "updates", "forums"].map(k => c[k]);
    a.cats = others.some(x => x && x.unread) || (others.includes(null) && !!(a.old && a.old.cats)); // a failed lookup keeps the last answer
  });
  await set("probeLog", log);
  await set("accounts", found.map(({ id, email, cats }) => ({ id, email, cats })));
  await set("lastDetect", Date.now());
  return found;
}

async function updateBadge(state) {
  const total = Object.values(state).reduce((s, a) => s + (a.unread || 0), 0);
  const signedOut = !Object.keys(state).length;
  await chrome.action.setBadgeBackgroundColor({ color: signedOut ? "#888" : "#d93025" });
  await chrome.action.setBadgeText({ text: signedOut ? "?" : total ? (total > 999 ? "999+" : String(total)) : "" });
}

// "state" is read, changed and written back from polls and from several actions at once: one at a time, or updates get lost.
let stateLock = Promise.resolve();
const withState = fn => (stateLock = stateLock.catch(() => {}).then(fn));

// ---- notifications: ONE native Windows notification, with a "Copy code" button for verification emails ----
const session = chrome.storage.session;
const MAX_CODE_FETCHES = 12; // full-message fetches per check
const SURE = 85;             // a code scoring this in the subject or snippet is taken without reading the whole message
const CODE_FRESH_MS = 15 * 60 * 1000;
const isRecent = e => Date.now() - e.issued < CODE_FRESH_MS;

async function copyText(text) {
  if (!(await chrome.offscreen.hasDocument())) {
    await chrome.offscreen.createDocument({ url: "offscreen.html", reasons: ["CLIPBOARD"], justification: "Copy verification codes from notifications" });
  }
  const r = await chrome.runtime.sendMessage({ target: "offscreen", type: "copy", text });
  return !!(r && r.ok);
}

// Look in the subject and snippet first. Unless that is clear-cut, read the whole message: many mails say what they are only
// further down, and a snippet can stop halfway through a code. Codes older than 15 minutes are never shown, so old mail is skipped.
async function attachCodes(items) {
  const unsure = [];
  for (const it of items) {
    if (!isRecent(it.e)) continue;
    const hit = findCode(it.e.title, it.e.summary);
    it.code = hit ? hit.code : null;
    if (!hit || hit.score < SURE || hit.atEnd) unsure.push(it);
  }
  const likely = it => (it.code || looksLikeCodeEmail(it.e.title, it.e.summary) ? 1 : 0);
  unsure.sort((a, b) => likely(b) - likely(a) || b.e.issued - a.e.issued);
  await pool(unsure.slice(0, MAX_CODE_FETCHES), POLL_CONCURRENCY, async it => {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const html = await cachedThread(it.acct.id, it.e.id, it.e.issued);
        const hit = findCode(it.e.title, htmlToText(newestMessage(html)));
        if (hit) it.code = hit.code;
        return;
      } catch (err) { console.warn("code lookup failed", err); await sleep(1000); }
    }
  });
}

const inboxUrl = (acctId, mailId) => `${BASE}/u/${acctId}/#inbox${mailId ? "/" + mailId : ""}`;
const shortFrom = s => String(s || "").replace(/[<(].*$/, "").trim().slice(0, 18);

const NOTIF = "mail"; // one fixed id: new mail merges into the notification that's still open instead of stacking
const AWAY_SECONDS = 300;
chrome.idle.setDetectionInterval(AWAY_SECONDS);

const sameMail = (a, b) => a.acct.id === b.acct.id && a.e.id === b.e.id;

// False once the mail was read, archived or deleted anywhere. Feeds list only the newest 20, so an older mail that isn't listed may still be unread.
function stillUnread({ acct, e, listed }, state) {
  if (gone.has(e.id)) return false;
  if (listed) return !inbox[acct.id] || inbox[acct.id].has(e.id); // found outside Primary: go by the whole-inbox feed
  const st = state[acct.id];
  if (!st || st.error || st.email !== acct.email || st.mails.some(m => m.id === e.id)) return true;
  return st.unread > st.mails.length && e.issued <= Math.min(...st.mails.map(m => m.issued));
}

// Unread mail ids in the whole inbox as of the last check, for accounts whose notifications follow Primary only.
const inbox = {};

const notifyMode = async () => ((await get("settings")) || {}).notify || "all"; // all, codes or off

async function queueMail(groups) {
  const { pending = [] } = await session.get("pending");
  let fresh = groups.flatMap(({ acct, entries, listed }) => entries.map(e => ({ acct: { id: acct.id, email: acct.email }, e, ...(listed && { listed }) }))).filter(n => !pending.some(p => sameMail(p, n)));
  await attachCodes(fresh);
  fresh = fresh.filter(x => !x.listed || x.code); // Updates, Promotions and so on stay quiet unless there's a code in the mail
  await session.set({ pending: [...fresh, ...pending].slice(0, 200) });
  return fresh;
}

// While the screen is locked or nobody is at the computer, mail is only queued. Windows would otherwise save up one pop-up per
// check and play them back one by one at login. It all goes out as one notification when you're back.
async function flushMail(state) {
  const { pending = [], notifMeta = {} } = await session.get(["pending", "notifMeta"]);
  if (!pending.length) return;
  const freshCode = x => x.code && isRecent(x.e);
  const mode = await notifyMode();
  if (mode === "off") return session.set({ pending: [] }); // dropped, so turning notifications back on doesn't replay them
  const wanted = x => mode === "all" || freshCode(x);
  const presence = await chrome.idle.queryState(AWAY_SECONDS);
  if (presence === "locked" || (presence === "idle" && !pending.some(freshCode))) return; // a code you're waiting for still shows
  await session.set({ pending: [] });
  const fresh = pending.filter(x => wanted(x) && stillUnread(x, state));
  if (!fresh.length) return;
  const prev = ((notifMeta[NOTIF] && notifMeta[NOTIF].items) || []).filter(p => wanted(p) && stillUnread(p, state) && !fresh.some(n => sameMail(p, n)));
  const all = [...fresh, ...prev].sort((a, b) => b.e.issued - a.e.issued);
  const withCode = all.filter(freshCode);
  const first = all[0];

  const opts = { iconUrl: "icons/icon_128.png", priority: 1, requireInteraction: withCode.length > 0 }; // codes stay up until you act
  const actions = []; // what each button does, remembered by notification id
  if (all.length === 1) {
    opts.type = "basic";
    opts.title = first.e.from || first.acct.email;
    opts.message = withCode.length ? `Code ${first.code}\n${first.e.title}` : first.e.title || "(no subject)";
    opts.contextMessage = first.acct.email;
  } else {
    opts.type = "list";
    opts.title = `${all.length} new emails`;
    opts.message = `${all.length} new emails`;
    opts.items = all.slice(0, 5).map(x => ({ title: (freshCode(x) ? `${x.code}  ` : "") + (x.e.from || "Unknown"), message: x.e.title || "(no subject)" }));
    opts.contextMessage = all.length > 5 ? `+${all.length - 5} more in Gmail` : new Set(all.map(x => x.acct.email)).size > 1 ? "From several accounts" : first.acct.email;
  }
  // Windows shows at most two buttons: first a Copy (if there's a code) or Open, then Delete (moves to Trash).
  const openUrl = inboxUrl(first.acct.id, all.length === 1 ? first.e.id : "");
  if (withCode.length) actions.push({ type: "copy", text: withCode[0].code, title: all.length > 1 ? `Copy ${withCode[0].code} (${shortFrom(withCode[0].e.from)})` : `Copy ${withCode[0].code}` });
  else actions.push({ type: "open", url: openUrl, title: all.length === 1 ? "Open email" : "Open Gmail" });
  actions.push({ type: "delete", items: all.map(x => ({ id: x.acct.id, mailId: x.e.id })), title: all.length > 1 ? `Delete all ${all.length}` : "Delete" });
  opts.buttons = actions.map(a => ({ title: a.title }));

  await chrome.notifications.create(NOTIF, opts);
  track("notification_shown", { kind: withCode.length ? "code" : "mail" });
  // Saved after create(): replacing an open notification can fire onClosed for the old one, which drops the saved entry.
  await session.set({ notifMeta: { [NOTIF]: { actions, items: all, openUrl } } });
}

// Clears a "Deleted" / "Copied" confirmation, unless new mail has taken over the notification since.
const tidyNotif = (id, ms) => setTimeout(async () => {
  const { notifMeta = {} } = await session.get("notifMeta");
  if (!notifMeta[id]) chrome.notifications.clear(id);
}, ms);

async function onNotifButton(id, index) {
  const { notifMeta = {} } = await session.get("notifMeta");
  const a = notifMeta[id] && notifMeta[id].actions[index];
  if (!a) return;
  if (a.type === "open") { chrome.tabs.create({ url: a.url }); chrome.notifications.clear(id); return; }
  delete notifMeta[id]; await session.set({ notifMeta }); // handled: later mail must not merge with these
  if (a.type === "delete") {
    const res = await pool(a.items, POLL_CONCURRENCY, i => doAction({ id: i.id, mailId: i.mailId, action: "delete" }).then(() => true, () => false));
    const n = res.filter(Boolean).length;
    const bad = res.length - n;
    chrome.notifications.update(id, { type: "basic", title: bad ? `Deleted ${n}, ${bad} failed` : n > 1 ? `Deleted ${n} emails` : "Deleted", message: bad ? "Open Gmail to finish the rest." : "Moved to Trash.", buttons: [], requireInteraction: false });
    tidyNotif(id, bad ? 6000 : 3000);
    return;
  }
  let ok = false;
  try { ok = await copyText(a.text); } catch (err) { console.warn("copy failed", err); }
  if (ok) track("code_copied");
  // Confirm in place, then tidy up.
  chrome.notifications.update(id, ok
    ? { type: "basic", title: `Copied ${a.text}`, message: "Paste it where you need it.", buttons: [], requireInteraction: false }
    : { title: "Couldn't copy", message: `Your code is ${a.text}`, buttons: [] });
  tidyNotif(id, ok ? 3500 : 8000);
}
chrome.notifications.onButtonClicked.addListener(onNotifButton);

chrome.notifications.onClicked.addListener(async id => {
  const { notifMeta = {} } = await session.get("notifMeta");
  if (notifMeta[id]) chrome.tabs.create({ url: notifMeta[id].openUrl });
  chrome.notifications.clear(id);
});

chrome.notifications.onClosed.addListener(async id => {
  const { notifMeta = {} } = await session.get("notifMeta");
  if (notifMeta[id]) { delete notifMeta[id]; await session.set({ notifMeta }); }
});

async function run(force) {
  let accounts = (await get("accounts")) || [];
  const stale = Date.now() - ((await get("lastDetect")) || 0);
  const flagged = (await get("needDetect")) && stale > MIN_REDETECT_MS; // rate-limited so signed-out accounts can't cause a probe storm
  const seen = (await get("seen2")) || {}; // "seen2": new key so the Primary-label change seeds silently instead of notifying for old mail
  const floor = (await get("floor")) || {}; // per account: mail at or below this time is old, even if it was never listed before
  const codeSeen = (await get("codeSeen")) || {}; // per account: mail outside Primary already checked for a code
  const prefetched = {};
  if (force || flagged || accounts.some(a => a.cats === undefined) || // older saved accounts: re-detect once to learn tab usage
      stale > (accounts.length ? REDETECT_MS : MIN_REDETECT_MS)) {
    try {
      const found = await detectAccounts();
      for (const a of found) {
        if (a.feed) prefetched[a.id] = a.feed; // reuse the probe's feed, no second fetch
        // This slot now holds another account, or follows another feed: start over silently instead of announcing its whole inbox.
        const old = accounts.find(x => x.id === a.id);
        if (old && (old.email !== a.email || (old.cats !== undefined && old.cats !== a.cats))) { delete seen[a.id]; delete floor[a.id]; delete codeSeen[a.id]; }
      }
      accounts = (await get("accounts")) || [];
      await set("needDetect", false);
    } catch (e) { console.warn("account detection failed, keeping the known accounts", e); }
  }

  const last = (await get("state")) || {};
  const state = {};
  const batch = []; // new mail from every account this poll, notified together below
  let unauthorized = false, reached = false;
  await pool(accounts, POLL_CONCURRENCY, async acct => {
    try {
      const f = (!acct.cats && prefetched[acct.id]) || (await fetchFeed(acct.id, acct.cats ? CATS.personal : ""));
      reached = true;
      state[acct.id] = { email: acct.email, unread: f.unread, mails: f.entries, ts: Date.now() };
      const known = new Set(seen[acct.id] || []);
      // The feed holds the newest 20. When one is read or deleted, an older mail moves up into the list: unseen, but not new.
      const oldest = f.unread > f.entries.length && f.entries.length ? Math.min(...f.entries.map(e => e.issued)) : 0;
      const from = floor[acct.id] ?? oldest;
      const fresh = f.entries.filter(e => !known.has(e.id) && e.issued > from);
      if (seen[acct.id] && fresh.length) batch.push({ acct, entries: fresh }); // first run only seeds, no notification flood
      floor[acct.id] = Math.max(from, oldest);
      seen[acct.id] = [...new Set([...f.entries.map(e => e.id), ...known])].slice(0, 300);
      if (acct.cats) { // codes often land in Updates or Promotions, which Primary doesn't list
        const all = prefetched[acct.id] || (await fetchFeed(acct.id).catch(() => null));
        if (all) {
          inbox[acct.id] = new Set(all.entries.map(e => e.id));
          const checked = codeSeen[acct.id] || [];
          const other = all.entries.filter(e => isRecent(e) && !known.has(e.id) && !f.entries.some(x => x.id === e.id) && !checked.includes(e.id));
          if (known.size && other.length) batch.push({ acct, entries: other, listed: true });
          codeSeen[acct.id] = [...other.map(e => e.id), ...checked].slice(0, 100);
        } else delete inbox[acct.id];
      }
    } catch (e) {
      const error = String(e.message || e);
      const old = last[acct.id];
      if (error === "unauthorized") unauthorized = true;
      // signed out: nothing to show. Anything else is a hiccup: keep the last known mail and count.
      const keep = error !== "unauthorized" && old && old.email === acct.email ? old : { unread: 0, mails: [] };
      state[acct.id] = { ...keep, email: acct.email, error, ts: Date.now() };
    }
  });
  if (unauthorized) await set("needDetect", true);
  await withState(async () => {
    // feeds fetched before a delete was clicked still list that mail; filter again now, just before saving
    for (const st of Object.values(state)) { const f = dropGone({ entries: st.mails, unread: st.unread }); st.mails = f.entries; st.unread = f.unread; }
    await set("state", state);
    await updateBadge(state);
  });
  if (batch.length && (await notifyMode()) !== "off") {
    // A code found outside Primary counts as announced, in case Gmail moves that mail to Primary later.
    for (const x of await queueMail(batch)) if (x.listed) seen[x.acct.id].unshift(x.e.id);
  }
  await set("seen2", seen); // after queueing, so mail isn't marked as announced if the worker dies in between
  await set("floor", floor);
  await set("codeSeen", codeSeen);
  if (reached) await flushMail(state);
}

let polling = null;
function poll(force) {
  if (polling) return force ? polling.then(() => poll(true)) : polling;
  return (polling = run(force).catch(e => console.warn("poll failed", e)).finally(() => (polling = null)));
}

// ---- actions (mark read / archive / delete / star), ported from the original's /s/ endpoint calls ----
const CODES = { read: 3, archive: 1, spam: 7, star: 5, delete: 9 };
const ikCache = new Map();

// Several actions on one account share a single lookup ("Delete all" would otherwise open a Gmail tab per email).
const lookups = new Map();
function once(key, fn) {
  if (!lookups.has(key)) lookups.set(key, fn().finally(() => lookups.delete(key)));
  return lookups.get(key);
}

async function getIK(id) {
  const c = ikCache.get(id);
  if (c && Date.now() - c.t < 5 * 60 * 1000) return c.ik;
  // Primary source (same as the original's getGmailIKFromGmailView): GM_ID_KEY in the main Gmail page. The old /s/ page no longer carries it.
  try {
    const r = await fetch(`${BASE}/u/${id}/`, { credentials: "include" });
    if (r.ok) {
      const t = await r.text();
      const m = t.match(/GM_ID_KEY\s*=\s*'([^']*)'/) || t.match(/GM_ID_KEY\s*=\s*"([^"]*)"/);
      if (m && m[1] && m[1] !== "null") { ikCache.set(id, { ik: m[1], t: Date.now() }); return m[1]; }
    }
  } catch (e) { console.warn("main-page ik failed", e); }
  let url = `${BASE}/u/${id}/s/`; // fallback
  for (let i = 0; i < 4; i++) {
    const r = await fetch(url, { credentials: "include" });
    if (!r.ok) break;
    const t = await r.text();
    const m = t.match(/ID_KEY\s*=\s*['"]([^'"]*)['"]/);
    if (m) { ikCache.set(id, { ik: m[1], t: Date.now() }); return m[1]; }
    const rf = t.match(/<meta[^>]+http-equiv=["']refresh["'][^>]+content=["'][^"']*url=([^"']*)["']/i);
    if (!rf) break;
    url = new URL(dec(rf[1]), url).href;
  }
  throw new Error("could not get Gmail ik");
}

// Actions on the same mail run one after another. Opening a mail can mark it read just before you delete it, and the delete
// would otherwise take the mail leaving the unread feeds as its own success.
const mailLocks = new Map();
function doAction(a) {
  const key = a.id + ":" + a.mailId;
  const p = (mailLocks.get(key) || Promise.resolve()).catch(() => {}).then(() => doActionNext(a));
  mailLocks.set(key, p);
  const done = () => { if (mailLocks.get(key) === p) mailLocks.delete(key); };
  p.then(done, done);
  return p;
}

async function doActionNext(a) {
  if (a.action === "star") return doActionNow(a);
  gone.set(a.mailId, Date.now());
  try { await doActionNow(a); track("mail_action", { action: a.action, ok: "yes" }); }
  catch (e) {
    gone.delete(a.mailId);
    track("mail_action", { action: a.action, ok: "no" });
    const last = (await get("lastAction")) || {};
    if (last.mailId !== a.mailId || last.ok !== false) await set("lastAction", { t: Date.now(), action: a.action, mailId: a.mailId, ok: false, log: [String(e.message || e)] }); // failed before any request was sent
    throw e;
  }
}

// Gmail's action token, from its cookie. Only Gmail's own page script sets it, so if it's missing, open the account in a background
// tab until the cookie appears, then close the tab.
async function getAT(id) {
  // trailing slash matters: Gmail sets the cookie on path "/mail/u/N/", which a URL ending in "/mail/u/N" does not match
  const read = () => chrome.cookies.get({ name: "GMAIL_AT", url: `${BASE}/u/${id}/` });
  let c = await read();
  if (c) return c.value;
  const tab = await chrome.tabs.create({ url: `${BASE}/u/${id}/`, active: false });
  try {
    for (let i = 0; i < 40 && !c; i++) { await sleep(500); c = await read(); }
  } finally { chrome.tabs.remove(tab.id).catch(() => {}); }
  if (c) return c.value;
  throw new Error("Gmail didn't authorize this. Open Gmail for this account once, then try again.");
}

async function doActionNow({ id, mailId, action }) {
  const code = CODES[action];
  if (!code) throw new Error("unknown action " + action);
  const at = await once("at" + id, () => getAT(id));
  const ik = await once("ik" + id, () => getIK(id));
  const act = { read: "rd", archive: "arc", delete: "tr", spam: "sp" }[action];
  const form = o => { const f = new FormData(); for (const k in o) f.append(k, o[k]); return f; };
  // Gmail answers 200 even when it ignores a request, so each endpoint is tried in turn until the mail has really left the feeds.
  const tries = [
    ["s", () => fetch(`${BASE}/u/${id}/s/?v=or&ik=${ik}&at=${at}&subui=chrome&hl=en&ts=${Date.now()}`, { method: "POST", credentials: "include", body: form({ s_jr: JSON.stringify([null, [
      [null, null, null, [null, code, mailId, mailId, "l:all", [], [], null]],
      [null, null, null, null, null, null, [null, true, false]],
      [null, null, null, null, null, null, [null, true, false]],
    ], 2, null, null, null, ik]) }) })],
    ["ui2", () => fetch(`${BASE}/u/${id}/?ibxr=0&ui=2&ik=${ik}&at=${at}&act=${act}`, { method: "POST", credentials: "include", body: form({ t: mailId }) })],
    ["h", () => fetch(`${BASE}/u/${id}/h/${Math.ceil(1e6 * Math.random())}/?&at=${at}&t=${mailId}&act=${act}`, { credentials: "include" })],
  ];
  // Which feeds list this mail now? Success means it has left exactly those. A feed that fails to load proves nothing, so it counts as still listed.
  const lists = l => fetchFeed(id, l, true).then(f => f.entries.some(e => e.id === mailId));
  let where = [];
  if (action !== "star") {
    const labels = ["", ...Object.values(CATS)];
    const res = await Promise.allSettled(labels.map(lists));
    if (res.every(r => r.status === "rejected")) throw new Error("Couldn't reach Gmail for this account.");
    where = labels.filter((_, i) => res[i].value);
  }
  const listed = async () => (await Promise.all(where.map(l => lists(l).catch(() => true)))).some(Boolean);
  const log = [];
  let ok = false;
  // Mail that's already read is in no unread feed, so nothing here can confirm the action. Use the endpoint that was last seen
  // to work for this action; if none was yet, send all of them (repeating one does no harm).
  const blind = action !== "star" && !where.length;
  const ways = (await get("ways")) || {};
  const known = tries.filter(t => t[0] === ways[action]);
  for (const [name, send] of action === "star" ? tries.slice(0, 1) : blind && known.length ? known : tries) {
    try {
      const r = await send();
      const text = await r.text();
      log.push(`${name} ${r.status} ${text.length}b`);
      if (/spreauth/.test(text) && text.length < 300) { log.push("spreauth"); continue; }
      if (!r.ok) continue;
    } catch (e) { log.push(`${name} ${e.message}`); continue; }
    if (action === "star") { ok = true; break; }
    if (blind) { ok = true; log.push("unconfirmed"); continue; }
    if (!(await listed()) || (await sleep(1200), !(await listed()))) { ok = true; log.push("verified"); await set("ways", { ...ways, [action]: name }); break; }
    log.push("still listed");
  }
  catCache.delete(id);
  await set("lastAction", { t: Date.now(), action, mailId, ok, log }); // diagnostics; no tokens
  if (!ok) throw new Error(log.includes("spreauth") ? "Gmail wants you to sign in again: open Gmail for this account once." : "Gmail didn't accept that. Open the email in Gmail to finish.");

  if (action !== "star") await withState(async () => { // optimistic local update, the next poll confirms it
    const state = (await get("state")) || {};
    const a = state[id];
    if (!a) return;
    const before = a.mails.length;
    a.mails = a.mails.filter(m => m.id !== mailId);
    if (a.mails.length < before) a.unread = Math.max(0, a.unread - 1);
    await set("state", state);
    await updateBadge(state);
  });
}

// Full message text for the in-popup reader (Gmail's print view, parsed by the popup's DOMParser; images never load).
async function fetchThread(id, mailId) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 20000);
  try {
    const r = await fetch(`${BASE}/u/${id}/?ui=2&view=pt&search=all&th=${encodeURIComponent(mailId)}`, { credentials: "include", signal: ctl.signal });
    if (!r.ok || !r.url.includes("/mail/u/")) throw new Error("could not load message (http " + r.status + ")");
    return (await r.text()).slice(0, 2000000);
  } finally { clearTimeout(t); }
}

// Recently loaded mail, kept in memory until Chrome closes so reopening the popup shows it instantly. The time is part of the
// key, so a conversation with a new reply is fetched again.
const MAX_THREADS = 40, MAX_THREAD_CHARS = 200000;
let threadLock = Promise.resolve();
async function cachedThread(id, mailId, issued) {
  const key = `thread:${id}:${mailId}:${issued}`;
  const hit = (await session.get(key))[key];
  if (hit) return hit;
  const html = await fetchThread(id, mailId);
  if (html.includes("maincontent") && html.length <= MAX_THREAD_CHARS) {
    threadLock = threadLock.then(async () => {
      const { threadKeys = [] } = await session.get("threadKeys");
      const keys = [key, ...threadKeys.filter(k => k !== key)];
      const old = keys.splice(MAX_THREADS);
      if (old.length) await session.remove(old);
      await session.set({ [key]: html, threadKeys: keys });
    }).catch(e => console.warn("mail not cached", e));
  }
  return html;
}

// ---- wiring ----
chrome.alarms.get("poll").then(a => { if (!a) chrome.alarms.create("poll", { periodInMinutes: 1 }); });
chrome.runtime.onInstalled.addListener(() => poll(true));
chrome.runtime.onStartup.addListener(() => poll(true));
chrome.idle.onStateChanged.addListener(s => { if (s === "active") poll(); }); // back at the computer: check now, then show what was held
chrome.alarms.onAlarm.addListener(a => { if (a.name === "poll") { poll(); checkUpdate(); } });

chrome.runtime.onMessage.addListener((msg, _s, send) => {
  (async () => {
    if (msg.type === "hello") return send({ ok: true, build: BUILD });
    if (msg.type === "track") { track(msg.name); return send({ ok: true }); }
    if (msg.type === "update") return send({ ok: true, version: await checkUpdate(true) });
    if (msg.type === "thread") return send({ ok: true, html: await cachedThread(msg.id, msg.mailId, msg.issued) });
    if (msg.type === "categories") return send({ ok: true, cats: await fetchCategories(msg.id) });
    if (msg.type === "refresh") { catCache.clear(); await poll(!!msg.redetect); }
    if (msg.type === "action") await doAction(msg);
    const accounts = (await get("accounts")) || [];
    const state = (await get("state")) || {};
    send({ ok: true, accounts: accounts.map(a => ({ ...state[a.id], ...a })) });
  })().catch(e => send({ ok: false, error: String(e.message || e) }));
  return true;
});
