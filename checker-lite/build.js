// Bump on every release. The background script and the pages (popup, new-mail window) each load this file; the pages ask the
// background for its build number and reload the extension if it's an older one (stale service worker after a file update).
const BUILD = 20;
