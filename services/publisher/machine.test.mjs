import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { createHetzner, readMachine } from "./machine.mjs";

const NOW = Date.parse("2026-11-28T12:00:00Z");
const TOKEN = "hz-secret-token";

const SERVER = {
  id: 42,
  name: "plan-video",
  status: "running",
  server_type: {
    name: "cpx22",
    cores: 2,
    memory: 4,
    disk: 80,
    prices: [
      { location: "fsn1", price_monthly: { net: "6.0000", gross: "7.1400000000" }, included_traffic: 20e12, price_per_tb_traffic: { net: "1", gross: "1.1900" } },
      { location: "nbg1", price_monthly: { net: "9.0000", gross: "9.9900000000" }, included_traffic: 20e12, price_per_tb_traffic: { net: "1", gross: "1.1900" } },
    ],
  },
  location: { name: "nbg1", city: "Nuremberg" },
  public_net: { ipv4: { ip: "203.0.113.7" } },
  backup_window: "22-02",
  outgoing_traffic: 22e12,
  ingoing_traffic: 1e12,
  included_traffic: 20e12,
  primary_disk_size: 80,
};
const PRICING = {
  currency: "EUR",
  server_backup: { percentage: "20.00" },
  primary_ips: [
    { type: "ipv6", prices: [{ location: "nbg1", price_monthly: { gross: "0" } }] },
    { type: "ipv4", prices: [{ location: "fsn1", price_monthly: { gross: "0.6000" } }, { location: "nbg1", price_monthly: { gross: "0.5000" } }] },
  ],
};

/** Answers each path from `routes`: a body, a status number or an Error to throw. Records what it was asked. */
function hetznerFetch(routes) {
  const asked = [];
  const fetch = async (url, init) => {
    asked.push({ url: String(url), auth: init?.headers?.Authorization });
    const path = new URL(url).pathname.replace("/v1", "");
    const answer = routes[path];
    if (answer instanceof Error) throw answer;
    if (typeof answer === "number") return new Response("{}", { status: answer });
    if (answer === undefined) return new Response("{}", { status: 404 });
    return Response.json(answer);
  };
  return { fetch, asked };
}

const ROUTES = {
  "/servers": { servers: [{ ...SERVER, id: 7, name: "other" }, SERVER] },
  "/servers/42/metrics": { metrics: { time_series: { cpu: { values: [[1, "20"], [2, "60"], [3, "160"]] } } } },
  "/pricing": { pricing: PRICING },
  "/images": { images: [{ created: "2026-11-26T22:10:00Z", image_size: 3.5 }, { created: "2026-11-27T22:10:00Z", image_size: 4 }] },
};

test("finds this host's server and reads its plan, traffic, backups, a day of CPU and the monthly bill", async () => {
  const { fetch, asked } = hetznerFetch(ROUTES);
  const answer = await createHetzner({ token: TOKEN, host: "plan-video", fetch, now: () => NOW }).read();

  assert.deepEqual({ name: answer.name, type: answer.type, location: answer.location, cores: answer.cores }, { name: "plan-video", type: "cpx22", location: "Nuremberg", cores: 2 });
  assert.deepEqual(answer.traffic, { out: 22e12, in: 1e12, included: 20e12 });
  // 100 is one vCPU: on two cores, 160 is 80% of the server.
  assert.deepEqual(answer.cpu, { average: 40, peak: 80 });
  assert.deepEqual(answer.backups, { window: "22-02", count: 2, latest: "2026-11-27T22:10:00Z", sizeGb: 7.5 });
  // The price for the server's own location, backups at 20% of it, its IPv4 address, and 2 TB past the included 20.
  const price = answer.price;
  assert.equal(price.currency, "EUR");
  assert.equal(price.server, 9.99);
  assert.ok(Math.abs(price.backups - 1.998) < 1e-9);
  assert.equal(price.ipv4, 0.5);
  assert.ok(Math.abs(price.traffic - 2.38) < 1e-9);
  assert.ok(Math.abs(price.total - (9.99 + 1.998 + 0.5 + 2.38)) < 1e-9);

  assert.ok(asked.every((call) => call.auth === `Bearer ${TOKEN}`));
  assert.ok(asked.some((call) => call.url.includes("/servers/42/metrics?type=cpu&start=2026-11-27T12:00:00.000Z")));
  assert.ok(!JSON.stringify(answer).includes(TOKEN));
});

test("picks the server by HETZNER_SERVER_ID, or the project's only one, and says when none matches", async () => {
  const byId = await createHetzner({ token: TOKEN, serverId: "7", host: "elsewhere", fetch: hetznerFetch(ROUTES).fetch, now: () => NOW }).read();
  assert.equal(byId.name, "other");

  const only = await createHetzner({ token: TOKEN, host: "elsewhere", fetch: hetznerFetch({ ...ROUTES, "/servers": { servers: [SERVER] } }).fetch, now: () => NOW }).read();
  assert.equal(only.name, "plan-video");

  const none = await createHetzner({ token: TOKEN, host: "elsewhere", addresses: () => ["127.0.0.1"], fetch: hetznerFetch(ROUTES).fetch, now: () => NOW }).read();
  assert.deepEqual(none, { problem: "not-found" });

  // The machine's own name needn't be the server's name in Hetzner: its addresses find it among several.
  const servers = { servers: [{ ...SERVER, id: 7, name: "clips", public_net: { ipv4: { ip: "203.0.113.9" } } }, { ...SERVER, name: "plan.video", private_net: [{ ip: "10.0.0.2" }] }] };
  const routes = { ...ROUTES, "/servers": servers, "/servers/7/metrics": { metrics: { time_series: { cpu: { values: [[1, "100"], [2, "140"]] } } } } };
  const byPrivate = await createHetzner({ token: TOKEN, host: "plan", addresses: () => ["127.0.0.1", "10.0.0.2"], fetch: hetznerFetch(routes).fetch, now: () => NOW }).read();
  assert.equal(byPrivate.name, "plan.video");
  const [{ price, ...other }] = byPrivate.others;
  assert.deepEqual(other, { name: "clips", status: "running", type: "cpx22", cores: 2, location: "Nuremberg", cpu: { average: 60, peak: 70 } });
  assert.ok(Math.abs(price - (9.99 + 1.998 + 0.5 + 2.38)) < 1e-9, "the other server's whole monthly bill");
  const byPublic = await createHetzner({ token: TOKEN, host: "plan", addresses: () => ["203.0.113.9"], fetch: hetznerFetch(routes).fetch, now: () => NOW }).read();
  assert.equal(byPublic.name, "clips");
});

test("a refused token, a limit or no answer becomes a problem the page can show, and the server still shows without its extras", async () => {
  const read = (routes) => createHetzner({ token: TOKEN, host: "plan-video", fetch: hetznerFetch(routes).fetch, now: () => NOW }).read();
  assert.deepEqual(await read({ "/servers": 401 }), { problem: "refused" });
  assert.deepEqual(await read({ "/servers": 429 }), { problem: "limited" });
  assert.deepEqual(await read({ "/servers": new TypeError("fetch failed") }), { problem: "no-answer" });
  assert.deepEqual(await read({ "/servers": 503 }), { problem: "no-answer" });

  const bare = await read({ "/servers": ROUTES["/servers"] });
  assert.equal(bare.status, "running");
  assert.equal(bare.cpu, null);
  assert.equal(bare.backups.count, null);
  assert.equal(bare.price.backups, 0, "without Hetzner's pricing, only the plan's own price is known");
  assert.equal(bare.price.server, 9.99);
});

test("keeps Hetzner's answer for a minute, so Refresh doesn't use up the token's hourly calls", async () => {
  let at = NOW;
  const { fetch, asked } = hetznerFetch(ROUTES);
  const hetzner = createHetzner({ token: TOKEN, host: "plan-video", fetch, now: () => at });
  await hetzner.read();
  const calls = asked.length;
  at += 59_000;
  await hetzner.read();
  assert.equal(asked.length, calls);
  at += 2_000;
  await hetzner.read();
  assert.equal(asked.length, calls * 2);
});

test("reads each plan.video service's memory and cap from its cgroup", async (t) => {
  const cgroups = mkdtempSync(join(tmpdir(), "cgroups-"));
  t.after(() => rmSync(cgroups, { recursive: true, force: true }));
  const unit = (name, files) => {
    mkdirSync(join(cgroups, name));
    for (const [file, text] of Object.entries(files)) writeFileSync(join(cgroups, name, file), text);
  };
  unit("plan-video-publisher.service", { "memory.current": "314572800\n", "memory.max": "1073741824\n" });
  unit("caddy.service", { "memory.current": "52428800\n", "memory.max": "max\n" });
  unit("plan-video-agent.service", { "memory.max": "max\n" });
  unit("ssh.service", { "memory.current": "1000\n" });

  const machine = await readMachine({ cgroups });
  assert.deepEqual(machine.services, [
    { name: "publisher", memory: 314572800, max: 1073741824 },
    { name: "caddy", memory: 52428800, max: null },
  ]);
  assert.ok(machine.disk.total > 0 && machine.memory.total > 0 && machine.cores > 0);

  assert.deepEqual((await readMachine({ cgroups: join(cgroups, "missing") })).services, []);
});
