// A service worker can't touch the clipboard; this hidden page can. It only ever handles "copy" from this extension.
chrome.runtime.onMessage.addListener((m, sender, send) => {
  if (sender.id !== chrome.runtime.id || m.target !== "offscreen" || m.type !== "copy") return;
  const t = document.createElement("textarea");
  t.value = String(m.text);
  document.body.append(t);
  t.select();
  let ok = false;
  try { ok = document.execCommand("copy"); } catch { /* falls through to ok=false */ }
  t.remove();
  send({ ok });
});
