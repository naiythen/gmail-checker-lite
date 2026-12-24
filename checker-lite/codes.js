// Verification-code detection that works on any sender: it never looks at the domain, only at the text.
// Everything that could be a code is collected, then scored by the wording around it and how it is laid out. Order numbers,
// prices, years, zip codes, coupons and meeting passcodes score below the bar. Tests: test/codes.test.js

// Words for "code" itself. Compounds and endings count too: Bestätigungscode, engångskod, kodunuz.
const CODE_RE = new RegExp([
  "\\p{L}*(?:passcode|code|kode|koodi|k[oó]d|codice|c[oó]digo|codul|κωδικ|код)\\p{L}{0,5}",
  "(?<!\\p{L})(?:otp|pin|tan|token|2fa|mfa)(?!\\p{L})",
  "(?:one[- ]?time|temporary|single[- ]use|einmal|tijdelijk)[- ]?(?:password|passwort|kennwort|wachtwoord|pin)",
  "mot de passe (?:temporaire|à usage unique)|contraseña (?:temporal|de un solo uso)|senha (?:temporária|de uso único)|пароль",
  "验证码|驗證碼|校验码|校驗碼|动态码|動態碼|确认码|確認碼|安全码|安全碼|代码|代碼|コード|暗証番号|ワンタイムパスワード",
  "인증\\s?번호|확인\\s?번호|코드|รหัส|(?<!\\p{L})mã(?!\\p{L})|رمز|كود|קוד|कोड|ओटीपी",
].join("|"), "giu");

// The word before "code" that makes it a different kind of code.
const OTHER_CODE_RE = /(?:promo\w*|coupon|discount|voucher|gift(?: card)?|referral|refer|invite|invitation|zip|post(?:al)?|area|bar|qr|source|dress|country|product|tracking|booking|reservation|offer|savings?|reward|order|error|status|exit|sort|swift|routing|tax|color|colour|building|gate|door|rabatt\w*|gutschein\w*|descuento|cup[oó]n|promotionnel|r[eé]duction)[\s-]*$/iu;
const OTHER_WORD_RE = /^(?:(?:bar|zip|post|promo|source|qr|area|rabatt|gutschein|aktions|kortings|uni|en|de|geo|hex|vs)code\p{L}*|cod(?:ed|er|ers|ec|ecs|ex|epen|ebase)|kod(?:ak|iak|i|iert))$/iu;

// Wording that means "prove it's you".
const VERIFY_RE = new RegExp([
  "verif|authenti|confirm|sign(?:ing)?[- ]?(?:in|up)|log(?:ging)?[- ]?in|one[- ]?time|2fa|mfa|two[- ](?:factor|step)|otp|passcode|security|identity|activat|access|new (?:device|browser|computer)|password|passwort",
  "bestätig|verifizier|anmeld|einmal|sicherheit|vérif|connexion|connecter|sécurité|identité|inicio de sesi|iniciar sesi|seguridad|acceso|acesso|accesso|sicurezza|segurança|entrar",
  "weryfik|potwierdz|logowan|zalogow|doğrula|onay|giriş|güvenlik|bevestig|inlog|aanmeld|beveilig|bekræft|bekreft|bekräft|logga in|logg inn|engång|engang|vahvist|kirjaut|ověř|přihl|overen|megerős|bejelentk|autentific|conectare|επαλήθευσ|επιβεβαί|σύνδεσ",
  "подтвержд|вход|провер|безопасн|підтвердж|验证|驗證|校验|登录|登錄|登入|确认|確認|认证|認証|ログイン|セキュリティ|인증|로그인|확인|보안|ยืนยัน|xác (?:minh|nhận|thực)|đăng nhập|تحقق|تأكيد|تسجيل الدخول|אימות|כניסה|सत्याप",
].join("|"), "giu");

// Only sent along with real codes: it expires, keep it secret, ignore it if it wasn't you.
const SECRET_RE = /expir|valid (?:for|until)|(?:do not|don['’]t|never) (?:share|give|forward)|(?:did not|didn['’]t|not) (?:request|you\b)|ignore this|\b\d+ ?(?:min|minutes?|minuten|minutos|minuti)\b|partage|comparta|gültig|ablauf|分钟|分鐘|分以内|유효|دقائق|минут/iu;

const SHOP_RE = /coupon|promo\b|promo ?code|discount|checkout|% ?off|\d+ ?% |free shipping|save \$|voucher|sitewide|rabatt|descuento/iu;
const TRAVEL_RE = /\bflight|boarding|itinerary|your (?:trip|stay|reservation|booking)|check-?in (?:date|time|opens)|hotel|airline/iu;
const MEETING_RE = /meeting id|join (?:zoom|meeting|webinar|the meeting)|webinar id|dial[- ]in|one tap mobile/iu;

// A label right before a number that says what the number really is.
const LABEL_RE = /(?:order|invoice|inv|receipt|tracking|shipment|ref(?:erence)?|case|ticket|incident|account|acct|a\/c|customer|member(?:ship)?|user id|student|employee|policy|claim|transaction|flight|booking|reservation|confirmation (?:number|no|#)|zip(?: ?code)?|postal code|postcode|p\.?o\.? box|box|suite|ste|apt|room|unit|floor|phone|tel|telephone|call|text|fax|mobile|ext|extension|ending(?: in| with)?|ends in|last (?:four|4)(?: digits)?|card|since|est|copyright|©|\(c\)|version|build|model|sku|item|part|page|issue|pull request|error(?: code)?|meeting id|total|amount|balance|rechnung\w*|bestell\w*|kundennummer|commande|facture|pedido|factura|fattura|ordine|zam[óo]wienie|订单\S?|訂單\S?|注文番号|주문번호)(?: ?(?:number|num|no\.?|nr\.?|id|#|is|of|n°|nº|номер))?[\s:#.()№-]*$/iu;
const UNIT_RE = /^\s*(?:%|€|£|usd|eur|gbp|dollars?|minutes?|mins?|hours?|hrs?|days?|weeks?|months?|years?|people|members|users|customers|items?|points|pts|miles|km|kg|lbs?|gb|mb|lines|words|calories|steps|followers|views|(?:[NSEW]\.? )?(?:\p{Lu}[\p{L}.]+ ){1,3}(?:st|street|ave|avenue|rd|road|blvd|boulevard|dr|drive|ln|lane|way|pkwy|parkway|ct|court|pl|place|plaza|sq|hwy|broadway)\b)/iu;
const MONTH = "(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\\p{L}*\\.?";
const DATE_BEFORE_RE = new RegExp(`${MONTH}(?: \\d{1,2}(?:st|nd|rd|th)?,?)?\\s*$`, "iu");

// Capital words that sit on their own line or right after "code" without being one.
const PLAIN_WORDS = new Set("VERIFY CONFIRM LOGIN LOGON SIGNIN SIGNUP BELOW ABOVE HERE CODE CODES EMAIL ACCOUNT ACTIVATE SECURITY PASSWORD PASSCODE COPY OPEN CLICK ENTER SUBMIT CONTINUE THANKS THANK HELLO DEAR WELCOME ACCESS TEAM SUPPORT HELP NOTE IMPORTANT WARNING VALID EXPIRES STEAM GOOGLE GITHUB APPLE AMAZON PAYPAL NETFLIX DISCORD MICROSOFT ADOBE ROBLOX TWITCH REDDIT SLACK NOTION UBER LYFT EBAY YAHOO TWITTER INSTAGRAM FACEBOOK LINKEDIN SPOTIFY SAMSUNG SONY NINTENDO UNSUBSCRIBE PRIVACY TERMS NEVER SHARE PLEASE YOUR THIS THAT WITH FROM ONLY".split(" "));

// Same characters whatever the sender used: full-width and Arabic digits, odd dashes, invisible separators, links and addresses.
function normalizeText(s) {
  return String(s || "").normalize("NFKC")
    .replace(/[\u00ad\u034f\u061c\u115f\u1160\u17b4\u17b5\u180e\u200b-\u200f\u202a-\u202e\u2060-\u2064\ufeff]/g, "")
    .replace(/[\u0660-\u0669]/g, c => c.charCodeAt(0) - 0x660).replace(/[\u06f0-\u06f9]/g, c => c.charCodeAt(0) - 0x6f0)
    .replace(/[\u2010-\u2015\u2212]/g, "-")
    .replace(/(?:https?:\/\/|www\.)[^\s<>"]+/gi, " ").replace(/[\w.+*-]+@[\w*-]+(?:\.[\w*-]+)+/g, " ")
    .replace(/[^\S\n]+/g, " ").replace(/ ?\n ?/g, "\n").replace(/\n{2,}/g, "\n");
}

const PRE = "(?<![A-Za-z0-9_@$€£¥%/.+&=-]|\\d[,:])", POST = "(?![A-Za-z0-9_@%/&=]|[-.,:]\\d)";
const SHAPES = [
  ["digits", new RegExp(`${PRE}(?:[A-Z]{1,2}-)?(\\d{4,8})${POST}`, "g")],                                            // 123456, G-123456
  ["split", new RegExp(`${PRE}(\\d{3}([ -])\\d{3}(?:\\2\\d{3})?|\\d{4}[ -]\\d{4}|\\d\\d \\d\\d \\d\\d)${POST}(?![ -]\\d)`, "g")], // 123 456, 1234-5678
  ["boxes", new RegExp(`${PRE}(?<!\\d[ \\n])(\\d(?:[ \\n]\\d){3,7})${POST}(?![ \\n]\\d(?!\\d))`, "g")],              // one digit per box
  ["boxes", new RegExp(`${PRE}(?<![A-Z0-9][ \\n])((?=(?:[A-Z][ \\n])*\\d)(?=(?:\\d[ \\n])*[A-Z])[A-Z0-9](?:[ \\n][A-Z0-9]){3,7})${POST}(?![ \\n][A-Z0-9]\\b)`, "g")],
  ["mixed", new RegExp(`${PRE}((?=[A-Z0-9]*\\d)(?=[A-Z0-9]*[A-Z])[A-Z0-9]{4,10})${POST}(?!-)`, "g")],                // R4K7P
  ["mixed", new RegExp(`${PRE}((?=[A-Z-]*\\d|[A-Z]{3,5}-[A-Z]{3,5}\\b)(?=[\\d-]*[A-Z])[A-Z0-9]{3,5}(?:-[A-Z0-9]{3,5}){1,3})${POST}(?!-)`, "g")], // XK4-9PL
  ["any", new RegExp(`${PRE}((?=[A-Za-z0-9]*\\d)(?=[A-Z0-9]*[a-z])[A-Za-z0-9]{5,12})${POST}(?!-)`, "g")],            // a8f3k2
  ["any", new RegExp(`${PRE}([a-z]{3,}(?:-[a-z]{3,}){2,4})${POST}(?!-)`, "g")],                                      // word-word-word
  ["letters", new RegExp(`${PRE}([A-Z]{4,8})${POST}(?!-)`, "g")],                                                   // KQXVB
];

// Best code in the text with its score, or null. 60 is the bar; 85 and up is as good as certain.
function findCode(subject, body) {
  subject = normalizeText(subject).trim(); body = normalizeText(body).trim();
  const hay = subject + "\n" + body;
  const words = [...hay.matchAll(CODE_RE)].map(m => {
    const s = m.index, e = s + m[0].length, before = hay.slice(Math.max(0, s - 30), s);
    return { s, e, other: OTHER_WORD_RE.test(m[0]) || OTHER_CODE_RE.test(before) };
  });
  const verify = [...hay.matchAll(VERIFY_RE)].map(m => m.index);
  const codeWords = words.filter(w => !w.other);
  if (!codeWords.length && !verify.length) return null;
  const verifyInSubject = verify.some(i => i < subject.length), secret = SECRET_RE.test(hay);
  const travel = TRAVEL_RE.test(hay) && !secret;

  let best = null;
  const seenAt = new Set();
  for (const [shape, re] of SHAPES) for (const m of hay.matchAll(re)) {
    const raw = m[1], s = m.index + m[0].length - raw.length, e = s + raw.length;
    if (seenAt.has(s)) continue;
    const numeric = shape === "digits" || shape === "split" || (shape === "boxes" && !/[A-Z]/.test(raw));
    const code = shape === "split" || shape === "boxes" ? raw.replace(/[ \n-]/g, "") : raw;
    const lineStart = hay.lastIndexOf("\n", s - 1) + 1, lineEnd = (hay.indexOf("\n", e) + 1 || hay.length + 1) - 1;
    const before = hay.slice(Math.max(lineStart, s - 40), s), after = hay.slice(e, Math.min(lineEnd, e + 60));
    const ownLine = shape === "boxes" || (/^[\s"'*[(【「-]*$/.test(hay.slice(lineStart, s)) && /^[\s"'*\])】」.-]*$/.test(hay.slice(e, lineEnd)));

    // How close is the word "code", before or after?
    let near = 0, gap = Infinity, other = false;
    for (const w of words) {
      const d = w.e <= s ? s - w.e : w.s >= e ? w.s - e : -1;
      if (d < 0) continue;
      const v = w.e <= s ? (d <= 15 ? 55 : d <= 45 ? 46 : d <= 120 ? 34 : d <= 350 ? 22 : 0)
                         : (d <= 25 ? 48 : d <= 60 ? 36 : d <= 200 ? 18 : 0);
      if (v > near) { near = v; other = w.other; gap = w.e <= s ? d : Infinity; }
    }
    if (other) continue; // a coupon, zip or error code
    const right = gap <= 15 && /^[\s"'*:=(\[【「\-\p{L}]*$/u.test(hay.slice(s - gap, s)); // "code: X", "code is X", "code\nX"
    if (!near && /(?:^|[^\p{L}])(?:use|enter|type|input|insert|submit|provide)(?: in)?\s*:?\s*$/iu.test(before) && /^\s*(?:to|on|in|when|as|for)\b/i.test(after)) near = 46; // "Enter 123456 to sign in"
    // "Verify your email" with nothing but a big number in it: the word "code" never appears.
    if (!near && ownLine && numeric && code.length === 6 && body.length < 2500 && body.split("\n").filter(l => /^[\d ,.-]{4,}$/.test(l)).length <= 1) near = 25;
    if (!near && shape !== "boxes") continue;

    // Looser shapes need better evidence, because plain words and ids look like them.
    if (shape === "letters") {
      if (PLAIN_WORDS.has(code) || !right || !verify.length || !(ownLine || /(?::|\b(?:is|to))\s*["'*]*$/.test(hay.slice(lineStart, s)))) continue;
      if (/^\s[A-Z]{2,}/.test(hay.slice(e, e + 4))) continue; // a line in capitals
    }
    if (shape === "any" && !(verify.length && right && (ownLine || /(?::|\b(?:is|es|est|ist))\s*["'*]*$/.test(before)))) continue;

    let score = near;
    if (verify.some(i => Math.abs(i - s) <= 150)) score += 15; else if (verify.length) score += 8;
    if (verifyInSubject) score += 8;
    if (secret) score += 10;
    if (ownLine) score += 20;
    if (s < subject.length) score += 8;
    if (numeric) score += code.length === 6 ? 14 : 5; else if (shape === "mixed" && code.length >= 5) score += 4;

    if (LABEL_RE.test(before) && !(right && hay.slice(lineStart, s).length < gap)) score -= 90;
    const lineAbove = ownLine && lineStart ? hay.slice(hay.lastIndexOf("\n", lineStart - 2) + 1, lineStart - 1) : "";
    if (lineAbove.length < 40 && LABEL_RE.test(lineAbove) && lineAbove.search(CODE_RE) < 0) score -= 90; // "Order number" above it
    if (/#\s*$/.test(before)) score -= 25;
    if (numeric && UNIT_RE.test(after)) score -= 80;
    if (/,? \b[A-Z]{2} $/.test(before) && code.length === 5) score -= 80; // CA 94103
    if (numeric && /^(?:19|20)\d\d$/.test(code)) score -= DATE_BEFORE_RE.test(before) ? 90 : right && !/\b(?:for|in|of|by|the)\s*$/i.test(before) ? 0 : 55; // a year
    if (numeric && /^(?:19|20)\d\d(?:19|20)\d\d$/.test(code)) score -= 60;
    if (numeric && code.length === 4 && !right && /^ \p{Ll}{4,}/u.test(after)) score -= 20; // "1500 participants"
    if (/^0+$/.test(code)) score -= 60;
    const around = hay.slice(Math.max(0, s - 120), e + 120);
    if (SHOP_RE.test(around)) score -= secret && verify.length && numeric ? 25 : 70;
    if (MEETING_RE.test(hay.slice(Math.max(0, s - 300), e + 300))) score -= 90;
    if (travel) score -= numeric ? 30 : 70;
    if (score >= 60) seenAt.add(s);
    if (score >= 60 && (!best || score > best.score)) best = { code, score, atEnd: e >= hay.length };
  }
  return best;
}

const extractCode = (subject, body) => (findCode(subject, body) || {}).code || null;

// Worth reading before other mail when several arrive at once.
const looksLikeCodeEmail = (subject, snippet) => { const t = subject + "\n" + snippet; return t.search(CODE_RE) >= 0 || t.search(VERIFY_RE) >= 0; };

const fromCode = n => n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : " ";
const decEnt = s => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&nbsp;/g, " ")
  .replace(/&(?:zwnj|zwj|shy|lrm|rlm);/g, "").replace(/&copy;/g, "©").replace(/&[mn]dash;/g, "-")
  .replace(/&#x([0-9a-f]+);/gi, (_, n) => fromCode(parseInt(n, 16))).replace(/&#(\d+);/g, (_, n) => fromCode(+n)).replace(/&amp;/g, "&");

// Message HTML -> plain text without a DOM (the service worker has none).
function htmlToText(html) {
  return decEnt(String(html)
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<(script|style|head|title)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/\s+/g, " ")
    .replace(/<br\s*\/?>|<\/?(?:p|div|tr|li|ul|ol|h\d|table|center|section|blockquote|pre|hr)\b[^>]*>/gi, "\n")
    .replace(/<wbr[^>]*>/gi, "")
    .replace(/<[^>]+>/g, " "))
    .replace(/[^\S\n]+/g, " ").replace(/ ?\n ?/g, "\n").replace(/\n{2,}/g, "\n").trim();
}

// Services reuse a subject, so Gmail stacks their codes in one conversation. Only the newest message has the one that works.
function newestMessage(html) {
  const starts = [...String(html).matchAll(/<table\b[^>]*\bclass\s*=\s*["']?message\b/gi)];
  return starts.length ? html.slice(starts[starts.length - 1].index) : html;
}

if (typeof module !== "undefined") module.exports = { extractCode, findCode, looksLikeCodeEmail, htmlToText, newestMessage };
