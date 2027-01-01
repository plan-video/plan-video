/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { useSearchParams } from "@solidjs/router";
import { Match, Show, Switch, createEffect, createResource, onMount, type JSX, type Resource } from "solid-js";

import { hydrateCalendar, monthlySends, scheduledLimitHere } from "@/components/calendar/store";
import { Icon } from "@/components/dashboard/dashboard-icon";
import { CLOSED_VIEWS } from "@/components/dashboard/types";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/context/auth";
import { captionSecondsUsed, captionsResetDay } from "@/lib/caption-allowance";
import { clipScans } from "@/lib/clip-scans";
import { voiceAllowance, voiceCharactersUsed, voiceSeconds } from "@/lib/voiceover";
import { cloudEnabled, cloudUsage } from "@/lib/cloud-storage";
import { intlLocale, t } from "@/lib/i18n";
import { MONTH_MS, sentPosts } from "@/lib/monthly-posts";
import { CREATOR, TRIAL_CAPTION_HOURS, accountsLimit, planOfLevel } from "@/lib/plans";
import { publisherUsage, type PublisherUsage } from "@/lib/publishing";
import { connectedAccountCount, loadSocialConnections } from "@/lib/social-connections";
import { formatBytes } from "@/lib/social-media";
import { monthOfStreams } from "@/lib/vod-studio";
import { activeScope } from "@/lib/workspaces";

import { DashboardScrollView, DashboardSurfaceSection } from "./shared";

const DAY_MS = 24 * 60 * 60_000;

const count = (value: number) => new Intl.NumberFormat(intlLocale()).format(value);

function duration(seconds: number) {
  const unit = (value: number, name: string) => new Intl.NumberFormat(intlLocale(), { style: "unit", unit: name, unitDisplay: "short", maximumFractionDigits: 1 }).format(value);
  return seconds < 3600 ? unit(Math.floor(seconds / 60), "minute") : unit(Math.floor(seconds / 360) / 10, "hour");
}

function bytes(value: number) {
  return value >= 1e9 ? new Intl.NumberFormat(intlLocale(), { style: "unit", unit: "gigabyte", unitDisplay: "short", maximumFractionDigits: 1 }).format(value / 1e9) : formatBytes(value);
}

function freesUp(iso: string) {
  const at = new Date(iso);
  if (at.getTime() - Date.now() < DAY_MS) return t("One frees up at {time}", { time: new Intl.DateTimeFormat(intlLocale(), { hour: "numeric", minute: "2-digit" }).format(at) });
  return t("One frees up on {date}", { date: new Intl.DateTimeFormat(intlLocale(), { weekday: "short", month: "short", day: "numeric" }).format(at) });
}

function Bar(props: { used: number; most: number }) {
  const share = () => (props.most > 0 ? Math.min(100, (props.used / props.most) * 100) : 0);
  return (
    <div class="flex h-1.5 w-full overflow-hidden rounded-full bg-muted">
      <span class={props.used >= props.most ? "bg-destructive" : "bg-primary"} style={{ width: `${share()}%` }} />
    </div>
  );
}

function UsageRow(props: { label: JSX.Element; hint?: string; used: number; most: number; value?: string; note?: string | null }) {
  return (
    <div class="flex flex-col gap-1.5">
      <div class="flex items-center justify-between gap-3 text-[13px]">
        <span class="flex min-w-0 items-center gap-2">
          <span class={props.hint ? "shrink-0 text-foreground" : "min-w-0 truncate text-foreground"}>{props.label}</span>
          <Show when={props.hint}>
            <span class="min-w-0 truncate text-muted-foreground">{props.hint}</span>
          </Show>
        </span>
        <span class="shrink-0 text-muted-foreground tabular-nums">{props.value ?? t("{used} of {limit}", { used: count(props.used), limit: count(props.most) })}</span>
      </div>
      <Bar used={props.used} most={props.most} />
      <Show when={props.note}>
        <p class={props.used >= props.most ? "text-[13px] leading-5 text-destructive" : "text-[13px] leading-5 text-muted-foreground"}>{props.note}</p>
      </Show>
    </div>
  );
}

function UpgradeRow(props: { text: string }) {
  const [, setParams] = useSearchParams();
  return (
    <div class="flex flex-col gap-3 border-t border-border-strong pt-3 sm:flex-row sm:items-center">
      <p class="min-w-0 flex-1 text-[13px] leading-5 text-muted-foreground">{props.text}</p>
      <Button class="gap-0 pl-0 pr-2" onClick={() => setParams({ dashboard: "billing" })}>
        <span class="grid h-7 w-6 place-items-center overflow-clip">
          <Icon name="upgrade" class="size-6" />
        </span>
        {t("Upgrade")}
      </Button>
    </div>
  );
}

function NetworksSection(props: { usage: PublisherUsage }) {
  const usage = () => props.usage;
  const note = (counted: { used: number; most: number; freesAt: string | null }) => (counted.most && counted.used >= counted.most && counted.freesAt ? freesUp(counted.freesAt) : null);
  return (
    <>
      <UsageRow label="YouTube" hint={t("uploads, last 24 hours")} used={usage().youtube.used} most={usage().youtube.most} note={note(usage().youtube)} />
      <Show
        when={usage().x.posts.most > 0}
        fallback={
          <div class="flex items-center justify-between gap-3 text-[13px]">
            <span class="text-foreground">X</span>
            <span class="text-muted-foreground">{t("Needs a paid plan")}</span>
          </div>
        }
      >
        <UsageRow label="X" hint={t("posts, last 30 days")} used={usage().x.posts.used} most={usage().x.posts.most} note={note(usage().x.posts)} />
        <UsageRow label="X" hint={t("posts with a link, last 30 days")} used={usage().x.links.used} most={usage().x.links.most} note={note(usage().x.links)} />
        <UsageRow label="X" hint={t("posts, last 24 hours")} used={usage().x.today.used} most={usage().x.today.most} note={note(usage().x.today)} />
      </Show>
    </>
  );
}

function PostsSection(props: { network: Resource<PublisherUsage>; onRetry: () => void }) {
  onMount(() => void hydrateCalendar());
  const network = props.network;
  const limit = scheduledLimitHere;
  const sent = () => sentPosts().filter((at) => at > Date.now() - MONTH_MS).sort((a, b) => a - b);
  const scheduled = () => monthlySends().filter((at) => at >= Date.now() && at < Date.now() + MONTH_MS).length;

  return (
    <DashboardSurfaceSection
      title={t("Posts")}
      description={[
        limit() !== undefined
          ? t("The Free plan sends {count} posts a month across your accounts. A post to two accounts counts as two.", { count: limit()! })
          : activeScope()
            ? t("This workspace is on its owner's plan.")
            : t("Your plan has no limit on posts."),
        t("YouTube and X limit how often plan.video can post for you. These count every workspace you own."),
      ].join(" ")}
    >
      <Show when={limit()}>
        {(most) => (
          <UsageRow
            label={t("Posts")}
            hint={t("last 30 days")}
            used={sent().length}
            most={most()}
            note={sent().length >= most() ? freesUp(new Date(sent()[0]! + MONTH_MS).toISOString()) : scheduled() ? t("{count} more scheduled in the next 30 days", { count: count(scheduled()) }) : null}
          />
        )}
      </Show>
      <Switch>
        <Match when={network.error}>
          <div class="flex flex-col gap-3 sm:flex-row sm:items-center">
            <p class="min-w-0 flex-1 text-[13px] leading-5 text-muted-foreground">{network.error instanceof Error && network.error.message ? network.error.message : t("Usage isn't available right now.")}</p>
            <Button variant="secondary" onClick={() => props.onRetry()}>
              {t("Try again")}
            </Button>
          </div>
        </Match>
        <Match when={network.latest}>{(usage) => <NetworksSection usage={usage()} />}</Match>
        <Match when={network.loading}>
          <Pending />
        </Match>
      </Switch>
    </DashboardSurfaceSection>
  );
}

function Pending() {
  return <span class="h-6 w-full animate-pulse rounded-md bg-accent" />;
}

export function DashboardUsageView() {
  const auth = useAuth();
  const userId = () => auth.user()?.id;
  createEffect(() => loadSocialConnections(userId()));

  const plan = () => planOfLevel(auth.accessLevel());
  const free = () => auth.accessLevel() <= 1;
  const [network, { refetch }] = createResource(userId, () => publisherUsage());
  const trial = () => !!network.latest?.trial;
  const captionHours = () => (trial() ? Math.min(plan().captionHours, TRIAL_CAPTION_HOURS) : plan().captionHours);
  const [captions] = createResource(userId, (id) => captionSecondsUsed(id).catch(() => null));
  const [voice] = createResource(userId, (id) => voiceCharactersUsed(id).catch(() => null));
  const voiceMost = () => voiceSeconds(voiceAllowance(auth.accessLevel(), trial()));
  const [storage] = createResource(() => cloudEnabled || undefined, () => cloudUsage().catch(() => null));
  const [scans] = createResource(
    () => {
      const id = userId();
      return id ? { id, level: auth.accessLevel() } : undefined;
    },
    ({ id, level }) => clipScans(id, level).catch(() => null),
  );
  const [vods] = createResource(
    () => {
      const id = userId();
      return id ? { id, level: auth.accessLevel() } : undefined;
    },
    ({ id }) => monthOfStreams(id).catch(() => null),
  );
  const scope = (monthly: boolean, onTrial: boolean) => (monthly ? t("this month") : onTrial ? t("free trial") : t("to try"));

  return (
    <DashboardScrollView>
      <DashboardSurfaceSection
        title={t("{plan} plan", { plan: t(plan().name) })}
        description={trial() ? t("During your free trial") : t("Monthly allowances start again on {date}.", { date: captionsResetDay() })}
      >
        <Show when={userId()}>
          {(id) => (
            <Show when={accountsLimit()}>
              {(most) => <UsageRow label={t("Social accounts")} hint={t("all workspaces")} used={connectedAccountCount(id())} most={most()} />}
            </Show>
          )}
        </Show>
        <Show when={storage.latest}>
          {(current) => (
            <UsageRow
              label={t("Cloud storage")}
              used={current().used}
              most={current().limit}
              value={t("{used} of {limit}", { used: bytes(current().used), limit: bytes(current().limit) })}
            />
          )}
        </Show>
        <Show when={free()}>
          <UpgradeRow text={t("Creator adds unlimited posts, posting to X, and {count} streams a month in Clip Studio and VOD Studio.", { count: CREATOR.clipScans })} />
        </Show>
      </DashboardSurfaceSection>

      <PostsSection network={network} onRetry={() => void refetch()} />

      <Show when={!CLOSED_VIEWS.includes("clips") && (scans.loading || scans.latest)}>
        <DashboardSurfaceSection
          title={scans.latest?.shared ? t("Streams") : "Clip Studio"}
          description={
            scans.latest?.shared
              ? t("Shared by Clip Studio and VOD Studio. A stream used in both counts once. With clip words on, plan.video listens to the whole stream, which uses listening time faster.")
              : t("Each stream you find clips in counts once. With clip words on, plan.video listens to the whole stream, which uses listening time faster.")
          }
        >
          <Show when={scans.latest} fallback={<Pending />}>
            {(now) => (
              <>
                <UsageRow
                  label={t("Streams")}
                  hint={scope(now().monthly, now().trial)}
                  used={now().allowance - now().left}
                  most={now().allowance}
                />
                <UsageRow
                  label={t("Listening time")}
                  hint={scope(now().monthly, now().trial)}
                  used={now().listenMost - now().listenLeft}
                  most={now().listenMost}
                  value={t("{used} of {limit}", { used: duration(now().listenMost - now().listenLeft), limit: duration(now().listenMost) })}
                />
              </>
            )}
          </Show>
        </DashboardSurfaceSection>
      </Show>

      <Show when={!CLOSED_VIEWS.includes("vods") && !(vods.latest?.shared && scans.latest?.shared) && (vods.loading || vods.latest)}>
        <DashboardSurfaceSection title="VOD Studio" description={t("A stream counts once, however many videos it's split into.")}>
          <Show when={vods.latest} fallback={<Pending />}>
            {(now) => (
              <UsageRow
                label={t("Streams")}
                hint={scope(!now().ever && !trial(), trial())}
                used={now().counted.length}
                most={now().allowance}
              />
            )}
          </Show>
        </DashboardSurfaceSection>
      </Show>

      <Show when={(captions.latest ?? null) !== null || (voice.latest ?? null) !== null}>
        <DashboardSurfaceSection title={t("Captions and voiceover")}>
          <Show when={captions.latest !== undefined && captions.latest !== null}>
            <UsageRow
              label={t("Auto-captions")}
              hint={t("this month")}
              used={captions.latest ?? 0}
              most={captionHours() * 3600}
              value={t("{used} of {limit}", { used: duration(captions.latest ?? 0), limit: duration(captionHours() * 3600) })}
            />
          </Show>
          <Show when={voice.latest !== undefined && voice.latest !== null}>
            <UsageRow
              label={t("Voiceover")}
              hint={t("this month")}
              used={voiceSeconds(voice.latest ?? 0)}
              most={voiceMost()}
              value={t("{used} of {limit}", { used: duration(voiceSeconds(voice.latest ?? 0)), limit: duration(voiceMost()) })}
            />
          </Show>
        </DashboardSurfaceSection>
      </Show>
    </DashboardScrollView>
  );
}
