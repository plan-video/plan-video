/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { useSearchParams } from "@solidjs/router";
import Heart from "lucide-solid/icons/heart";
import MessageCircle from "lucide-solid/icons/message-circle";
import Repeat2 from "lucide-solid/icons/repeat-2";
import { For, Show, createEffect, createSignal, on, onCleanup, untrack } from "solid-js";
import { createStore } from "solid-js/store";
import { toast } from "somoto";

import { allPosts } from "@/components/calendar/store";
import type { StoredEvent } from "@/components/calendar/types";
import { Icon } from "@/components/dashboard/dashboard-icon";
import { PlugsArt } from "@/components/dashboard/empty-art";
import { SeePlansButton } from "@/components/dashboard/paid-lock";
import { PostThumbnail } from "@/components/dashboard/posts-view";
import { DashboardSurfaceCard, DashboardTitledSection } from "@/components/dashboard/shared";
import { dashboardNavItemClass } from "@/components/dashboard/sidebar";
import { AccountAvatar } from "@/components/publish/account-avatar";
import { fieldControlBase } from "@/components/publish/controls";
import { accountRows, type DeliveryRow } from "@/components/publish/deliveries";
import { Button } from "@/components/ui/button";
import { Switch, SwitchControl, SwitchInput, SwitchThumb } from "@/components/ui/switch";
import { useAuth } from "@/context/auth";
import { AvatarPhoto } from "@/hooks/use-avatar";
import { cx } from "@/lib/cva";
import { intlLocale, t } from "@/lib/i18n";
import { paidToolsLocked } from "@/lib/paid-tools";
import {
  PLUGS,
  PLUGS_BY_PLATFORM,
  PLUG_CHECKS,
  PLUG_CHECK_HOURS,
  PLUG_PLATFORMS,
  loadPlugs,
  plugFor,
  plugProblems,
  plugSettings,
  replyRoom,
  savePlug,
  setPlugActivated,
  type PlugDraft,
  type PlugKind,
  type PlugSetting,
} from "@/lib/plugs";
import { socialPlatform, type PlatformId } from "@/lib/social";
import { accountsFor, loadSocialConnections, socialConnections, type SocialConnection } from "@/lib/social-connections";
import { momentOf, timeZone } from "@/lib/time-zone";

const HOUR_MS = 3_600_000;
const RECENT = 10;

const plugNetworks = () =>
  new Intl.ListFormat(intlLocale("en"), { type: "disjunction" }).format(PLUG_PLATFORMS.map((id) => socialPlatform(id as PlatformId).name));

export function plugChannels(): SocialConnection[] {
  return socialConnections()
    .filter((account) => PLUG_PLATFORMS.includes(account.platform))
    .sort((a, b) => PLUG_PLATFORMS.indexOf(a.platform) - PLUG_PLATFORMS.indexOf(b.platform) || a.handle.localeCompare(b.handle));
}

function useChannel() {
  const [params, setParams] = useSearchParams();
  const channel = () => {
    const list = plugChannels();
    const wanted = Array.isArray(params.channel) ? params.channel[0] : params.channel;
    return list.find((account) => account.id === wanted) ?? list[0];
  };
  return [channel, (id: string) => setParams({ channel: id }, { replace: true })] as const;
}

export function DashboardPlugChannels() {
  const auth = useAuth();
  const [channel, setChannel] = useChannel();
  createEffect(() => {
    loadSocialConnections(auth.user()?.id);
    loadPlugs(auth.user()?.id);
  });
  const activeCount = (account: SocialConnection) => plugSettings().filter((plug) => plug.accountId === account.id && plug.activated).length;

  return (
    <For each={plugChannels()}>
      {(account) => (
        <button
          type="button"
          aria-current={channel()?.id === account.id ? "page" : undefined}
          class={dashboardNavItemClass(channel()?.id === account.id)}
          onClick={() => setChannel(account.id)}
        >
          <span class="flex min-w-0 flex-1 items-center gap-2 py-px">
            <AccountAvatar account={account} class="size-5" />
            <span class="min-w-0 truncate text-sm leading-5 font-medium">@{account.handle}</span>
          </span>
          <Show when={activeCount(account)}>
            <span class="shrink-0 rounded-md bg-(--plane-layer-3) px-1.5 py-0.5 text-xxs leading-[1.1] font-medium text-(--plane-text-tertiary) tabular-nums">
              {t("{count, plural, other {# on}}", { count: activeCount(account) })}
            </span>
          </Show>
        </button>
      )}
    </For>
  );
}

export function DashboardPlugsView() {
  const auth = useAuth();
  const [, setParams] = useSearchParams();
  const [channel] = useChannel();
  createEffect(() => {
    loadSocialConnections(auth.user()?.id);
    loadPlugs(auth.user()?.id);
  });

  return (
    <div class="min-h-0 flex-1 overflow-y-auto">
      <Show
        when={!paidToolsLocked()}
        fallback={
          <div class="flex flex-col items-center gap-4 px-6 pt-12 text-center">
            <PlugsArt />
            <div class="flex flex-col gap-1">
              <h2 class="text-sm font-medium text-foreground">{t("Plugs come with a paid plan")}</h2>
              <p class="text-xs text-muted-foreground">{t("Repost a post, or reply under it with a plug, once it reaches a number of likes.")}</p>
            </div>
            <SeePlansButton />
          </div>
        }
      >
        <Show
          when={channel()?.id}
          keyed
          fallback={
            <div class="flex flex-col items-center gap-4 px-6 pt-12 text-center">
              <PlugsArt />
              <div class="flex flex-col gap-1">
                <h2 class="text-sm font-medium text-foreground">{t("None of your channels has plugs")}</h2>
                <p class="text-xs text-muted-foreground">{t("Plugs work on {networks}. Add an account there to set them up.", { networks: plugNetworks() })}</p>
              </div>
              <Button class="px-3" onClick={() => setParams({ dashboard: "connections", channel: undefined })}>
                {t("Open Connections")}
              </Button>
            </div>
          }
        >
          <ChannelPlugs account={channel()!} />
        </Show>
      </Show>
    </div>
  );
}

const draftOf = (plug: PlugSetting | undefined): PlugDraft => ({ likes: plug ? String(plug.likes) : "", message: plug?.message ?? "" });

type Pending = { draft: PlugDraft; opening: boolean };
// Outside the page, so a half-written plug is still there after visiting another channel.
const [pending, setPending] = createStore<Record<string, Pending>>({});
const pendingKey = (accountId: string, kind: PlugKind) => `${accountId}:${kind}`;

function pendingFor(accountId: string, kind: PlugKind): Pending {
  const key = pendingKey(accountId, kind);
  if (!pending[key]) setPending(key, { draft: draftOf(plugFor(accountId, kind)), opening: false });
  return pending[key];
}

/** The fields of a plug that's on or being set up; nothing for one that's off. */
function liveDraft(accountId: string, kind: PlugKind): PlugDraft | undefined {
  const entry = pending[pendingKey(accountId, kind)];
  return plugFor(accountId, kind)?.activated || entry?.opening ? entry?.draft : undefined;
}

function ChannelPlugs(props: { account: SocialConnection }) {
  const kinds = () => PLUGS_BY_PLATFORM[props.account.platform] ?? [];
  const [now, setNow] = createSignal(Date.now());
  const timer = setInterval(() => setNow(Date.now()), 60_000);
  onCleanup(() => clearInterval(timer));
  const sent = () => sentFrom(props.account);
  const example = () => sent()[0]?.post ?? nextPost(props.account);
  untrack(() => kinds().forEach((kind) => pendingFor(props.account.id, kind)));

  return (
    <div class="mx-auto grid w-full max-w-6xl items-start gap-x-8 gap-y-6 px-6 pt-8 pb-12 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <DashboardSurfaceCard class="flex min-w-0 flex-col divide-y divide-(--plane-border-subtle) p-0 lg:col-start-1">
        <For each={kinds()}>
          {(kind) => (
            <PlugSection
              account={props.account}
              kind={kind}
              pending={pending[pendingKey(props.account.id, kind)]}
              onDraft={(draft) => setPending(pendingKey(props.account.id, kind), "draft", draft)}
              onOpening={(opening) => setPending(pendingKey(props.account.id, kind), "opening", opening)}
            />
          )}
        </For>
      </DashboardSurfaceCard>

      <div class="min-w-0 lg:sticky lg:top-8 lg:col-start-2 lg:row-span-2 lg:row-start-1">
        <PlugPreview account={props.account} post={example()} />
      </div>

      <Show when={sent().length}>
        <RecentPosts account={props.account} sent={sent()} now={now()} />
      </Show>
    </div>
  );
}

function PlugSection(props: {
  account: SocialConnection;
  kind: PlugKind;
  pending: Pending;
  onDraft(draft: PlugDraft): void;
  onOpening(opening: boolean): void;
}) {
  const plug = () => PLUGS[props.kind];
  const draft = () => props.pending.draft;
  const opening = () => props.pending.opening;
  const setOpening = (value: boolean) => props.onOpening(value);
  const saved = () => plugFor(props.account.id, props.kind);
  const [tried, setTried] = createSignal(false);
  const problems = () => (tried() ? plugProblems(props.kind, draft(), props.account.platform) : {});
  // The saved plug can arrive or change after the fields were filled, from the
  // account or another tab: the fields follow it unless they were being edited.
  let base = draftOf(saved());
  createEffect(
    on(saved, (current) => {
      const next = draftOf(current);
      if (draft().likes === base.likes && draft().message === base.message) props.onDraft(next);
      base = next;
    }),
  );
  // Shown only near the network's limit, as the characters left.
  const room = () => {
    const left = replyRoom(props.account.platform, draft().message.trim());
    return left !== undefined && left <= 40 ? left : undefined;
  };
  const changed = () => {
    const current = saved();
    if (!current) return true;
    return String(current.likes) !== draft().likes.trim() || (plug().message && current.message !== draft().message.trim());
  };

  const save = () => {
    setTried(true);
    const before = saved();
    const error = savePlug(props.account.id, props.account.platform, props.kind, draft());
    if (error) return;
    setTried(false);
    setOpening(false);
    props.onDraft(draftOf(saved()));
    toast.success(before ? t("Plug updated") : t("Plug activated"), { description: t("{plug} on @{handle}", { plug: t(plug().title), handle: props.account.handle }) });
  };
  const reset = () => {
    setTried(false);
    props.onDraft(draftOf(saved()));
  };
  // A new plug opens its fields first and turns on when they're saved.
  const open = () => (saved()?.activated ?? false) || opening();
  const toggle = (on: boolean) => {
    const current = saved();
    setOpening(on && !current);
    if (current) setPlugActivated(current.id, on);
    if (!on) reset();
  };
  const cancel = () => {
    setOpening(false);
    reset();
  };
  const saveOnShortcut = (event: KeyboardEvent) => {
    if (event.key !== "Enter" || (!event.metaKey && !event.ctrlKey && event.currentTarget instanceof HTMLTextAreaElement)) return;
    event.preventDefault();
    save();
  };

  return (
    <section class="flex min-w-0 flex-col gap-4 p-4">
      <div class="flex items-start gap-4">
        <div class="flex min-w-0 flex-1 flex-col gap-1">
          <h3 class="text-xs leading-4 text-foreground">{t(plug().title)}</h3>
          <p class="text-xs text-muted-foreground">{t(plug().description)}</p>
        </div>
        <Switch class="shrink-0 pt-px" checked={open()} onChange={toggle}>
          <SwitchInput aria-label={t("{plug} on", { plug: t(plug().title) })} />
          <SwitchControl variant="compact">
            <SwitchThumb variant="compact" />
          </SwitchControl>
        </Switch>
      </div>

      <Show when={open()}>
        <div class="flex min-w-0 flex-col gap-2">
          <Show when={plug().message}>
            <textarea
              aria-label={t("Reply")}
              class={cx(fieldControlBase, "min-h-20 resize-y py-2 leading-relaxed")}
              placeholder={t("The post to plug, like a link to your newsletter or what you're launching.")}
              value={draft().message}
              onInput={(event) => props.onDraft({ ...draft(), message: event.currentTarget.value })}
              onKeyDown={saveOnShortcut}
            />
          </Show>
          <div class="flex items-center gap-2">
            <label title={t("Likes it takes")} class={cx(fieldControlBase, "flex h-7 w-28 cursor-text items-center gap-1.5 focus-within:border-primary")}>
              <Heart class="size-3.5 shrink-0 text-muted-foreground" stroke-width={2} />
              <input
                aria-label={t("Likes it takes")}
                class="min-w-0 flex-1 bg-transparent tabular-nums outline-none placeholder:text-muted-foreground"
                inputMode="numeric"
                placeholder="100"
                ref={(input) => opening() && queueMicrotask(() => input.focus())}
                value={draft().likes}
                onInput={(event) => props.onDraft({ ...draft(), likes: event.currentTarget.value })}
                onKeyDown={saveOnShortcut}
              />
            </label>
            <div class="ml-auto flex items-center gap-2">
              <Show when={room() !== undefined}>
                <span aria-live="polite" class="px-1 text-xs tabular-nums" classList={{ "text-destructive": room()! < 0, "text-muted-foreground": room()! >= 0 }}>
                  {room()!.toLocaleString(intlLocale())}
                </span>
              </Show>
              <Show when={opening() || changed()}>
                <Button variant="secondary" onClick={cancel}>
                  {t("Cancel")}
                </Button>
                <Button class="px-3" onClick={save}>
                  {t("Save")}
                </Button>
              </Show>
            </div>
          </div>
          <For each={[problems().message, problems().likes].filter(Boolean)}>{(problem) => <p class="text-xs text-destructive">{problem}</p>}</For>
        </div>
      </Show>
    </section>
  );
}

const wordsOn = (post: StoredEvent, platform: string) => post.captions?.[platform]?.trim() || post.description?.trim() || post.title;

function PlugPreview(props: { account: SocialConnection; post?: StoredEvent }) {
  const likesFor = (kind: PlugKind) => {
    const likes = Number(liveDraft(props.account.id, kind)?.likes.trim());
    return Number.isInteger(likes) && likes > 0 ? likes : 0;
  };
  const reposted = () => likesFor("auto-repost") > 0;
  const replied = () => likesFor("auto-plug") > 0;
  const reply = () => liveDraft(props.account.id, "auto-plug")?.message.trim() ?? "";
  const likes = () => Math.max(likesFor("auto-repost"), likesFor("auto-plug"));
  const name = () => props.account.handle.split(".")[0];
  const count = (value: number) => value.toLocaleString(intlLocale());

  const Avatar = () => (
    <AvatarPhoto
      url={props.account.avatarUrl || null}
      class="size-9 shrink-0 rounded-full object-cover"
      fallback={<span class="grid size-9 shrink-0 place-items-center rounded-full bg-accent text-xs font-medium text-foreground">{name().charAt(0).toUpperCase()}</span>}
    />
  );
  const Byline = () => (
    <div class="flex min-w-0 items-center gap-1 text-xs">
      <span class="shrink-0 font-medium text-foreground">{name()}</span>
      <span class="truncate text-muted-foreground">@{props.account.handle}</span>
    </div>
  );

  return (
    <aside aria-label={t("What your followers see")} class="depth-panel flex min-w-0 flex-col rounded-xl border border-(--plane-border-subtle) bg-(--plane-surface-1) p-4">
      <Show when={reposted()}>
        <p class="flex items-center gap-1.5 pb-2 pl-5 text-xs text-muted-foreground">
          <Repeat2 class="size-3.5" stroke-width={2} />
          {t("Reposted by you")}
        </p>
      </Show>
      <article class="flex gap-2.5">
        <div class="flex flex-col items-center">
          <Avatar />
          <Show when={replied()}>
            <span class="mt-1 w-0.5 flex-1 rounded-full bg-border-strong" />
          </Show>
        </div>
        <div class="flex min-w-0 flex-1 flex-col gap-1.5" classList={{ "pb-4": replied() }}>
          <Byline />
          <Show when={props.post} fallback={<p class="text-xs leading-5 text-muted-foreground">{t("Your post")}</p>}>
            {(post) => (
              <>
                <p class="line-clamp-4 text-xs leading-5 whitespace-pre-line break-words text-foreground">{wordsOn(post(), props.account.platform)}</p>
                <Show when={post().thumbnail}>
                  {(src) => (
                    <img src={src()} alt="" class="aspect-video w-full rounded-lg border border-border object-cover" draggable={false} />
                  )}
                </Show>
              </>
            )}
          </Show>
          <div class="flex items-center gap-5 pt-1 text-xs text-muted-foreground tabular-nums">
            <span class="flex items-center gap-1">
              <MessageCircle class="size-3.5" stroke-width={2} />
              {replied() ? 1 : 0}
            </span>
            <span class="flex items-center gap-1">
              <Repeat2 class="size-3.5" stroke-width={2} />
              {reposted() ? 1 : 0}
            </span>
            <span class="flex items-center gap-1">
              <Heart class="size-3.5" stroke-width={2} />
              {count(likes())}
            </span>
          </div>
        </div>
      </article>
      <Show when={replied()}>
        <article class="flex gap-2.5">
          <Avatar />
          <div class="flex min-w-0 flex-1 flex-col gap-1">
            <Byline />
            <p class="text-xs leading-5 whitespace-pre-line break-words" classList={{ "text-foreground": !!reply(), "text-muted-foreground": !reply() }}>
              {reply() || t("Your plug")}
            </p>
          </div>
        </article>
      </Show>
    </aside>
  );
}

/** The account's next scheduled post, to show in the preview before anything has gone out. */
function nextPost(account: SocialConnection): StoredEvent | undefined {
  const now = Date.now();
  const at = (post: StoredEvent) => momentOf(post.day, post.start, post.timeZone ?? timeZone())?.getTime() ?? 0;
  return allPosts()
    .filter((post) => post.status === "scheduled" && post.platforms.includes(account.platform) && at(post) >= now && accountsFor(account.platform, post.accounts).some((item) => item.id === account.id))
    .sort((a, b) => at(a) - at(b))[0];
}

type SentPost = { post: StoredEvent; at: number; row?: DeliveryRow };

function sentFrom(account: SocialConnection): SentPost[] {
  const rows = accountRows(account.id);
  const list: SentPost[] = [];
  for (const post of allPosts()) {
    const delivery = post.deliveries?.[account.platform];
    if (delivery?.state !== "sent" || !accountsFor(account.platform, post.accounts).some((item) => item.id === account.id)) continue;
    const row = rows.filter((item) => item.post_id === post.id).sort((a, b) => b.updated_at.localeCompare(a.updated_at))[0];
    // A row's update time moves with each check, so the time it was due stands for when it went out.
    const at = Date.parse(row?.due_at ?? delivery.at);
    if (Number.isFinite(at)) list.push({ post, at, row });
  }
  return list.sort((a, b) => b.at - a.at).slice(0, RECENT);
}

const when = (ms: number) =>
  new Intl.DateTimeFormat(intlLocale(), { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: timeZone() }).format(ms);

/** Nothing when no plug was on for the post. */
function outcome(sent: SentPost, accountId: string, now: number): string {
  const done = sent.row?.plugs_done ?? [];
  if (done.length) return done.map((kind) => (kind === "auto-repost" ? t("Reposted") : t("Plug posted"))).join(" · ");
  const set = plugSettings().filter((plug) => plug.accountId === accountId && plug.activated && Date.parse(plug.createdAt) <= sent.at);
  if (!set.length) return "";
  const step = PLUG_CHECK_HOURS * HOUR_MS;
  const checks = sent.row?.plug_checks ?? Math.min(PLUG_CHECKS, Math.max(0, Math.floor((now - sent.at) / step)));
  if (checks < PLUG_CHECKS) return t("Next check {time}", { time: when(sent.at + (checks + 1) * step) });
  return t("Didn't reach the likes");
}

function RecentPosts(props: { account: SocialConnection; sent: SentPost[]; now: number }) {
  const links = () => props.sent.some((sent) => sent.row?.url);
  return (
    <DashboardTitledSection title={t("Recent posts")} class="min-w-0 lg:col-start-1">
      <DashboardSurfaceCard class="flex flex-col divide-y divide-(--plane-border-subtle) overflow-hidden p-0">
        <For each={props.sent}>
          {(sent) => (
            <div class="flex h-14 items-center gap-3 px-4">
              <PostThumbnail post={sent.post} />
              <div class="flex min-w-0 flex-1 flex-col gap-0.5">
                <span class="truncate text-sm font-medium text-foreground">{sent.post.title}</span>
                <span class="text-xs text-muted-foreground tabular-nums">{when(sent.at)}</span>
              </div>
              <span class="shrink-0 text-xs" classList={{ "text-foreground": !!sent.row?.plugs_done?.length, "text-muted-foreground": !sent.row?.plugs_done?.length }}>
                {outcome(sent, props.account.id, props.now)}
              </span>
              <Show when={sent.row?.url} fallback={<Show when={links()}><span class="size-7 shrink-0" /></Show>}>
                {(url) => (
                  <a
                    href={url()}
                    target="_blank"
                    rel="noopener"
                    class="grid size-7 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-secondary hover:text-foreground focus-ring"
                    aria-label={t("Open on {network}", { network: socialPlatform(props.account.platform as PlatformId).name })}
                  >
                    <Icon name="external-link" class="size-4" />
                  </a>
                )}
              </Show>
            </div>
          )}
        </For>
      </DashboardSurfaceCard>
    </DashboardTitledSection>
  );
}
