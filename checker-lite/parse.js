// Regex parser for Gmail's Atom feed. Replaces the original's offscreen-document DOMParser round trip.
const dec = s => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"')
  .replace(/&apos;/g, "'").replace(/&#x([0-9a-f]{1,5});/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&#(\d{1,6});/g, (_, n) => String.fromCodePoint(+n)).replace(/&amp;/g, "&");
const tag = (s, t) => {
  const m = s.match(new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`));
  return m ? dec(m[1]).trim() : "";
};

function parseFeed(xml) {
  const parts = xml.split("<entry>");
  const head = parts[0];
  const title = tag(head, "title");
  const email = (title.match(/\S+@\S+/g) || []).pop() || "";
  const full = Number(tag(head, "fullcount")) || 0;
  const entries = [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].map(([, e]) => {
    const link = dec((e.match(/<link[^>]*href="([^"]*)"/) || [])[1] || "");
    const author = tag(e, "author");
    return {
      id: (link.match(/message_id=(\w+)/) || [])[1] || tag(e, "id"),
      title: tag(e, "title"),
      summary: tag(e, "summary"),
      issued: Date.parse(tag(e, "issued")) || 0,
      from: tag(author, "name") || tag(author, "email"),
    };
  });
  // fullcount can be 0 for some accounts, fall back to entries (same patch as the original)
  return { email, unread: full || entries.length, entries };
}

if (typeof module !== "undefined") module.exports = { parseFeed };
