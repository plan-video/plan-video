// The server the publisher runs on, for the admin page: load, memory, disk and each service's memory, read from
// the box itself, so any host shows them. With HETZNER_API_TOKEN (a read-only token), also what Hetzner Cloud
// says about the server: its plan, status, traffic, backups, a day of CPU and its monthly price.

import os from "node:os";
import { readFile, readdir, statfs } from "node:fs/promises";

const SERVICE = /^(plan-video-.+|caddy)\.service$/;

async function serviceMemory(cgroups) {
  const names = await readdir(cgroups).catch(() => []);
  const read = (name, file) => readFile(`${cgroups}/${name}/${file}`, "utf8").then((text) => text.trim()).catch(() => null);
  const services = await Promise.all(
    names.filter((name) => SERVICE.test(name)).map(async (name) => {
      const [current, max] = await Promise.all([read(name, "memory.current"), read(name, "memory.max")]);
      return { name: name.replace(/^plan-video-/, "").replace(/\.service$/, ""), memory: current === null ? NaN : Number(current), max: max && max !== "max" ? Number(max) : null };
    }),
  );
  return services.filter((service) => Number.isFinite(service.memory)).sort((a, b) => b.memory - a.memory);
}

export async function readMachine({ root = "/", cgroups = "/sys/fs/cgroup/system.slice" } = {}) {
  const [disk, services] = await Promise.all([statfs(root).catch(() => null), serviceMemory(cgroups)]);
  return {
    host: os.hostname(),
    cores: os.availableParallelism(),
    load: os.loadavg(),
    memory: { total: os.totalmem(), free: os.freemem() },
    disk: disk ? { total: disk.blocks * disk.bsize, free: disk.bavail * disk.bsize } : null,
    uptime: os.uptime(),
    services,
  };
}

const API = "https://api.hetzner.cloud/v1";
const DAY = 24 * 60 * 60_000;
const TB = 1e12;

const money = (price) => Number(price?.price_monthly?.gross ?? price?.gross);
const at = (prices, location) => prices?.find((price) => price.location === location);

/** The monthly bill's parts, in the project's currency: the plan, backups, the IPv4 address and traffic past what's included. */
export function monthlyPrice(server, pricing) {
  const location = server.location?.name;
  const plan = at(server.server_type?.prices, location);
  const base = money(plan);
  if (!Number.isFinite(base)) return null;
  const backups = server.backup_window ? (base * Number(pricing?.server_backup?.percentage ?? 0)) / 100 : 0;
  const ipv4 = server.public_net?.ipv4 ? money(at(pricing?.primary_ips?.find((ip) => ip.type === "ipv4")?.prices, location)) || 0 : 0;
  const included = server.included_traffic ?? plan.included_traffic ?? 0;
  const extra = Math.max(0, (server.outgoing_traffic ?? 0) - included);
  const traffic = included && extra ? (extra / TB) * (money(plan.price_per_tb_traffic) || 0) : 0;
  return { currency: pricing?.currency || "EUR", server: base, backups, ipv4, traffic, total: base + backups + ipv4 + traffic };
}

/** Hetzner counts CPU per vCPU (100 is one core in full use), so it's divided by the cores for the whole server's share. */
export function cpuOfDay(series, cores) {
  const values = (series?.values ?? []).map(([, value]) => Number(value) / (cores || 1)).filter(Number.isFinite);
  if (!values.length) return null;
  return { average: values.reduce((total, value) => total + value, 0) / values.length, peak: Math.max(...values) };
}

const ownAddresses = () =>
  Object.values(os.networkInterfaces())
    .flat()
    .map((entry) => entry?.address)
    .filter(Boolean);

const addressesOf = (server) => [server.public_net?.ipv4?.ip, ...(server.private_net ?? []).map((net) => net.ip)].filter(Boolean);

/** The project's other servers, at most this many, each with a day of CPU. */
const OTHERS = 5;

export function createHetzner({ token, serverId, host = os.hostname(), addresses = ownAddresses, fetch = globalThis.fetch, now = () => Date.now(), keepFor = 60_000 }) {
  let kept = null;

  async function get(path) {
    const response = await fetch(`${API}${path}`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(10_000) });
    if (!response.ok) throw Object.assign(new Error(`Hetzner answered ${response.status}`), { status: response.status });
    return response.json();
  }

  async function ask() {
    const { servers = [] } = await get("/servers?per_page=50");
    const mine = new Set(addresses());
    const server = serverId
      ? servers.find((one) => String(one.id) === String(serverId))
      : (servers.find((one) => one.name === host) ?? servers.find((one) => addressesOf(one).some((ip) => mine.has(ip))) ?? (servers.length === 1 ? servers[0] : null));
    if (!server) return { problem: "not-found" };
    const end = new Date(now());
    const start = new Date(now() - DAY);
    const cpuOf = (one) => get(`/servers/${one.id}/metrics?type=cpu&start=${start.toISOString()}&end=${end.toISOString()}&step=300`).catch(() => null);
    const rest = servers.filter((one) => one.id !== server.id).slice(0, OTHERS);
    const [metrics, pricing, backups, restMetrics] = await Promise.all([
      cpuOf(server),
      get("/pricing").catch(() => null),
      get(`/images?type=backup&bound_to=${server.id}&per_page=50`).catch(() => null),
      Promise.all(rest.map(cpuOf)),
    ]);
    const images = backups?.images ?? [];
    return {
      name: server.name,
      status: server.status,
      type: server.server_type?.name ?? null,
      cores: server.server_type?.cores ?? null,
      memoryGb: server.server_type?.memory ?? null,
      diskGb: server.primary_disk_size ?? server.server_type?.disk ?? null,
      location: server.location?.city || server.location?.name || null,
      traffic: { out: server.outgoing_traffic ?? null, in: server.ingoing_traffic ?? null, included: server.included_traffic ?? null },
      cpu: metrics ? cpuOfDay(metrics.metrics?.time_series?.cpu, server.server_type?.cores) : null,
      backups: {
        window: server.backup_window ?? null,
        count: backups ? images.length : null,
        latest: images.map((image) => image.created).filter(Boolean).sort().at(-1) ?? null,
        sizeGb: images.reduce((total, image) => total + (Number(image.image_size) || 0), 0),
      },
      price: monthlyPrice(server, pricing?.pricing),
      others: rest.map((one, index) => ({
        name: one.name,
        status: one.status,
        type: one.server_type?.name ?? null,
        cores: one.server_type?.cores ?? null,
        location: one.location?.city || one.location?.name || null,
        cpu: restMetrics[index] ? cpuOfDay(restMetrics[index].metrics?.time_series?.cpu, one.server_type?.cores) : null,
        price: monthlyPrice(one, pricing?.pricing)?.total ?? null,
      })),
    };
  }

  async function read() {
    if (kept && now() - kept.at < keepFor) return kept.answer;
    const answer = await ask().catch((error) =>
      error.status === 401 || error.status === 403 ? { problem: "refused" } : error.status === 429 ? { problem: "limited" } : { problem: "no-answer" },
    );
    kept = { at: now(), answer };
    return answer;
  }

  return { read };
}
