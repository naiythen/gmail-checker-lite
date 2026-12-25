// Looks at the public GitHub repo for a newer version. Chrome doesn't let an extension loaded from a folder replace its own
// files, so this only finds the update; Settings links to the download. Nothing about you is sent, it's a plain file request.
const UPDATE_URL = "https://raw.githubusercontent.com/naiythen/gmail-checker-lite/main/checker-lite/manifest.json";
const UPDATE_EVERY_MS = 6 * 60 * 60 * 1000;
const UPDATE_RETRY_MS = 30 * 60 * 1000;

function isNewer(a, b) {
  const x = a.split(".").map(Number), y = b.split(".").map(Number);
  for (let i = 0; i < 4; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  return false;
}

// Returns the newer version, or "" when this one is current. Throws only when asked for by hand (force).
async function checkUpdate(force) {
  const { nextUpdateCheck = 0 } = await chrome.storage.local.get("nextUpdateCheck");
  const now = Date.now();
  if (!force && now < nextUpdateCheck && nextUpdateCheck - now <= UPDATE_EVERY_MS) return; // the second test covers a clock set back
  await chrome.storage.local.set({ nextUpdateCheck: now + UPDATE_RETRY_MS });
  try {
    const r = await fetch(UPDATE_URL, { cache: "no-cache", credentials: "omit", signal: AbortSignal.timeout(15000) });
    if (!r.ok) throw new Error("http " + r.status);
    const { version } = JSON.parse(await r.text());
    if (!/^\d+(\.\d+){0,3}$/.test(version)) throw new Error("no version in the reply");
    await chrome.storage.local.set({ latestVersion: version, nextUpdateCheck: now + UPDATE_EVERY_MS });
    return isNewer(version, chrome.runtime.getManifest().version) ? version : "";
  } catch (e) {
    console.warn("update check failed", e);
    if (force) throw new Error("Couldn't reach GitHub. Try again in a moment.");
  }
}
