// Verification-code detection that works on any sender: it never looks at the domain, only at the text.
// A number only counts if it sits next to wording like "code", "verification", "OTP", "PIN"... so order numbers, prices,
// years and phone numbers are ignored.

const KEY = "(?:verification|verify|confirm(?:ation)?|security|authentication|authenticat\\w*|one[- ]?time|passcode|pass code|login|log[- ]?in|sign[- ]?in|otp|2fa|two[- ]factor|code|pin|c[oó]digo|code de|best[äa]tigungs?|verifizierungs?|codice|kod)";
const KEY_RE = new RegExp(KEY, "i");

// 4-8 digits, or 3-4 + 3-4 split by a space/hyphen ("123 456"), optionally Google-style "G-123456"; or 6-8 UPPERCASE letters+digits.
const NUM_RE = /(?<![\w@.#$€£¥%/-])(?:G-)?(\d{3,4}[ -]\d{3,4}|\d{4,8})(?![\w@%/]|-\d|\.\d)/g;
const ALNUM_RE = /(?<![\w@.#$/-])(?=[A-Z0-9]{6,8}(?![\w@/-]))(?=[A-Z0-9]*\d)(?=[A-Z0-9]*[A-Z])([A-Z0-9]{6,8})/g;

// Wording that means "prove it's you" (a bare "code" isn't enough: coupons say "code" too).
const VERIFY_RE = /verification|verify|confirm|security|authentication|authenticat|one[- ]?time|passcode|pass code|login|log[- ]?in|sign[- ]?in|otp|2fa|two[- ]factor|\bpin\b|c[oó]digo de|code de|best[äa]tigungs?code|verifizierungs?code|codice di/i;
const PROMO_RE = /coupon|promo|discount|% off|\boff\b|checkout|sale\b|save \d|free shipping|deal/i;

function extractCode(subject, body) {
  subject = subject || ""; body = body || "";
  const hay = subject + "\n" + body;
  if (!KEY_RE.test(hay)) return null;
  const verifyish = VERIFY_RE.test(hay);
  if (!verifyish && PROMO_RE.test(hay)) return null; // a coupon email, not a verification one

  const keys = [];
  for (const m of hay.matchAll(new RegExp(KEY, "gi"))) keys.push({ s: m.index, e: m.index + m[0].length, strong: /code|otp|passcode|pass code|pin|c[oó]digo|codice|kod/i.test(m[0]) });
  if (!keys.length) return null;

  const cands = [];
  const consider = (raw, idx, len, alnum) => {
    const digits = raw.replace(/[ -]/g, "");
    let best = Infinity, strong = false;
    for (const k of keys) {
      const d = idx >= k.e ? idx - k.e : k.s >= idx + len ? k.s - (idx + len) : 0;
      if (d < best) { best = d; strong = k.strong; }
    }
    if (best > 90) return; // too far from any "code"-like wording
    let score = 100 - best + (strong ? 15 : 0);
    if (!alnum) {
      if (digits.length === 6) score += 25; else if (digits.length === 4 || digits.length === 8) score += 8;
      if (digits.length === 4 && /^(19|20)\d\d$/.test(digits) && best > 25) score -= 60; // a year, not a code
      if (/^0+$/.test(digits)) score -= 80;
    } else score += 10;
    const before = hay.slice(Math.max(0, idx - 3), idx), after = hay.slice(idx + len, idx + len + 3);
    if (/(^|\n)\s*$/.test(before) && /^\s*($|\n)/.test(after)) score += 15; // sits on its own line, like a big code in the middle of an email
    if (idx < subject.length) score += 10;                                  // in the subject line
    cands.push({ digits, score });
  };

  for (const m of hay.matchAll(NUM_RE)) consider(m[1], m.index + (m[0].length - m[1].length), m[1].length, false);
  if (verifyish) for (const m of hay.matchAll(ALNUM_RE)) consider(m[1], m.index, m[1].length, true); // letter+digit codes need real verification wording
  if (!cands.length) return null;
  cands.sort((a, b) => b.score - a.score);
  return cands[0].score >= 45 ? cands[0].digits : null;
}

// Cheap test used to decide whether it's worth fetching the full message when the snippet has no code.
const looksLikeCodeEmail = (subject, snippet) => new RegExp("(?:verification|verify|one[- ]?time|passcode|security code|login code|sign[- ]?in code|log[- ]?in code|otp|2fa|two[- ]factor|confirm(?:ation)? code|code)", "i").test((subject || "") + " " + (snippet || ""));

const decEnt = s => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;|&#39;/g, "'").replace(/&nbsp;/g, " ")
  .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&amp;/g, "&");

// Message HTML -> plain text without a DOM (the service worker has none).
function htmlToText(html) {
  return decEnt(String(html)
    .replace(/<(script|style|head)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>|<\/(p|div|tr|li|h\d|table)>/gi, "\n")
    .replace(/<\/td>/gi, " ")
    .replace(/<[^>]+>/g, " "))
    .replace(/[ \t ]+/g, " ").replace(/ ?\n ?/g, "\n").replace(/\n{2,}/g, "\n").trim();
}

if (typeof module !== "undefined") module.exports = { extractCode, looksLikeCodeEmail, htmlToText };
