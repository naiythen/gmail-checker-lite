// A stand-in for mail.google.com with made-up mail. Same feeds and print view as the real one, with a fixed delay per request.
const https = require("https"), http2 = require("http2"), fs = require("fs"), os = require("os"), path = require("path"), { execFileSync } = require("child_process");
const NOW = Date.now(), H = 36e5;
const ACCOUNTS = ["alex.morgan@gmail.com", "alex@riverbend-studio.com", "morgan.family@gmail.com"];
const MAIL = [
  [["Northwind Library", "Two holds are ready for pickup", "Your holds will be kept at the front desk until Saturday."],
   ["Priya Raman", "Saturday carpool", "I can take three people if someone else brings the cooler. Leaving around 8 so we beat the traffic."],
   ["Tomás Ibarra", "Photos from the hike", "Finally got these uploaded. The one at the ridge came out great."],
   ["Registrar's Office", "Spring registration opens Monday at 7:00", "Your registration window is listed in the student portal."],
   ["Community Garden", "Plot renewals for next year", "Reply by the 15th to keep your plot."],
   ["Bike Co-op", "Workshop hours over the break", "We are closed the 24th through the 27th."],
   ["City Water & Power", "Your statement is ready", "The amount and due date are available online."],
   ["Grace Lindqvist", "Dinner on the 3rd?", "We were thinking somewhere near the station. Any preferences?"],
   ["Ana Petrović", "Notes from today", "Short version: we ship the small one first."]],
  [["Dana Whitfield", "Homepage copy, round two", "Changes are in the doc. The second section still feels long to me."],
   ["Print Shop", "Proof ready for approval", "Please check the trim marks before we run the full batch."],
   ["Marcus Oyelaran", "Invoice question", "Did the March one ever go out? I can't find it on my side."],
   ["Studio Calendar", "Room B is free on Thursday", "Your request for 2:00 to 4:00 was accepted."]],
  [["School Office", "Early dismissal on Friday", "Buses leave at 12:30. Lunch will still be served."],
   ["Uncle Ray", "Recipe you asked for", "It is mostly butter. Do not tell your mother."]],
];
MAIL.forEach((box, a) => box.forEach((m, i) => (m.id = (0x19b0000000000000n + BigInt(a * 256 + i)).toString(16), m.t = NOW - (i * 5 + a * 2 + .4) * H)));
const MARKER = "Bring a jacket, it gets cold up there."; // only in the full message, so the benchmark can tell when it is on screen
const gmailDate = t => new Date(t).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric" }) + " at " + new Date(t).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
const esc = s => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");

function feed(a, label) {
  const primary = !label || /personal|inbox|\^i$/.test(label), box = primary ? MAIL[a] : [];
  return `<?xml version="1.0" encoding="UTF-8"?><feed version="0.3" xmlns="http://purl.org/atom/ns#"><title>Gmail - Inbox for ${ACCOUNTS[a]}</title><tagline>New messages in your Gmail Inbox</tagline><fullcount>${box.length}</fullcount><link rel="alternate" href="https://mail.google.com/mail/u/${a}" type="text/html"/><modified>${new Date(NOW).toISOString()}</modified>` +
    box.map(m => `<entry><title>${esc(m[1])}</title><summary>${esc(m[2])}</summary><link rel="alternate" href="https://mail.google.com/mail/u/${a}?account_id=${encodeURIComponent(ACCOUNTS[a])}&amp;message_id=${m.id}&amp;view=conv&amp;extsrc=atom" type="text/html"/><modified>${new Date(m.t).toISOString()}</modified><issued>${new Date(m.t).toISOString()}</issued><id>tag:gmail.google.com,2004:${BigInt("0x" + m.id)}</id><author><name>${esc(m[0])}</name><email>sender${m.id.slice(-3)}@example.com</email></author></entry>`).join("") + "</feed>";
}
function print(a, id) {
  const m = MAIL[a].find(x => x.id === id) || MAIL[a][0];
  return `<!DOCTYPE html><html><head><title>Gmail - ${esc(m[1])}</title></head><body><div class="bodycontainer"><table width="100%"><tr><td><b>${ACCOUNTS[a]}</b></td></tr></table><hr><div class="maincontent"><table width="100%"><tr><td><font size="+1"><b>${esc(m[1])}</b></font><br><font size="-1" color="#777">1 message</font></td></tr></table><hr>` +
    `<table width="100%" cellpadding="0" cellspacing="0" border="0" class="message"><tbody><tr><td><font size="-1"><b>${esc(m[0])} </b>&lt;sender@example.com&gt;</font></td><td align="right"><font size="-1">${gmailDate(m.t)}</font></td></tr><tr><td colspan="2"><font size="-1" class="recipient"><div>To: ${ACCOUNTS[a]}</div></font></td></tr><tr><td colspan="2"><table width="100%" cellpadding="12"><tr><td><div style="overflow: hidden;"><font size="-1"><p>Hi Alex,</p><p>${esc(m[2])}</p><p>${MARKER}</p><p>See you soon,<br>${esc(m[0])}</p></font></div></td></tr></table></td></tr></tbody></table></div></div></body></html>`;
}

// delay: ms per reply. log: every request made to any host, as [ms since start, host, path].
module.exports = async function serve({ delay = 200 } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fake-gmail-"));
  execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2", "-subj", "/CN=mail.google.com", "-keyout", path.join(dir, "k.pem"), "-out", path.join(dir, "c.pem")], { stdio: "ignore", env: { ...process.env, MSYS_NO_PATHCONV: "1" } });
  const log = [], t0 = Date.now();
  const s = http2.createSecureServer({ key: fs.readFileSync(path.join(dir, "k.pem")), cert: fs.readFileSync(path.join(dir, "c.pem")), allowHTTP1: true }, (q, r) => {
    const host = q.headers[":authority"] || q.headers.host || "", url = q.url;
    const entry = { t: Date.now() - t0, host, url, bytes: 0 }; log.push(entry);
    const send = (type, body, status = 200) => setTimeout(() => { entry.bytes = Buffer.byteLength(body); r.writeHead(status, { "content-type": type, "cache-control": "no-store" }); r.end(body); }, delay);
    if (!host.startsWith("mail.google.com")) return send("text/plain", "", 404);
    const a = +(url.match(/\/mail\/u\/(\d+)/) || [])[1];
    if (!(a in ACCOUNTS)) return send("text/html", "", 401);
    if (url.includes("/feed/atom")) return send("application/atom+xml; charset=utf-8", feed(a, decodeURIComponent((url.match(/feed\/atom\/?([^?]*)/) || [])[1] || "")));
    if (url.includes("view=pt")) {
      const th = (url.match(/[?&]th=(\w+)/) || [])[1], dec = (url.match(/permthid=thread-f(?::|%3A)(\d+)/) || [])[1];
      return send("text/html; charset=utf-8", print(a, th || (dec && BigInt(dec).toString(16))));
    }
    send("text/html; charset=utf-8", `<html><head><title>Gmail</title></head><body><script>GM_ID_KEY='abc123';var x=[["bx_vmb","0"],["sx_pits","^smartlabel_personal|^smartlabel_promo"]]</script></body></html>`);
  });
  await new Promise(ok => s.listen(0, "127.0.0.1", ok));
  return { port: s.address().port, log, close: () => { s.close(); fs.rmSync(dir, { recursive: true, force: true }); } };
};
Object.assign(module.exports, { MAIL, MARKER, ACCOUNTS });
