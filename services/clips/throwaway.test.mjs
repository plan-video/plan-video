import { test } from "node:test";
import assert from "node:assert/strict";

import { domainsIn, isThrowaway, refreshThrowawayDomains } from "./throwaway.mjs";

const lines = (count, extra = []) => Array.from({ length: count }, (_, i) => `temp${i}.example`).concat(extra).join("\n");

test("reads one domain a line, skipping comments, headings and junk", () => {
  const domains = domainsIn("# Fake and Temp Mail Providers\n\n## inboxes.com\nVomoto.com \n  tupmail.com\r\nnot a domain\nlocalhost\n");
  assert.deepEqual([...domains], ["vomoto.com", "tupmail.com"]);
});

test("domains the public lists miss count even before a list loads", () => {
  assert.equal(isThrowaway("oscar.johnson@tmailedu.com"), true);
  assert.equal(isThrowaway("sam_2008_2488@MIVOMAIL.com"), true);
  assert.equal(isThrowaway("k7mq2x@otp3s.com"), true);
});

test("a list that fails or comes back short keeps the domains it had", async (t) => {
  t.mock.method(console, "error", () => {});
  await refreshThrowawayDomains(async () => new Response(lines(1000, ["ruutukf.com"])));
  assert.equal(isThrowaway("jhdtoyi3v6@ruutukf.com"), true);

  await refreshThrowawayDomains(async () => new Response("down", { status: 503 }));
  assert.equal(isThrowaway("jhdtoyi3v6@ruutukf.com"), true, "kept through an outage");
  await refreshThrowawayDomains(async () => new Response("ruutukf.com\n"));
  assert.equal(isThrowaway("jhdtoyi3v6@ruutukf.com"), true, "kept when the list comes back nearly empty");
  await refreshThrowawayDomains(async () => {
    throw new Error("offline");
  });
  assert.equal(isThrowaway("jhdtoyi3v6@ruutukf.com"), true);

  await refreshThrowawayDomains(async () => new Response(lines(1000)));
  assert.equal(isThrowaway("jhdtoyi3v6@ruutukf.com"), false, "a domain dropped from the lists is let through again");
  assert.equal(isThrowaway(undefined), false);
  assert.equal(isThrowaway("someone@gmail.com"), false);
});
