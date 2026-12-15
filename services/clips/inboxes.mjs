// Free's stream scan goes only to inboxes that take some effort to make, since temp-mail sites move to new domains faster
// than any blocklist: a big provider's address, or a Google Workspace account. Privacy relays (duck.com, SimpleLogin) and
// mail.com hand out addresses without limit, so they're left out.
const tlds = (brand, list) => list.map((tld) => `${brand}.${tld}`);
const BIG = new Set([
  "gmail.com",
  "googlemail.com",
  ...tlds("outlook", ["com", "fr", "de", "es", "it", "jp", "kr", "sa", "co.uk", "com.br", "com.ar", "com.au", "be", "dk", "nl", "pt", "at", "ie", "cl", "co.th", "co.id", "in", "ph", "my", "sg", "com.vn", "com.tr", "cz", "sk", "hu", "gr", "lv"]),
  ...tlds("hotmail", ["com", "fr", "de", "es", "it", "co.uk", "com.br", "com.ar", "com.mx", "com.au", "ca", "be", "nl", "dk", "se", "no", "fi", "ch", "at", "gr", "co.jp", "co.th", "co.kr", "com.tr", "rs", "cl", "my", "sg", "ph", "co.in"]),
  ...tlds("live", ["com", "fr", "de", "it", "nl", "be", "ca", "co.uk", "com.au", "com.mx", "com.ar", "dk", "se", "no", "fi", "at", "ch", "ie", "cl", "jp", "in", "com.pt", "ru"]),
  "msn.com",
  "windowslive.com",
  ...tlds("yahoo", ["com", "fr", "de", "es", "it", "gr", "ca", "in", "co.in", "co.uk", "co.jp", "co.id", "co.th", "co.nz", "com.br", "com.ar", "com.mx", "com.au", "com.tw", "com.hk", "com.sg", "com.ph", "com.my", "com.vn", "com.tr", "ie", "se", "dk", "no", "pl", "ro", "be", "at", "cl", "com.co", "com.pe"]),
  "ymail.com",
  "rocketmail.com",
  "aol.com",
  "icloud.com",
  "me.com",
  "mac.com",
  "privaterelay.appleid.com",
  "proton.me",
  "protonmail.com",
  "protonmail.ch",
  "pm.me",
  "fastmail.com",
  "fastmail.fm",
  "hey.com",
  ...tlds("gmx", ["de", "net", "at", "ch", "com", "fr", "es", "co.uk", "us"]),
  "web.de",
  "t-online.de",
  "freenet.de",
  "orange.fr",
  "wanadoo.fr",
  "free.fr",
  "sfr.fr",
  "laposte.net",
  "libero.it",
  "virgilio.it",
  "tiscali.it",
  "alice.it",
  "yandex.ru",
  "yandex.com",
  "ya.ru",
  "mail.ru",
  "bk.ru",
  "inbox.ru",
  "list.ru",
  "rambler.ru",
  "naver.com",
  "daum.net",
  "hanmail.net",
  "kakao.com",
  "qq.com",
  "163.com",
  "126.com",
  "sina.com",
  "foxmail.com",
  "seznam.cz",
  "wp.pl",
  "o2.pl",
  "onet.pl",
  "interia.pl",
  "rediffmail.com",
  "uol.com.br",
  "bol.com.br",
  "terra.com.br",
  "comcast.net",
  "att.net",
  "verizon.net",
  "sbcglobal.net",
  "cox.net",
  "btinternet.com",
  "sky.com",
  "virginmedia.com",
  "shaw.ca",
  "rogers.com",
  "bigpond.com",
  "optusnet.com.au",
  "xtra.co.nz",
  "ziggo.nl",
  "kpnmail.nl",
  "telenet.be",
  "skynet.be",
  "bluewin.ch",
]);

/**
 * Whether `user` (as GoTrue's /auth/v1/user returns it) may have Free's stream scan. `hd` marks a Workspace account (at its
 * primary domain, which an alias domain's address doesn't share) and is read from the Google identity, which only Google
 * sets: user_metadata is the person's own to edit.
 */
export function knownInbox(user) {
  const email = typeof user?.email === "string" ? user.email.trim().toLowerCase() : "";
  const domain = email.slice(email.lastIndexOf("@") + 1);
  if (!email.includes("@") || !domain) return false;
  if (BIG.has(domain)) return true;
  const identities = Array.isArray(user.identities) ? user.identities : [];
  return identities.some((identity) => {
    const data = identity?.provider === "google" ? identity.identity_data : null;
    return Boolean(data?.custom_claims?.hd) && String(data?.email ?? "").toLowerCase() === email;
  });
}

/** The inbox `email` lands in, so one inbox's `+tags` (and, at Gmail, dots) count as one address. */
export function inboxOf(email) {
  const address = String(email ?? "").trim().toLowerCase();
  const at = address.lastIndexOf("@");
  let [local, domain] = [address.slice(0, at), address.slice(at + 1)];
  local = local.split("+")[0];
  if (domain === "gmail.com" || domain === "googlemail.com") [local, domain] = [local.replaceAll(".", ""), "gmail.com"];
  return `${local}@${domain}`;
}
