// Anonymous usage counts for Google Analytics, always on. Extensions can't load Google's
// tag script, so events go straight to its Measurement Protocol. The ID and secret are in ga-key.js. They're public, and can only be used to add events.
// Only the events and values listed here can ever be sent: nothing from an email, an address or an account.
const GA_EVENTS = {
  popup_open: {},
  mail_open: {},
  mail_action: { action: ["read", "archive", "delete"], ok: ["yes", "no"] },
  notification_shown: { kind: ["code", "mail"] },
  code_copied: {},
};
const GA_SESSION_MS = 30 * 60 * 1000;

let gaQueue = Promise.resolve(); // one at a time, so two events can't each make up their own id
function track(name, params = {}) {
  return (gaQueue = gaQueue.then(() => sendEvent(name, params)).catch(e => console.warn("analytics failed", e)));
}

async function sendEvent(name, params) {
  const key = globalThis.GA_KEY || {};
  if (!Object.hasOwn(GA_EVENTS, name) || !key.id || !key.secret) return;
  const { gaClient } = await chrome.storage.local.get("gaClient");
  const client = gaClient || crypto.randomUUID(); // random, says nothing about who this is
  if (!gaClient) await chrome.storage.local.set({ gaClient: client });

  const now = Date.now();
  let { gaSession: s } = await chrome.storage.session.get("gaSession");
  if (!s || now - s.last > GA_SESSION_MS) s = { id: String(now), last: now - 100 };
  const values = { session_id: s.id, engagement_time_msec: Math.max(100, now - s.last), app_version: chrome.runtime.getManifest().version };
  await chrome.storage.session.set({ gaSession: { id: s.id, last: now } });
  for (const [k, allowed] of Object.entries(GA_EVENTS[name])) if (allowed.includes(params[k])) values[k] = params[k];

  // no-cors: the reply isn't needed, and this way no extra site permission is either
  await fetch(`https://www.google-analytics.com/mp/collect?measurement_id=${encodeURIComponent(key.id)}&api_secret=${encodeURIComponent(key.secret)}`, {
    method: "POST", mode: "no-cors", credentials: "omit", body: JSON.stringify({ client_id: client, events: [{ name, params: values }] }),
  });
}
