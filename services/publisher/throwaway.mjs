// Throwaway inbox domains, so founder notes only go to lasting email addresses. services/clips/throwaway.mjs keeps the
// same lists for Free's stream scan: add a domain to OURS in both.
// Both lists leave out privacy relays (Hide My Email, Duck, SimpleLogin) and are fetched again daily,
// since temp-mail sites move to new domains every few days. Until one loads, only OURS are refused.
const LISTS = [
  "https://raw.githubusercontent.com/disposable-email-domains/disposable-email-domains/main/disposable_email_blocklist.conf",
  "https://raw.githubusercontent.com/7c/fakefilter/main/txt/data.txt",
];
const DAY = 86_400_000;
// Ones seen getting a free scan that neither list has yet; add more as they turn up.
const OURS = new Set(["blongmail.com", "fraspel.com", "kdns.fr", "mivomail.com", "otp3s.com", "shahnli.com", "tmailedu.com", "tolltrucks.com"]);

const known = new Map(LISTS.map((url) => [url, new Set()]));

/** The domain names in a list: one a line, `#` lines skipped. */
export function domainsIn(text) {
  const domains = new Set();
  for (const line of text.split("\n")) {
    const domain = line.trim().toLowerCase();
    if (domain && !domain.startsWith("#") && /^[a-z0-9.-]+\.[a-z0-9-]+$/.test(domain)) domains.add(domain);
  }
  return domains;
}

/** Fetches every list again; one that fails or comes back short keeps what it had. */
export async function refreshThrowawayDomains(fetchImpl = fetch) {
  await Promise.all(
    LISTS.map(async (url) => {
      try {
        const res = await fetchImpl(url, { signal: AbortSignal.timeout(30_000) });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const domains = domainsIn(await res.text());
        // A truncated or emptied list would let everyone through; a real one has thousands.
        if (domains.size < 1000) throw new Error(`only ${domains.size} domains`);
        known.set(url, domains);
      } catch (error) {
        console.error(`[publisher] couldn't refresh throwaway domains from ${url}: ${error.message}`);
      }
    }),
  );
}

export function keepThrowawayDomainsFresh() {
  void refreshThrowawayDomains();
  setInterval(refreshThrowawayDomains, DAY).unref();
}

/** Whether `email` is at a throwaway domain or one under it (`x.temp.com` counts as `temp.com`). */
export function isThrowaway(email) {
  if (typeof email !== "string") return false;
  const labels = email.slice(email.lastIndexOf("@") + 1).trim().toLowerCase().split(".");
  for (let i = 0; i < labels.length - 1; i++) {
    const domain = labels.slice(i).join(".");
    if (OURS.has(domain)) return true;
    for (const list of known.values()) if (list.has(domain)) return true;
  }
  return false;
}
