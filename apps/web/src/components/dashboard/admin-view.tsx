/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { For, Match, Show, Switch, createResource, type JSX } from "solid-js";

import { PlatformLogo } from "@/components/publish/controls";
import { Button } from "@/components/ui/button";
import {
  NEAR,
  NETWORK_NAMES,
  agentSpend,
  hooksSpend,
  attention,
  captionSpend,
  gauges,
  loadAgentUsage,
  loadElevenLabs,
  loadReport,
  machineMeters,
  monthlyRevenue,
  networkSummaries,
  xSpend,
  type AdminReport,
  type AgentUsage,
  type Conversion,
  type ElevenLabsPlan,
  type Funnel,
  type HetznerServer,
  type Machine,
  type Meter,
  type NetworkSummary,
} from "@/lib/admin";
import { intlLocale, msg, t } from "@/lib/i18n";
import { formatPrice, planOfLevel } from "@/lib/plans";
import { formatBytes } from "@/lib/social-media";
import type { PlatformId } from "@/lib/social";

import { DashboardScrollView, DashboardSurfaceCard, DashboardSurfaceSection, DashboardTitledSection } from "./shared";

const count = (value: number) => new Intl.NumberFormat(intlLocale()).format(Math.round(value));
const usd = (value: number) => new Intl.NumberFormat(intlLocale(), { style: "currency", currency: "USD", maximumFractionDigits: value < 10 ? 2 : 0 }).format(value);
const size = (bytes: number) =>
  bytes >= 1e12 ? new Intl.NumberFormat(intlLocale(), { style: "unit", unit: "terabyte", unitDisplay: "short", maximumFractionDigits: 1 }).format(bytes / 1e12) : formatBytes(bytes);
const time = (iso: string) => new Intl.DateTimeFormat(intlLocale(), { hour: "numeric", minute: "2-digit" }).format(new Date(iso));

function Bar(props: { used: number; limit: number }) {
  const ratio = () => (props.limit > 0 ? props.used / props.limit : 0);
  return (
    <div class="flex h-1.5 w-full overflow-hidden rounded-full bg-muted">
      <span class={ratio() >= NEAR ? "bg-destructive" : "bg-primary"} style={{ width: `${Math.min(100, ratio() * 100)}%` }} />
    </div>
  );
}

function MeterRow(props: { meter: Meter; source?: string }) {
  const value = () => {
    if (props.meter.unit === "percent") return `${Math.round(props.meter.used)}%`;
    const format = props.meter.unit === "bytes" ? size : count;
    return t("{used} of {limit}", { used: format(props.meter.used), limit: format(props.meter.limit) });
  };
  return (
    <div class="flex flex-col gap-1.5">
      <div class="flex items-baseline justify-between gap-3 text-xs">
        <span class="min-w-0 truncate text-muted-foreground">
          <Show when={props.source}>
            <span class="text-foreground">{props.source}</span> ·{" "}
          </Show>
          {t(props.meter.label)}
        </span>
        <span class="shrink-0 text-foreground tabular-nums">{value()}</span>
      </div>
      <Bar used={props.meter.used} limit={props.meter.limit} />
    </div>
  );
}

function Row(props: { label: string; value: string; hint?: string }) {
  return (
    <div class="flex items-baseline justify-between gap-3 text-xs">
      <span class="min-w-0 text-muted-foreground">
        {props.label}
        <Show when={props.hint}>
          <span class="text-muted-foreground/70"> · {props.hint}</span>
        </Show>
      </span>
      <span class="shrink-0 text-foreground tabular-nums">{props.value}</span>
    </div>
  );
}

function NetworkCard(props: { network: NetworkSummary }) {
  const network = () => props.network;
  return (
    <DashboardSurfaceCard class="flex flex-col gap-3">
      <div class="flex items-center gap-2">
        <PlatformLogo id={network().id as PlatformId} class="size-5" />
        <span class="min-w-0 flex-1 truncate text-sm font-medium text-foreground">{NETWORK_NAMES[network().id] ?? network().id}</span>
        <Show when={!network().configured}>
          <span class="shrink-0 text-xs text-muted-foreground">{t("Not set up")}</span>
        </Show>
      </div>
      <div class="flex flex-col gap-1">
        <Row label={t("Calls today")} value={count(network().calls)} />
        <Row label={t("Failed or no answer")} value={count(network().failed)} />
        <Row label={t("Refused for a limit")} value={count(network().limited)} />
        <Row label={t("Posts in 24 hours")} value={t("{sent} sent, {failed} failed", { sent: count(network().sent), failed: count(network().failedPosts) })} />
        <Show when={network().refusedPosts}>
          <Row label={t("Turned down by plan limits, 24 hours")} value={count(network().refusedPosts)} />
        </Show>
        <Row label={t("Waiting to send")} value={count(network().waiting)} />
      </div>
      <Show when={network().meters.length}>
        <div class="flex flex-col gap-2.5 border-t border-border-strong pt-3">
          <For each={network().meters}>{(meter) => <MeterRow meter={meter} />}</For>
        </div>
      </Show>
    </DashboardSurfaceCard>
  );
}

function CostsSection(props: { report: AdminReport; agent: AgentUsage | null }) {
  const x = () => xSpend(props.report);
  const captions = () => captionSpend(props.report);
  const fixed = () => props.report.costs.reduce((total, cost) => total + cost.usd, 0);
  const total = () => x() + captions() + fixed();
  const revenue = () => monthlyRevenue(props.report.plans);
  return (
    <DashboardSurfaceSection title={t("Costs this month")} description={t("Estimated from what plan.video counted, at each provider's list price. Check the providers' own dashboards for the bill.")}>
      <div class="flex flex-col gap-1">
        <Row label={t("X posts")} hint={t("{posts} posts, {links} with links", { posts: count(props.report.x_posts_month), links: count(props.report.x_links_month) })} value={usd(x())} />
        <Row label={t("Auto-captions")} hint={t("{hours} hours", { hours: (Number(props.report.caption_seconds_month) / 3600).toFixed(1) })} value={usd(captions())} />
        <For each={props.report.costs}>{(cost) => <Row label={cost.name} value={usd(cost.usd)} />}</For>
      </div>
      <div class="flex flex-col gap-1 border-t border-border-strong pt-3">
        <Row label={t("Total so far")} value={usd(total())} />
        <Row label={t("Paid plans, a month")} hint={t("if everyone paid monthly")} value={formatPrice(revenue())} />
      </div>
      <Show when={!props.report.costs.length}>
        <p class="text-xs text-muted-foreground">{t("Add fixed costs such as the server with ADMIN_MONTHLY_COSTS in publisher.env, like Server=8,Database=25.")}</p>
      </Show>
      <div class="flex flex-col gap-2.5 border-t border-border-strong pt-3">
        <Show
          when={props.agent}
          fallback={<p class="text-xs text-muted-foreground">{t("The Assistant's spending isn't available: the Assistant service didn't answer.")}</p>}
        >
          {(agent) => (
            <>
              <MeterRow meter={{ label: t("Assistant, share of today's spending cap"), used: agent().budget ? (agent().spent / agent().budget) * 100 : 0, limit: 100, unit: "percent" }} />
              <Row label={t("Assistant today, in dollars")} hint={t("cap {cap}", { cap: usd((agent().budget / 1_000_000) * agent().usdPerMillion) })} value={usd(agentSpend(agent()))} />
              <Show when={agent().hooksBudget}>
                {(cap) => (
                  <>
                    <MeterRow meter={{ label: t("Clip hooks, share of today's spending cap"), used: ((agent().hooksSpent ?? 0) / cap()) * 100, limit: 100, unit: "percent" }} />
                    <Row
                      label={t("Clip hooks today, in dollars")}
                      hint={t("Sonnet, cap {cap}; past it, clips keep their first hooks", { cap: usd((cap() / 1_000_000) * agent().usdPerMillion) })}
                      value={usd(hooksSpend(agent()))}
                    />
                  </>
                )}
              </Show>
            </>
          )}
        </Show>
      </div>
    </DashboardSurfaceSection>
  );
}

const date = (iso: string) => new Intl.DateTimeFormat(intlLocale(), { day: "numeric", month: "short" }).format(new Date(iso));

const ELEVENLABS_PROBLEMS = {
  "no-key": msg("ELEVENLABS_API_KEY isn't set in transcribe.env, so Auto-captions is off."),
  "no-answer": msg("ElevenLabs didn't answer. Try Refresh in a moment."),
  "no-permission": msg("The ElevenLabs key can't read its plan. In ElevenLabs → API keys, edit the key and give it User: Read (user_read)."),
  refused: msg("ElevenLabs didn't give its plan right now. Try Refresh in a moment."),
} as const;

function ElevenLabsSection(props: { report: AdminReport; plan: ElevenLabsPlan | null }) {
  const hours = (seconds: number | undefined) => t("{hours} hours", { hours: (Number(seconds ?? 0) / 3600).toFixed(1) });
  return (
    <DashboardSurfaceSection title="ElevenLabs" description={t("The plan behind Auto-captions and Clip Studio, as ElevenLabs reports it. Credits are spent as audio is transcribed.")}>
      <Switch>
        <Match when={!props.plan}>
          <p class="text-xs text-muted-foreground">{t("The captions service didn't answer.")}</p>
        </Match>
        <Match when={props.plan?.problem}>{(problem) => <p class="text-xs text-muted-foreground">{t(ELEVENLABS_PROBLEMS[problem()])}</p>}</Match>
        <Match when={props.plan && !props.plan.problem ? props.plan : null}>
          {(plan) => (
            <>
              <Show when={plan().used !== null && plan().limit !== null}>
                <MeterRow meter={{ label: t("Credits this period"), used: plan().used ?? 0, limit: plan().limit ?? 0, unit: "count" }} />
              </Show>
              <div class="flex flex-col gap-1">
                <Show when={plan().tier}>{(tier) => <Row label={t("Plan")} value={plan().status ? `${tier()} · ${plan().status}` : tier()} />}</Show>
                <Show when={plan().resetsAt}>{(at) => <Row label={t("Credits reset")} value={date(at())} />}</Show>
              </div>
            </>
          )}
        </Match>
      </Switch>
      <div class="flex flex-col gap-1 border-t border-border-strong pt-3">
        <Row label={t("Auto-captions this month")} hint={t("all accounts, as plan.video counted")} value={hours(props.report.caption_seconds_month)} />
        <Show when={props.report.scans}>
          {(scans) => (
            <>
              <Row label={t("Clip Studio scans this month")} hint={t("paid plans")} value={hours(scans().scan_seconds_month)} />
              <Row label={t("Clip Studio scans before paying")} hint={t("Free and trials, all time")} value={hours(scans().trial_scan_seconds)} />
            </>
          )}
        </Show>
      </div>
    </DashboardSurfaceSection>
  );
}

const uptime = (seconds: number) =>
  seconds >= 86_400 ? t("{count, plural, one {# day} other {# days}}", { count: Math.floor(seconds / 86_400) }) : t("{count, plural, one {# hour} other {# hours}}", { count: Math.floor(seconds / 3600) });

function ServerSection(props: { machine: Machine | null }) {
  return (
    <DashboardSurfaceSection title={t("Server")} description={t("The machine plan.video runs on, as it reports itself.")}>
      <Show when={props.machine} fallback={<p class="text-xs text-muted-foreground">{t("The publisher couldn't read the machine it runs on.")}</p>}>
        {(machine) => (
          <>
            <div class="flex flex-col gap-2.5">
              <For each={machineMeters(machine())}>{(meter) => <MeterRow meter={meter} />}</For>
            </div>
            <div class="flex flex-col gap-1">
              <Row label={t("Load")} hint={t("1, 5 and 15 minutes, on {count} cores", { count: machine().cores })} value={machine().load.map((load) => load.toFixed(2)).join(" · ")} />
              <Row label={t("Running for")} value={uptime(machine().uptime)} />
            </div>
            <Show when={machine().services.length}>
              <div class="flex flex-col gap-2.5 border-t border-border-strong pt-3">
                <For each={machine().services}>
                  {(service) => (
                    <Show when={service.max} fallback={<Row label={service.name} value={formatBytes(service.memory)} />}>
                      {(max) => <MeterRow meter={{ label: service.name, used: service.memory, limit: max(), unit: "bytes" }} />}
                    </Show>
                  )}
                </For>
              </div>
            </Show>
          </>
        )}
      </Show>
    </DashboardSurfaceSection>
  );
}

const HETZNER_PROBLEMS = {
  "not-found": msg("The Hetzner project has no server named like this one. Set HETZNER_SERVER_ID in publisher.env to the server's ID."),
  refused: msg("Hetzner refused the token. Make a new read-only one in the Hetzner Cloud Console → Security → API tokens."),
  limited: msg("The token has used up Hetzner's hourly limit. Try Refresh later."),
  "no-answer": msg("Hetzner didn't answer. Try Refresh in a moment."),
} as const;

const HETZNER_STATUS: Record<string, string> = {
  running: msg("Running"),
  off: msg("Off"),
  starting: msg("Starting"),
  stopping: msg("Stopping"),
  initializing: msg("Setting up"),
  migrating: msg("Moving"),
  rebuilding: msg("Rebuilding"),
  deleting: msg("Being deleted"),
};

function HetznerSection(props: { hetzner: HetznerServer | null }) {
  const money = (value: number, currency: string) => new Intl.NumberFormat(intlLocale(), { style: "currency", currency, maximumFractionDigits: 2 }).format(value);
  return (
    <DashboardSurfaceSection title="Hetzner" description={t("The servers as Hetzner Cloud reports them: plans, traffic, backups and the monthly bill.")}>
      <Switch>
        <Match when={!props.hetzner}>
          <p class="text-xs text-muted-foreground">{t("Add a read-only Hetzner Cloud API token as HETZNER_API_TOKEN in publisher.env to see the server's plan, traffic, backups and bill.")}</p>
        </Match>
        <Match when={props.hetzner?.problem}>{(problem) => <p class="text-xs text-muted-foreground">{t(HETZNER_PROBLEMS[problem()])}</p>}</Match>
        <Match when={props.hetzner && !props.hetzner.problem ? props.hetzner : null}>
          {(server) => (
            <>
              <Show when={server().traffic.out !== null && server().traffic.included}>
                <MeterRow meter={{ label: t("Traffic out this month"), used: server().traffic.out ?? 0, limit: server().traffic.included ?? 0, unit: "bytes" }} />
              </Show>
              <div class="flex flex-col gap-1">
                <Row label={server().name} hint={[server().type, server().location].filter(Boolean).join(" · ")} value={HETZNER_STATUS[server().status] ? t(HETZNER_STATUS[server().status]) : server().status} />
                <Show when={server().cores !== null}>
                  <Row
                    label={t("Plan")}
                    value={t("{cores} vCPU, {memory} GB memory, {disk} GB disk", { cores: server().cores ?? 0, memory: server().memoryGb ?? 0, disk: server().diskGb ?? 0 })}
                  />
                </Show>
                <Show when={server().cpu}>
                  {(cpu) => <Row label={t("CPU, last 24 hours")} value={t("{average} average, {peak} peak", { average: `${Math.round(cpu().average)}%`, peak: `${Math.round(cpu().peak)}%` })} />}
                </Show>
                <Show when={server().traffic.in !== null}>
                  <Row label={t("Traffic in this month")} value={size(server().traffic.in ?? 0)} />
                </Show>
                <Row
                  label={t("Backups")}
                  value={
                    !server().backups.window
                      ? t("Off")
                      : server().backups.latest
                        ? t("{count} kept, latest {date}", { count: server().backups.count ?? 0, date: date(server().backups.latest ?? "") })
                        : t("On")
                  }
                />
              </div>
              <Show when={server().others?.length}>
                <div class="flex flex-col gap-1 border-t border-border-strong pt-3">
                  <For each={server().others}>
                    {(other) => (
                      <Row
                        label={other.name}
                        hint={[other.type, other.location, other.status === "running" && other.cpu ? t("CPU, last 24 hours") : null].filter(Boolean).join(" · ")}
                        value={
                          other.status === "running" && other.cpu
                            ? t("{average} average, {peak} peak", { average: `${Math.round(other.cpu.average)}%`, peak: `${Math.round(other.cpu.peak)}%` })
                            : HETZNER_STATUS[other.status]
                              ? t(HETZNER_STATUS[other.status])
                              : other.status
                        }
                      />
                    )}
                  </For>
                </div>
              </Show>
              <Show when={server().price}>
                {(price) => (
                  <div class="flex flex-col gap-1 border-t border-border-strong pt-3">
                    <Row label={server().type ?? t("Server")} value={money(price().server, price().currency)} />
                    <Show when={price().backups}>
                      <Row label={t("Backups")} value={money(price().backups, price().currency)} />
                    </Show>
                    <Show when={price().ipv4}>
                      <Row label={t("IPv4 address")} value={money(price().ipv4, price().currency)} />
                    </Show>
                    <Show when={price().traffic}>
                      <Row label={t("Traffic past what's included")} value={money(price().traffic, price().currency)} />
                    </Show>
                    <For each={(server().others ?? []).filter((other) => other.price !== null)}>
                      {(other) => <Row label={other.name} value={money(other.price ?? 0, price().currency)} />}
                    </For>
                    <Row
                      label={t("A month")}
                      hint={t("at Hetzner's list price")}
                      value={money(price().total + (server().others ?? []).reduce((total, other) => total + (other.price ?? 0), 0), price().currency)}
                    />
                  </div>
                )}
              </Show>
            </>
          )}
        </Match>
      </Switch>
    </DashboardSurfaceSection>
  );
}

function CapsSection(props: { report: AdminReport }) {
  const cap = (table: Record<string, number>, level: number) => table[String(level)] ?? 0;
  return (
    <DashboardSurfaceSection title={t("Closest to their X caps")} description={t("Posts each owner sent to X in the last 30 days, against their plan's cap.")}>
      <Show when={props.report.x_owners.length} fallback={<p class="text-xs text-muted-foreground">{t("Nobody has posted to X in the last 30 days.")}</p>}>
        <For each={props.report.x_owners}>
          {(owner) => (
            <div class="flex flex-col gap-1.5">
              <div class="flex items-baseline justify-between gap-3 text-xs">
                <span class="min-w-0 truncate text-muted-foreground">
                  <span class="font-mono">{owner.user_id.slice(0, 8)}</span> · {t(planOfLevel(owner.level).name)}
                </span>
                <span class="shrink-0 text-foreground tabular-nums">
                  {t("{posts} of {cap} posts, {links} of {linkCap} with links", {
                    posts: count(owner.posts),
                    cap: count(cap(props.report.caps.xPostsByLevel, owner.level)),
                    links: count(owner.links),
                    linkCap: count(cap(props.report.caps.xLinksByLevel, owner.level)),
                  })}
                </span>
              </div>
              <Bar used={owner.posts} limit={cap(props.report.caps.xPostsByLevel, owner.level)} />
            </div>
          )}
        </For>
      </Show>
    </DashboardSurfaceSection>
  );
}

const weekOf = (day: string) => new Intl.DateTimeFormat(intlLocale(), { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(day));
const dateTime = (iso: string) => new Intl.DateTimeFormat(intlLocale(), { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(new Date(iso));

const FUNNEL = [
  { key: "signed_up", label: msg("Signed up") },
  { key: "connected", label: msg("Connected") },
  { key: "posted", label: msg("Posted") },
  { key: "trial", label: msg("Trial") },
  { key: "paid", label: msg("Paid") },
] as const;

function FunnelRow(props: { label: string; funnel: Funnel; total?: boolean }) {
  const part = (value: number) => (props.funnel.signed_up ? `${Math.round((value / props.funnel.signed_up) * 100)}%` : "");
  return (
    <tr class={props.total ? "border-t border-border-strong text-foreground" : "border-t border-border text-foreground"}>
      <td class="py-1.5 pr-3 text-muted-foreground">{props.label}</td>
      <For each={FUNNEL}>
        {(step) => (
          <td class="py-1.5 pl-3 text-right">
            {count(props.funnel[step.key])}
            <Show when={step.key !== "signed_up" && props.funnel[step.key]}>
              <span class="ml-1 text-muted-foreground/70">{part(props.funnel[step.key])}</span>
            </Show>
          </td>
        )}
      </For>
    </tr>
  );
}

function ConversionSection(props: { conversion: Conversion | null | undefined }) {
  return (
    <DashboardSurfaceSection
      title={t("Conversion")}
      description={t("People by the week they signed up, and how many have since connected an account, had a post go out, started a free trial and paid. Weeks start on Monday, UTC. Admins aren't counted.")}
    >
      <Show when={props.conversion} fallback={<p class="text-xs text-muted-foreground">{t("Apply the conversion migration in Supabase to see sign-ups, trials and payments here.")}</p>}>
        {(conversion) => (
          <>
            <div class="overflow-x-auto">
              <table class="w-full min-w-[460px] text-xs tabular-nums">
                <thead>
                  <tr class="text-muted-foreground">
                    <th class="py-1.5 pr-3 text-left font-normal">{t("Week")}</th>
                    <For each={FUNNEL}>{(step) => <th class="py-1.5 pl-3 text-right font-normal">{t(step.label)}</th>}</For>
                  </tr>
                </thead>
                <tbody>
                  <For each={conversion().weeks}>{(week) => <FunnelRow label={weekOf(week.week)} funnel={week} />}</For>
                  <FunnelRow label={t("All time")} funnel={conversion().total} total />
                </tbody>
              </table>
            </div>
            <div class="flex flex-col gap-1 border-t border-border-strong pt-3">
              <Row label={t("Paying now")} value={count(conversion().paying)} />
              <Row
                label={t("Trials running")}
                hint={t("{count, plural, one {# ends} other {# end}} in the next 7 days", { count: conversion().trials_ending_week })}
                value={count(conversion().trials_running)}
              />
              <Row label={t("Trials that ended without paying")} value={count(conversion().trials_ended_unpaid)} />
              <Row
                label={t("Checkouts that failed, last 7 days")}
                hint={t("{count} in 30 days", { count: conversion().checkout_failures_month })}
                value={count(conversion().checkout_failures_week)}
              />
              <Show when={conversion().checkout_failure_last}>
                {(last) => <Row label={t("Last failed checkout")} hint={last().message ?? undefined} value={dateTime(last().at)} />}
              </Show>
            </div>
          </>
        )}
      </Show>
    </DashboardSurfaceSection>
  );
}

function PeopleSection(props: { report: AdminReport }) {
  return (
    <DashboardSurfaceSection title={t("People")}>
      <div class="flex flex-col gap-1">
        <Row label={t("Accounts")} value={count(props.report.people)} />
        <Row label={t("New this week")} value={count(props.report.people_week)} />
        <For each={[1, 2, 3, 4]}>{(level) => <Row label={t(planOfLevel(level).name)} value={count(props.report.plans[String(level)] ?? 0)} />}</For>
      </div>
      <div class="flex flex-col gap-1 border-t border-border-strong pt-3">
        <Row label={t("Database size")} value={formatBytes(Number(props.report.database_bytes))} />
        <Row label={t("YouTube uploads today")} value={count(props.report.youtube_uploads_today)} />
      </div>
    </DashboardSurfaceSection>
  );
}

function Report(props: { report: AdminReport; agent: AgentUsage | null; elevenLabs: ElevenLabsPlan | null; refresh: JSX.Element }) {
  const networks = () => networkSummaries(props.report);
  const warnings = () => attention(props.report, networks(), props.agent, props.elevenLabs);
  const closest = () => gauges(props.report, networks(), props.agent, props.elevenLabs).slice(0, 6);
  return (
    <>
      <DashboardTitledSection title={t("Needs attention")} description={t("Updated {time}.", { time: time(props.report.at) })} action={props.refresh}>
        <DashboardSurfaceCard class="flex flex-col gap-2">
          <Show when={warnings().length} fallback={<p class="text-xs text-muted-foreground">{t("Nothing is near a limit, late or failing.")}</p>}>
            <For each={warnings()}>{(warning) => <p class="text-xs text-destructive">{warning}</p>}</For>
          </Show>
        </DashboardSurfaceCard>
      </DashboardTitledSection>
      <ConversionSection conversion={props.report.conversion} />
      <DashboardSurfaceSection title={t("Closest to a limit")} description={t("Every limit on this page that's in use, fullest first.")}>
        <Show when={closest().length} fallback={<p class="text-xs text-muted-foreground">{t("Nothing is using a limit yet.")}</p>}>
          <div class="flex flex-col gap-2.5">
            <For each={closest()}>{(gauge) => <MeterRow meter={gauge.meter} source={t(gauge.source)} />}</For>
          </div>
        </Show>
      </DashboardSurfaceSection>
      <DashboardTitledSection
        title={t("Networks")}
        description={t("Calls plan.video made to each network today, and the limits they report. YouTube's day starts at midnight Pacific time; the others' at midnight UTC.")}
      >
        <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <For each={networks()}>{(network) => <NetworkCard network={network} />}</For>
        </div>
      </DashboardTitledSection>
      <ServerSection machine={props.report.server?.machine ?? null} />
      <HetznerSection hetzner={props.report.server?.hetzner ?? null} />
      <CostsSection report={props.report} agent={props.agent} />
      <ElevenLabsSection report={props.report} plan={props.elevenLabs} />
      <CapsSection report={props.report} />
      <PeopleSection report={props.report} />
    </>
  );
}

export function DashboardAdminView() {
  const [data, { refetch }] = createResource(async () => {
    const [report, agent, elevenLabs] = await Promise.all([loadReport(), loadAgentUsage(), loadElevenLabs()]);
    return { report, agent, elevenLabs };
  });
  const refresh = (
    <Button variant="secondary" disabled={data.loading} onClick={() => void refetch()}>
      {t("Refresh")}
    </Button>
  );

  return (
    <DashboardScrollView>
      <Switch>
        <Match when={data.error}>
          <DashboardSurfaceCard class="flex flex-col gap-3 sm:flex-row sm:items-center">
            <p class="min-w-0 flex-1 text-xs text-muted-foreground">{data.error instanceof Error && data.error.message ? data.error.message : t("The admin page isn't available right now.")}</p>
            {refresh}
          </DashboardSurfaceCard>
        </Match>
        <Match when={data.latest}>{(current) => <Report report={current().report} agent={current().agent} elevenLabs={current().elevenLabs} refresh={refresh} />}</Match>
        <Match when={data.loading}>
          <div class="flex flex-col gap-3">
            <span class="h-6 w-40 animate-pulse rounded-md bg-accent" />
            <span class="h-40 w-full animate-pulse rounded-lg bg-accent" />
          </div>
        </Match>
      </Switch>
    </DashboardScrollView>
  );
}
