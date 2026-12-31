/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// The admin page's numbers: the publisher's report (services/publisher/admin.mjs) and the Assistant's spend
// (services/agent, /api/agent/usage), and the meters, costs and warnings worked out from them.

import { msg, t } from "@/lib/i18n";
import { PUBLISHING_PLATFORMS } from "@/lib/social";
import { supabase } from "@/lib/supabase";

export type UsageRow = { day: string; network: string; kind: string; calls: number; failed: number; limited: number; units: number };
export type SeenLimit = { network: string; label: string; scope: string; used: number; limit: number; resetAt: string | null; seenAt: string };
/** refused_day: of failed_day, the ones a plan limit or the network's file size limit turned down (absent from older publishers). */
type Deliveries = { platform: string; sent_day: number; failed_day: number; refused_day?: number; sent_week: number; failed_week: number; waiting: number; overdue: number };

export type AdminReport = {
  at: string;
  deliveries: Deliveries[];
  busiest: { platform: string; posts: number }[];
  youtube_uploads_today: number;
  x_posts_month: number;
  x_links_month: number;
  x_owners: { user_id: string; level: number; posts: number; links: number }[];
  caption_seconds_month: number;
  people: number;
  people_week: number;
  plans: Record<string, number>;
  database_bytes: number;
  api_usage: UsageRow[];
  limits: SeenLimit[];
  networks: string[];
  health: { problems: string[]; lastPass: string | null };
  caps: { youtubeDailyUnits: number; youtubeDailyUploads?: number; xPostsByLevel: Record<string, number>; xLinksByLevel: Record<string, number>; xPostsPerDay: number };
  prices: { xPost: number; xLinkPost: number; captionHour: number };
  costs: { name: string; usd: number }[];
  /** Missing from a publisher older than the Server section. */
  server?: { machine: Machine | null; hetzner: HetznerServer | null };
  /** Instagram's and Threads' own count, for the fullest account asked about; null when Meta wasn't asked or didn't answer. */
  publishing?: Record<string, { checked: number; failed: number; posts: Quota | null }> | null;
  /** Null before its migration (supabase/migrations/*_conversion.sql) is applied. */
  conversion?: Conversion | null;
  /** Clip Studio's transcription; null before supabase/migrations/*_admin_scan_report.sql is applied. Free and trial seconds are a running total. */
  scans?: { scan_seconds_month: number; trial_scan_seconds: number } | null;
};

export type Funnel = { signed_up: number; connected: number; posted: number; trial: number; paid: number };

/** admin_conversion_report: people by the week they signed up (Monday, UTC, newest first), admins left out. */
export type Conversion = {
  weeks: (Funnel & { week: string })[];
  total: Funnel;
  trials_running: number;
  trials_ending_week: number;
  trials_ended_unpaid: number;
  paying: number;
  checkout_failures_week: number;
  checkout_failures_month: number;
  checkout_failure_last: { at: string; plan: string | null; message: string | null } | null;
};

type Quota = { used: number; total: number };

/** The box the publisher runs on, as it reports itself (services/publisher/machine.mjs). Sizes in bytes, uptime in seconds. */
export type Machine = {
  host: string;
  cores: number;
  load: number[];
  memory: { total: number; free: number };
  disk: { total: number; free: number } | null;
  uptime: number;
  services: { name: string; memory: number; max: number | null }[];
};

/** The server as Hetzner Cloud reports it; prices in `price.currency`, traffic in bytes, CPU in percent of the whole server. */
export type HetznerServer =
  | {
      problem?: undefined;
      name: string;
      status: string;
      type: string | null;
      cores: number | null;
      memoryGb: number | null;
      diskGb: number | null;
      location: string | null;
      traffic: { out: number | null; in: number | null; included: number | null };
      cpu: { average: number; peak: number } | null;
      backups: { window: string | null; count: number | null; latest: string | null; sizeGb: number };
      price: { currency: string; server: number; backups: number; ipv4: number; traffic: number; total: number } | null;
      /** The project's other servers, such as Clip Studio's own; missing from a publisher older than them. */
      others?: { name: string; status: string; type: string | null; cores: number | null; location: string | null; cpu: { average: number; peak: number } | null; price: number | null }[];
    }
  | { problem: "not-found" | "refused" | "limited" | "no-answer" };

/** hooksSpent and hooksBudget: Sonnet rewriting Clip Studio's hooks, on a day of its own (absent from older services). */
export type AgentUsage = { model: string; usdPerMillion: number; spent: number; budget: number; freeSpent: number; resetsAt: string | null; hooksSpent?: number; hooksBudget?: number };

/** The ElevenLabs plan behind Auto-captions (services/transcribe, /api/transcribe/usage). Credits are what ElevenLabs calls characters. */
export type ElevenLabsPlan =
  | { problem?: undefined; tier: string | null; status: string | null; used: number | null; limit: number | null; resetsAt: string | null }
  | { problem: "no-key" | "no-answer" | "no-permission" | "refused"; status?: number };

export type Meter = { label: string; used: number; limit: number; unit: "count" | "percent" | "bytes"; resetAt?: string | null };

export type NetworkSummary = {
  id: string;
  configured: boolean;
  calls: number;
  failed: number;
  limited: number;
  sent: number;
  failedPosts: number;
  refusedPosts: number;
  waiting: number;
  overdue: number;
  meters: Meter[];
};

/** Used when Meta's own count isn't there. Instagram's docs say 50 in some places and 100 in others: the lower. */
const ACCOUNT_POSTS_PER_DAY: Record<string, number> = { instagram: 50, threads: 250 };

/** At or past this share of a limit, the page says so at the top. */
export const NEAR = 0.8;

const LIMIT_LABELS: Record<string, string> = {
  app: msg("App rate limit, this hour"),
  pages: msg("Pages rate limit, this hour"),
  instagram: msg("Instagram rate limit, this hour"),
  "posts-24h": msg("App posts, 24 hours"),
  "account-posts-24h": msg("Last account's posts, 24 hours"),
  "account-points": msg("Last account's rate limit"),
};

const PACIFIC = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit" });

/** As the publisher counts them: YouTube by its quota day (from midnight Pacific), the rest by UTC day. */
export function dayOf(network: string, at: string | number): string {
  const time = typeof at === "string" ? Date.parse(at) : at;
  return network === "youtube" ? PACIFIC.format(time) : new Date(time).toISOString().slice(0, 10);
}

function today(report: AdminReport, network: string) {
  const day = dayOf(network, report.at);
  const rows = report.api_usage.filter((row) => row.network === network && row.day === day);
  const uploads = rows.filter((row) => row.kind === "insert").reduce((total, row) => total + Number(row.calls ?? 0), 0);
  const sum = (name: "calls" | "failed" | "limited" | "units") => rows.reduce((total, row) => total + Number(row[name] ?? 0), 0);
  return { calls: sum("calls"), failed: sum("failed"), limited: sum("limited"), units: sum("units"), uploads };
}

export function networkSummaries(report: AdminReport): NetworkSummary[] {
  return PUBLISHING_PLATFORMS.map((id) => {
    const counted = today(report, id);
    const delivered = report.deliveries.find((row) => row.platform === id);
    const meters: Meter[] = [];
    if (id === "youtube") {
      meters.push({ label: msg("Quota today"), used: counted.units, limit: report.caps.youtubeDailyUnits, unit: "count" });
      // Starting an upload draws on a bucket of its own, for the whole app.
      meters.push({ label: msg("Uploads today, whole app"), used: counted.uploads, limit: report.caps.youtubeDailyUploads ?? 100, unit: "count" });
    }
    for (const seen of report.limits.filter((limit) => limit.network === id)) {
      meters.push({ label: LIMIT_LABELS[seen.label] ?? seen.label, used: seen.used, limit: seen.limit, unit: seen.limit === 100 && seen.scope !== "account" ? "percent" : "count", resetAt: seen.resetAt });
    }
    const live = report.publishing?.[id];
    if (live?.posts) {
      meters.push({ label: msg("Fullest account's posts, 24 hours"), used: live.posts.used, limit: live.posts.total, unit: "count" });
    } else if (ACCOUNT_POSTS_PER_DAY[id]) {
      meters.push({ label: msg("Busiest account, 24 hours (estimate)"), used: report.busiest.find((row) => row.platform === id)?.posts ?? 0, limit: ACCOUNT_POSTS_PER_DAY[id], unit: "count" });
    }
    const refused = Number(delivered?.refused_day ?? 0);
    return {
      id,
      configured: report.networks.includes(id),
      calls: counted.calls,
      failed: counted.failed,
      limited: counted.limited,
      sent: Number(delivered?.sent_day ?? 0),
      failedPosts: Math.max(0, Number(delivered?.failed_day ?? 0) - refused),
      refusedPosts: refused,
      waiting: Number(delivered?.waiting ?? 0),
      overdue: Number(delivered?.overdue ?? 0),
      meters,
    };
  });
}

export type Health = { level: "ok" | "near" | "broken" | "idle"; text: string };

/** One word on how a network is doing today, worst first. A plan limit turning posts down isn't the network failing. */
export function networkHealth(network: NetworkSummary): Health {
  if (!network.configured) return { level: "idle", text: msg("Not set up") };
  if (network.overdue) return { level: "broken", text: msg("Late") };
  if (network.failedPosts && network.failedPosts >= network.sent) return { level: "broken", text: msg("Failing") };
  if (network.failedPosts) return { level: "near", text: msg("Some failed") };
  if (network.limited) return { level: "near", text: msg("Hitting limits") };
  if (network.failed) return { level: "near", text: msg("Some calls failed") };
  if (network.sent || network.waiting) return { level: "ok", text: msg("Working") };
  if (network.refusedPosts) return { level: "idle", text: msg("Only turned down") };
  return { level: "idle", text: msg("Quiet today") };
}

/** Load over the last 5 minutes against the cores, memory and disk in use. */
export function machineMeters(machine: Machine): Meter[] {
  const meters: Meter[] = [{ label: msg("Load, last 5 minutes"), used: ((machine.load[1] ?? 0) / (machine.cores || 1)) * 100, limit: 100, unit: "percent" }];
  meters.push({ label: msg("Memory in use"), used: machine.memory.total - machine.memory.free, limit: machine.memory.total, unit: "bytes" });
  if (machine.disk) meters.push({ label: msg("Disk in use"), used: machine.disk.total - machine.disk.free, limit: machine.disk.total, unit: "bytes" });
  return meters;
}

/** X bills a post with a link at its own price, not on top of a plain post's. Every X post has an "x" row; one with a link also has an "xlink" row. */
export function xSpend(report: Pick<AdminReport, "x_posts_month" | "x_links_month" | "prices">): number {
  const links = Math.min(report.x_links_month, report.x_posts_month);
  return (report.x_posts_month - links) * report.prices.xPost + links * report.prices.xLinkPost;
}

export const captionSpend = (report: Pick<AdminReport, "caption_seconds_month" | "prices">) => (Number(report.caption_seconds_month) / 3600) * report.prices.captionHour;

export const agentSpend = (agent: AgentUsage) => (agent.spent / 1_000_000) * agent.usdPerMillion;
export const hooksSpend = (agent: AgentUsage) => ((agent.hooksSpent ?? 0) / 1_000_000) * agent.usdPerMillion;

const share = (meter: Pick<Meter, "used" | "limit">) => (meter.limit > 0 ? meter.used / meter.limit : 0);

export type Gauge = { source: string; meter: Meter };

/** Every limit the page knows of that something is using, fullest first. */
export function gauges(report: AdminReport, networks: NetworkSummary[], agent: AgentUsage | null, elevenLabs: ElevenLabsPlan | null = null): Gauge[] {
  const all: Gauge[] = [];
  for (const network of networks) for (const meter of network.meters) all.push({ source: NETWORK_NAMES[network.id] ?? network.id, meter });
  const owners = report.x_owners.map((owner) => ({ ...owner, cap: report.caps.xPostsByLevel[String(owner.level)] ?? 0 })).filter((owner) => owner.cap);
  const owner = owners.sort((a, b) => b.posts / b.cap - a.posts / a.cap)[0];
  if (owner) all.push({ source: "X", meter: { label: msg("Fullest owner's posts, 30 days"), used: owner.posts, limit: owner.cap, unit: "count" } });
  if (elevenLabs && !elevenLabs.problem && elevenLabs.used !== null && elevenLabs.limit) {
    all.push({ source: "ElevenLabs", meter: { label: msg("Credits this period"), used: elevenLabs.used, limit: elevenLabs.limit, unit: "count", resetAt: elevenLabs.resetsAt } });
  }
  if (agent && agent.budget) all.push({ source: msg("Assistant"), meter: { label: msg("Spending cap today"), used: (agent.spent / agent.budget) * 100, limit: 100, unit: "percent", resetAt: agent.resetsAt } });
  if (agent?.hooksBudget) all.push({ source: msg("Clip hooks"), meter: { label: msg("Spending cap today"), used: ((agent.hooksSpent ?? 0) / agent.hooksBudget) * 100, limit: 100, unit: "percent" } });
  const machine = report.server?.machine;
  if (machine) {
    for (const meter of machineMeters(machine)) all.push({ source: msg("Server"), meter });
    for (const service of machine.services) {
      if (service.max) all.push({ source: msg("Server"), meter: { label: service.name, used: service.memory, limit: service.max, unit: "bytes" } });
    }
  }
  const hetzner = report.server?.hetzner;
  if (hetzner && !hetzner.problem && hetzner.traffic.out !== null && hetzner.traffic.included) {
    all.push({ source: "Hetzner", meter: { label: msg("Traffic out this month"), used: hetzner.traffic.out, limit: hetzner.traffic.included, unit: "bytes" } });
  }
  return all.filter(({ meter }) => meter.used > 0 && meter.limit > 0).sort((a, b) => share(b.meter) - share(a.meter));
}

/** "broken": something failed or is late. "near": a limit is close to full. */
export type Warning = { text: string; level: "broken" | "near" };

/** Anything at or near a limit, failing or late, most pressing first. */
export function attention(report: AdminReport, networks: NetworkSummary[], agent: AgentUsage | null, elevenLabs: ElevenLabsPlan | null = null): string[] {
  return warnings(report, networks, agent, elevenLabs).map((warning) => warning.text);
}

export function warnings(report: AdminReport, networks: NetworkSummary[], agent: AgentUsage | null, elevenLabs: ElevenLabsPlan | null = null): Warning[] {
  const found: { weight: number; text: string; level: Warning["level"] }[] = [];
  const name = (id: string) => NETWORK_NAMES[id] ?? id;
  for (const problem of report.health.problems) found.push({ weight: 3, level: "broken", text: t("Publisher: {problem}", { problem }) });
  const failed = report.conversion?.checkout_failures_week ?? 0;
  if (failed) {
    found.push({ weight: 4, level: "broken", text: t("Checkout: {count} failed in the last 7 days. Last: {message}", { count: failed, message: report.conversion?.checkout_failure_last?.message ?? "" }) });
  }
  for (const network of networks) {
    if (network.overdue) found.push({ weight: 3, level: "broken", text: t("{network}: {count, plural, one {# post is} other {# posts are}} over 15 minutes late", { network: name(network.id), count: network.overdue }) });
    for (const meter of network.meters) {
      if (share(meter) >= NEAR) found.push({ weight: 2 + share(meter), level: "near", text: t("{network}: {label} at {percent}", { network: name(network.id), label: t(meter.label), percent: percent(share(meter)) }) });
    }
    if (network.limited) found.push({ weight: 2, level: "near", text: t("{network} refused {count, plural, one {# call} other {# calls}} for a limit today", { network: name(network.id), count: network.limited }) });
    if (network.failedPosts && network.failedPosts >= network.sent) {
      found.push({ weight: 1, level: "broken", text: t("{network}: {failed} posts failed and {sent} went out in 24 hours", { network: name(network.id), failed: network.failedPosts, sent: network.sent }) });
    }
  }
  for (const owner of report.x_owners) {
    const cap = report.caps.xPostsByLevel[String(owner.level)] ?? 0;
    if (cap && owner.posts / cap >= NEAR) found.push({ weight: 1, level: "near", text: t("X: one owner has used {posts} of their {cap} posts this month", { posts: owner.posts, cap }) });
  }
  if (elevenLabs && !elevenLabs.problem && elevenLabs.used !== null && elevenLabs.limit && elevenLabs.used / elevenLabs.limit >= NEAR) {
    found.push({ weight: 2 + elevenLabs.used / elevenLabs.limit, level: "near", text: t("ElevenLabs: {percent} of this period's credits used", { percent: percent(elevenLabs.used / elevenLabs.limit) }) });
  }
  const machine = report.server?.machine;
  if (machine) {
    for (const meter of machineMeters(machine)) {
      if (share(meter) >= NEAR) found.push({ weight: 2 + share(meter), level: "near", text: t("Server: {label} at {percent}", { label: t(meter.label), percent: percent(share(meter)) }) });
    }
    for (const service of machine.services) {
      if (service.max && service.memory / service.max >= NEAR) {
        found.push({ weight: 2, level: "near", text: t("Server: {service} is using {percent} of its memory cap", { service: service.name, percent: percent(service.memory / service.max) }) });
      }
    }
  }
  const hetzner = report.server?.hetzner;
  if (hetzner && !hetzner.problem && hetzner.traffic.out !== null && hetzner.traffic.included && hetzner.traffic.out / hetzner.traffic.included >= NEAR) {
    found.push({ weight: 1, level: "near", text: t("Hetzner: {percent} of this month's included traffic used", { percent: percent(hetzner.traffic.out / hetzner.traffic.included) }) });
  }
  if (agent && agent.budget && agent.spent / agent.budget >= NEAR) found.push({ weight: 2, level: "near", text: t("Assistant: {percent} of today's spending cap used", { percent: percent(agent.spent / agent.budget) }) });
  return found.sort((a, b) => b.weight - a.weight).map(({ text, level }) => ({ text, level }));
}

export const NETWORK_NAMES: Record<string, string> = {
  youtube: "YouTube",
  tiktok: "TikTok",
  instagram: "Instagram",
  facebook: "Facebook",
  threads: "Threads",
  x: "X",
  linkedin: "LinkedIn",
  bluesky: "Bluesky",
};

export const percent = (value: number) => `${Math.round(value * 100)}%`;

async function bearer(): Promise<string> {
  const session = supabase ? (await supabase.auth.getSession()).data.session : null;
  if (!session) throw new Error(t("Sign in to see this page."));
  return `Bearer ${session.access_token}`;
}

export async function isAdmin(): Promise<boolean> {
  if (!supabase) return false;
  const { data, error } = await supabase.rpc("is_admin");
  return !error && data === true;
}

export async function loadReport(): Promise<AdminReport> {
  const response = await fetch("/api/publisher/admin/report", { method: "POST", headers: { Authorization: await bearer(), "Content-Type": "application/json" }, body: "{}" });
  const body = await response.json().catch(() => null);
  if (response.status === 404) throw new Error(t("Only admins can see this page. If you're one, the publisher may need updating."));
  if (!response.ok || !body) throw new Error(body?.error || t("The publisher didn't answer ({status}).", { status: response.status }));
  return body as AdminReport;
}

/** Null when the Assistant isn't running or doesn't answer: the rest of the page doesn't wait on it. */
export async function loadAgentUsage(): Promise<AgentUsage | null> {
  const response = await fetch("/api/agent/usage", { headers: { Authorization: await bearer() } }).catch(() => null);
  if (!response?.ok) return null;
  return (await response.json().catch(() => null)) as AgentUsage | null;
}

/** Null when the captions service doesn't answer: the rest of the page doesn't wait on it. */
export async function loadElevenLabs(): Promise<ElevenLabsPlan | null> {
  const response = await fetch("/api/transcribe/usage", { headers: { Authorization: await bearer() } }).catch(() => null);
  if (!response?.ok) return null;
  return (await response.json().catch(() => null)) as ElevenLabsPlan | null;
}
