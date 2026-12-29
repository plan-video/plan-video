/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { useSearchParams } from "@solidjs/router";
import { For, Index, Show, createEffect, createMemo, createSignal, on, onCleanup, onMount } from "solid-js";

import { PlaneIcon } from "@/components/dashboard/plane-icons";
import { StreamWall } from "@/components/dashboard/page-skeleton";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverPortal, PopoverTrigger } from "@/components/ui/popover";
import { Switch as Toggle, SwitchControl, SwitchInput, SwitchThumb } from "@/components/ui/switch";
import { useAuth } from "@/context/auth";
import { cx } from "@/lib/cva";
import { askForAccount, inGuestMode } from "@/lib/guest";
import { t } from "@/lib/i18n";
import { compactNumber } from "@/lib/social-analytics";
import { connectionsFor } from "@/lib/social-connections";
import { site } from "@/lib/site";
import { loadStreamChannels, streamChannels } from "@/lib/stream-channels";
import { fetchStreamers, twitchLogin } from "@/lib/twitch-clips";
import { addChannel, showVodsOut, twitchChannelInfo, type VodChannel } from "@/lib/vod-studio";
import { activeWorkspaceId } from "@/lib/workspaces";

import { ChannelPicture } from "./vod-bits";
import { said } from "./vod-desk";
import { DEFAULT_SETTINGS, channelName, useVods } from "./vod-shared";
import { VOD_PAGE, VOD_TOP, VodTitle } from "./vod-title";

const TYPING_MS = 200;
const MOST_FOUND = 6;
/** Streams left from here on are worth saying. */
const FEW = 3;

const SCANS = () => t("New streams are cut into videos and transcribed once they end, starting with the latest. Each one counts as one of your plan's streams.");

/** Whether every new stream of this streamer is scanned by itself. */
export function AutoScanSwitch(props: { channel: VodChannel; class?: string }) {
  const vods = useVods();
  return (
    <Toggle checked={props.channel.automatic} onChange={(on) => void vods.autoScan(props.channel, on).catch(said)} class={cx("flex shrink-0 items-center", props.class)}>
      <SwitchInput aria-label={t("Auto-scan {name}", { name: channelName(props.channel) })} />
      <SwitchControl class="shrink-0 not-data-[checked]:bg-(--plane-layer-transparent-selected)">
        <SwitchThumb class="bg-white! shadow-sm" />
      </SwitchControl>
    </Toggle>
  );
}

/** What Auto-scan has left to transcribe with, once that runs low. */
export function ScanNote(props: { class?: string }) {
  const vods = useVods();
  const on = () => vods.channels().some((one) => one.automatic);
  const out = () => vods.left() < 1;
  const says = () => {
    if (!on() || vods.left() > FEW) return "";
    if (out()) return vods.ever() ? t("Your free stream is used, so new streams are split but not transcribed.") : t("This month's streams are used up, so new ones are split but not transcribed.");
    return vods.ever() ? t("{left} of {total} free streams left", { left: vods.left(), total: vods.allowance() }) : t("{left} of {total} streams left this month", { left: vods.left(), total: vods.allowance() });
  };
  return (
    <Show when={says()}>
      <p class={cx("flex flex-wrap items-center justify-center gap-x-3 gap-y-2 text-center text-[13px] leading-5 text-balance text-muted-foreground", props.class)}>
        {says()}
        <Show when={out()}>
          <button type="button" class="rounded-sm font-medium text-foreground underline-offset-2 outline-none hover:underline focus-ring" onClick={() => showVodsOut(vods.allowance())}>
            {t("See plans")}
          </button>
        </Show>
      </p>
    </Show>
  );
}

type Person = { login: string; name: string; picture: string | null; detail: string };

/** People a name could be; what isn't one of them, or is a link, is asked of Twitch as it is. */
async function peopleFor(text: string): Promise<Person[]> {
  const login = twitchLogin(text);
  const linked = /[/:]/.test(text);
  if (inGuestMode()) return login ? [{ login, name: login, picture: null, detail: "" }] : [];
  const found = linked ? [] : await fetchStreamers("twitch", text).catch(() => []);
  if (found.length)
    return found.slice(0, MOST_FOUND).map((one) => ({
      login: one.login.replace(/^@/, "").toLowerCase(),
      name: one.name,
      picture: one.picture,
      detail: [one.live ? t("Live now") : "", one.game || (one.followers !== null ? t("{count} followers", { count: compactNumber(one.followers) }) : "")].filter(Boolean).join(" · "),
    }));
  if (!login) return [];
  const { channel, streams } = await twitchChannelInfo(login);
  return [{ login: channel.login, name: channel.name, picture: channel.picture, detail: [streams.some((stream) => stream.live) ? t("Live now") : "", streams[0]?.game].filter(Boolean).join(" · ") }];
}

export type Adding = { onAdded(channel: VodChannel): void; onOpen(channel: VodChannel): void };

/** The homepage's link box, for a streamer. While it's used, who it could be shows under it: before anything's typed, the Twitch channels saved in Clip Studio. */
export function FollowBox(props: Adding & { focus?: boolean; onFocus?(): void }) {
  const vods = useVods();
  const auth = useAuth();
  const [text, setText] = createSignal("");
  const [found, setFound] = createSignal<Person[]>([]);
  const [error, setError] = createSignal<string | null>(null);
  const [busy, setBusy] = createSignal<string | null>(null);
  const [open, setOpen] = createSignal(false);
  let input!: HTMLInputElement;
  const typed = () => text().trim();
  const mine = (login: string) => vods.channels().find((one) => one.twitch_login === login);
  const failed = (failure: unknown) => setError(failure instanceof Error ? failure.message : String(failure));

  createEffect(() => loadStreamChannels(auth.user()?.id));
  const saved = createMemo<Person[]>(() =>
    streamChannels()
      .filter((one) => one.source === "twitch" && !mine(one.login.toLowerCase()))
      .slice(0, MOST_FOUND)
      .map((one) => ({ login: one.login.toLowerCase(), name: one.name, picture: one.picture, detail: t("In Clip Studio") })),
  );
  const shown = () => (typed().length < 2 ? saved() : found());

  onMount(() =>
    createEffect(() => {
      if (!props.focus) return;
      input.focus();
      props.onFocus?.();
    }),
  );

  /** Bumped by each search, so an answer that comes after a later one is dropped. */
  let search = 0;
  const look = async (name: string): Promise<Person[]> => {
    const mark = ++search;
    try {
      const people = await peopleFor(name);
      if (mark !== search) return [];
      setFound(people);
      setError(people.length ? null : t("No streamer has that name on Twitch."));
      return people;
    } catch (failure) {
      if (mark !== search) return [];
      setFound([]);
      failed(failure);
      return [];
    }
  };
  createEffect(
    on(typed, (now) => {
      search++;
      setError(null);
      if (now.length < 2) return void setFound([]);
      const timer = setTimeout(() => void look(now), TYPING_MS);
      onCleanup(() => clearTimeout(timer));
    }),
  );

  const take = async (person: Person) => {
    const known = mine(person.login);
    const done = (channel: VodChannel) => {
      setText("");
      setOpen(false);
      input.blur();
      props.onOpen(channel);
    };
    if (known) return done(known);
    const user = auth.user()?.id;
    if (!user) return void askForAccount({ reason: "vods" });
    if (busy()) return;
    setBusy(person.login);
    setError(null);
    try {
      const channel = await addChannel(user, activeWorkspaceId(), person.login, { ...DEFAULT_SETTINGS, account: connectionsFor("youtube")[0]?.id, thumbnail: null });
      props.onAdded(channel);
      done(channel);
    } catch (failure) {
      failed(failure);
    } finally {
      setBusy(null);
    }
  };
  /** Takes only who was typed out in full, or the one person it can be; otherwise the list is there to pick from. */
  const submit = async () => {
    setOpen(true);
    input.focus();
    const name = typed();
    if (name.length < 2) return;
    const login = twitchLogin(name);
    const exact = (people: Person[]) => people.find((one) => one.login === login) ?? (people.length === 1 ? people[0] : undefined);
    const person = exact(found()) ?? exact(await look(name));
    if (person) await take(person);
  };

  return (
    <div
      class="relative w-full max-w-[600px]"
      onFocusIn={() => setOpen(true)}
      onFocusOut={(event) => !event.currentTarget.contains(event.relatedTarget as Node | null) && setOpen(false)}
      onKeyDown={(event) => event.key === "Escape" && (setOpen(false), input.blur())}
    >
      <form
        class="flex h-14 items-center gap-2.5 rounded-full bg-[linear-gradient(#292a2d,#202124)] p-1.5 shadow-[inset_0_1px_0_rgb(255_255_255/0.17),inset_0_0_0_1px_rgb(255_255_255/0.055),0_2px_6px_-1px_rgb(0_0_0/0.4),0_24px_48px_-20px_rgb(0_0_0/0.8)] ring-1 ring-transparent transition-shadow focus-within:ring-white/30 max-sm:gap-2 in-data-[dashboard-theme=light]:bg-[#fff] in-data-[dashboard-theme=light]:bg-none in-data-[dashboard-theme=light]:shadow-[inset_0_0_0_1px_rgb(20_22_28/0.1),0_1px_2px_rgb(20_22_28/0.05),0_20px_44px_-20px_rgb(20_22_28/0.24)] in-data-[dashboard-theme=light]:focus-within:ring-black/20"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <span aria-hidden="true" class="grid aspect-square h-full shrink-0 place-items-center rounded-full bg-[linear-gradient(#3b3c40,#2d2e32)] text-white/85 shadow-[inset_0_1px_0_rgb(255_255_255/0.14),0_1px_3px_rgb(0_0_0/0.35)] in-data-[dashboard-theme=light]:bg-[linear-gradient(#f8f8f9,#ededef)] in-data-[dashboard-theme=light]:text-black/70 in-data-[dashboard-theme=light]:shadow-[inset_0_1px_0_#fff,inset_0_0_0_1px_rgb(20_22_28/0.06)]">
          <PlaneIcon name="search" class="size-4" />
        </span>
        <input
          ref={input}
          type="text"
          aria-label={t("Twitch channel")}
          placeholder={t("A Twitch streamer's name or link")}
          autocomplete="off"
          autocapitalize="off"
          enterkeyhint="go"
          spellcheck={false}
          value={text()}
          onInput={(event) => {
            setText(event.currentTarget.value);
            setOpen(true);
          }}
          class="h-full min-w-0 flex-1 bg-transparent text-[16px] text-ellipsis text-foreground outline-none placeholder:text-(--plane-text-tertiary)"
        />
        <button
          type="submit"
          disabled={!!busy()}
          class="inline-flex h-full shrink-0 items-center rounded-full bg-[linear-gradient(#fff_35%,#e4e4e8)] px-5.5 text-[15px] font-medium tracking-[-0.01em] whitespace-nowrap text-[#0e0f11] shadow-[0_1px_2px_rgb(0_0_0/0.4),0_8px_18px_-8px_rgb(0_0_0/0.7)] transition-[filter] hover:brightness-90 focus-ring disabled:opacity-60 max-sm:px-4.5 in-data-[dashboard-theme=light]:bg-[linear-gradient(#303237,#131417)] in-data-[dashboard-theme=light]:text-[#fff] in-data-[dashboard-theme=light]:hover:brightness-125"
        >
          {t("Follow")}
        </button>
      </form>
      <Show when={open() && (shown().length || error())}>
        {/* A press here would take the focus, and with it the list. */}
        <div class="absolute inset-x-0 top-full z-20 mt-2 max-h-[min(420px,50svh)] overflow-y-auto rounded-2xl border border-(--plane-border-subtle-1) bg-popover p-1.5 shadow-(--plane-shadow-overlay-200)" onMouseDown={(event) => event.preventDefault()}>
          <Show when={error()}>
            <p class="px-3 py-3 text-[13px] text-muted-foreground" role="alert">
              {error()}
            </p>
          </Show>
          <ul class="flex flex-col">
            <For each={shown()}>
              {(person) => (
                <li class="relative flex items-center gap-3 rounded-lg px-2.5 py-2 hover:bg-(--plane-layer-transparent-hover)">
                  <ChannelPicture channel={{ twitch_picture: person.picture, twitch_name: person.name }} class="size-9 shrink-0" />
                  <span class="min-w-0 flex-1">
                    <span class="block truncate text-sm leading-5 font-medium text-foreground">{person.name}</span>
                    <span class="block truncate text-xs leading-4 text-muted-foreground">{person.detail}</span>
                  </span>
                  <Button
                    variant={mine(person.login) ? "ghost" : "secondary"}
                    class="shrink-0 gap-1.5 px-3 after:absolute after:inset-0 after:rounded-lg"
                    disabled={busy() === person.login}
                    aria-label={mine(person.login) ? t("Open {name}", { name: person.name }) : t("Follow {name}", { name: person.name })}
                    onClick={() => void take(person)}
                  >
                    <Show when={mine(person.login)} fallback={t("Follow")}>
                      <PlaneIcon name="check" class="size-3.5" />
                      {t({ message: "Following", context: "button: this streamer is followed" })}
                    </Show>
                  </Button>
                </li>
              )}
            </For>
          </ul>
        </div>
      </Show>
    </div>
  );
}

/** The homepage's own streams; an app built without the site does without. */
const Example = (props: { name: string }) => (
  <span class="relative block size-full overflow-hidden rounded-xl bg-black">
    <img src={`/site/hero-split/${props.name}.webp`} alt="" class="size-full object-cover" />
    <span class={LIT} />
  </span>
);

/** A picture's edge, lit from above as the homepage's are. */
export const LIT = "pointer-events-none absolute inset-0 rounded-[inherit] shadow-[inset_0_1px_0_rgb(255_255_255/0.3),inset_0_0_0_1px_rgb(255_255_255/0.1)]";

/** VOD Studio with nobody in it yet. Following takes none of their streams: that's Auto-scan. */
export function FollowStart(props: Adding) {
  return (
    <div class={VOD_PAGE}>
      <div class={cx(VOD_TOP, "relative z-10 md:pt-[max(1.25rem,8svh)]")}>
        <VodTitle />
        <p class="mt-4 max-w-[560px] text-center text-[16px] leading-6 text-balance text-muted-foreground">
          {/* Hyphens that don't break, or a line can end in "Auto-". */}
          {t("Follow a streamer and pick what goes to YouTube. With Auto-scan, every new stream is cut and transcribed for you.").replace(/-/g, "\u2011")}
        </p>
        <div class="mt-8 flex w-full justify-center">
          <FollowBox {...props} />
        </div>
      </div>
      <Show when={site}>
        <StreamWall bleed class="mt-12 pb-10 lg:mt-3 lg:pb-0" middle={<Example name="nick" />} left={<Example name="tarik" />} right={<Example name="pge4" />} />
      </Show>
    </div>
  );
}

/** `fresh`: just followed, so its menu opens by itself with Auto-scan in it. */
type StreamersProps = { live(channel: VodChannel): boolean; count(channel: VodChannel): number; fresh: string | null; onFresh(): void };

/** The streamers under the box, as a filter: one press shows only theirs. The picked one's arrow, or a right-click on any, opens its Auto-scan and settings. Kept to one line: who doesn't fit is under "more". */
export function Streamers(props: StreamersProps) {
  const vods = useVods();
  const several = () => vods.channels().length > 1;
  const [room, setRoom] = createSignal(Infinity);
  const [more, setMore] = createSignal(false);
  let row!: HTMLDivElement;
  /** Last seen widths, as a hidden chip can't be measured. */
  const widths = new Map<string, number>();
  const fit = () => {
    for (const chip of row.querySelectorAll<HTMLElement>("[data-chip]")) if (chip.getClientRects().length) widths.set(chip.dataset.chip!, chip.offsetWidth);
    const width = (id: string) => (widths.get(id) ?? 0) + GAP;
    const list = vods.channels();
    const start = several() ? width("everyone") : 0;
    if (list.reduce((sum, one) => sum + width(one.id), start) - GAP <= row.clientWidth) return setRoom(list.length);
    const picked = vods.picked();
    let used = start + width("more") + (picked ? width(picked.id) : 0);
    let count = picked ? 1 : 0;
    for (const one of list) {
      if (one.id === picked?.id) continue;
      if (used + width(one.id) - GAP > row.clientWidth) break;
      used += width(one.id);
      count++;
    }
    setRoom(count);
  };
  const shown = createMemo(() => {
    const list = vods.channels();
    if (room() >= list.length) return new Set(list.map((one) => one.id));
    const picked = vods.picked();
    const ids = list.filter((one) => one.id !== picked?.id).slice(0, picked ? room() - 1 : room()).map((one) => one.id);
    return new Set(picked ? [...ids, picked.id] : ids);
  });
  const hidden = () => vods.channels().filter((one) => !shown().has(one.id));
  onMount(() => {
    const observer = new ResizeObserver(fit);
    observer.observe(row);
    onCleanup(() => observer.disconnect());
  });
  createEffect(on([() => vods.channels().map((one) => `${one.id}${channelName(one)}${one.automatic}`).join(), () => vods.picked()?.id, () => hidden().length > 0], () => queueMicrotask(fit), { defer: true }));
  return (
    <div ref={row} class="flex w-[600px] max-w-full items-center justify-center gap-1 overflow-hidden">
      <Show when={several()}>
        <button type="button" data-chip="everyone" aria-pressed={!vods.picked()} class={cx(CHIP, "px-3 font-medium hover:bg-(--plane-layer-transparent-hover)", !vods.picked() ? PICKED : "text-muted-foreground")} onClick={() => vods.go({ tab: "streams", channel: null })}>
          {t("Everyone")}
        </button>
      </Show>
      {/* By place, as a changed setting makes the channel anew, which would close the menu open on it. */}
      <Index each={vods.channels()}>{(channel) => <Streamer {...props} channel={channel()} hidden={!shown().has(channel().id)} />}</Index>
      <Show when={hidden().length}>
        <Popover open={more()} onOpenChange={setMore} placement="bottom" gutter={6}>
          <PopoverTrigger data-chip="more" class={cx(CHIP, "px-3 text-muted-foreground hover:bg-(--plane-layer-transparent-hover) hover:text-foreground data-[expanded]:bg-(--plane-layer-transparent-hover)")}>
            {t("{count} more", { count: hidden().length })}
          </PopoverTrigger>
          <PopoverPortal>
            <PopoverContent
              class="w-60 rounded-xl p-1.5 shadow-(--plane-shadow-overlay-200)"
              tabIndex={-1}
              onOpenAutoFocus={(event) => {
                event.preventDefault();
                (event.currentTarget as HTMLElement).focus();
              }}
            >
              <For each={hidden()}>
                {(channel) => (
                  <button
                    type="button"
                    class="flex h-10 w-full items-center gap-2.5 rounded-lg px-2 text-left text-[13px] text-foreground outline-none hover:bg-(--plane-layer-transparent-hover) focus-visible:bg-(--plane-layer-transparent-hover)"
                    onClick={() => {
                      setMore(false);
                      vods.go({ tab: "streams", channel: channel.id });
                    }}
                  >
                    <ChannelPicture channel={channel} class="size-6 shrink-0" />
                    <span class="min-w-0 flex-1 truncate font-medium">{channelName(channel)}</span>
                    <Show when={channel.automatic}>
                      <span class="shrink-0 text-muted-foreground">{t("Auto-scan")}</span>
                    </Show>
                  </button>
                )}
              </For>
            </PopoverContent>
          </PopoverPortal>
        </Popover>
      </Show>
    </div>
  );
}

const GAP = 4;
const CHIP = "flex h-8 shrink-0 items-center rounded-lg text-[13px] text-foreground outline-none transition-colors focus-ring";
const PICKED = "bg-(--plane-layer-transparent-active) text-foreground";

function Streamer(props: StreamersProps & { channel: VodChannel; hidden: boolean }) {
  const vods = useVods();
  const [, setParams] = useSearchParams();
  const [open, setOpen] = createSignal(false);
  let chip!: HTMLDivElement;
  onMount(() => {
    if (props.fresh !== props.channel.id) return;
    setOpen(true);
    props.onFresh();
  });
  const several = () => vods.channels().length > 1;
  const only = () => several() && vods.picked()?.id === props.channel.id;
  const arrow = () => !several() || only() || open();
  const ROW = "h-8 w-full justify-start gap-2 px-2 text-[13px] font-normal text-foreground";
  const then = (act: () => void) => () => {
    setOpen(false);
    act();
  };
  return (
    <Popover open={open()} onOpenChange={setOpen} placement="bottom" gutter={6} anchorRef={() => chip}>
      <div
        ref={chip}
        data-chip={props.channel.id}
        class={cx(CHIP, props.hidden && "hidden", only() ? PICKED : "hover:bg-(--plane-layer-transparent-hover)", open() && !only() && "bg-(--plane-layer-transparent-hover)")}
        onContextMenu={(event) => {
          event.preventDefault();
          setOpen(true);
        }}
      >
        <button
          type="button"
          aria-pressed={several() ? only() : undefined}
          class={cx("flex h-full items-center gap-2 pl-1 outline-none focus-ring", arrow() ? "rounded-l-lg pr-1" : "rounded-lg pr-2.5")}
          onClick={() => (several() ? vods.go({ tab: "streams", channel: only() ? null : props.channel.id }) : setOpen(true))}
        >
          <span class="relative shrink-0">
            <ChannelPicture channel={props.channel} class="size-6" />
            <Show when={props.live(props.channel)}>
              <span class="absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full border-2 border-(--plane-surface-1) bg-destructive" />
            </Show>
          </span>
          <span class="max-w-40 truncate font-medium">{channelName(props.channel)}</span>
          <Show when={props.channel.automatic}>
            <span class="-ml-0.5 text-muted-foreground">{t("Auto-scan")}</span>
          </Show>
        </button>
        <PopoverTrigger aria-label={t("Settings")} class={cx("mr-0.5 flex size-7 items-center justify-center rounded-md text-(--plane-text-placeholder) outline-none transition-colors hover:bg-(--plane-layer-transparent-hover) hover:text-foreground focus-ring data-[expanded]:text-foreground", !arrow() && "sr-only focus-visible:not-sr-only")}>
          <PlaneIcon name="chevron-down" class="size-3.5 shrink-0" />
        </PopoverTrigger>
      </div>
      <PopoverPortal>
        <PopoverContent
          class="w-75 rounded-xl p-2 shadow-(--plane-shadow-overlay-200)"
          tabIndex={-1}
          onOpenAutoFocus={(event) => {
            // Its first control is the switch, which would open with a focus ring on it.
            event.preventDefault();
            (event.currentTarget as HTMLElement).focus();
          }}
        >
          <div class="flex items-center gap-3 px-2 pt-1.5 pb-3">
            <ChannelPicture channel={props.channel} class="size-11 shrink-0" />
            <div class="min-w-0">
              <p class="truncate text-[15px] leading-5 font-medium text-foreground">{channelName(props.channel)}</p>
              <p class="truncate text-xs leading-4 text-muted-foreground">
                <Show when={props.live(props.channel)}>
                  <span class="text-destructive">{t("Live now")}</span>
                  {" · "}
                </Show>
                {t("{count, plural, one {# stream} other {# streams}}", { count: props.count(props.channel) })}
              </p>
            </div>
          </div>
          <div class="rounded-lg bg-(--plane-layer-transparent-hover) p-3">
            <div class="flex items-center justify-between gap-3">
              <span class="text-[13px] font-medium text-foreground">{t("Auto-scan")}</span>
              <AutoScanSwitch channel={props.channel} />
            </div>
            <p class="mt-1.5 text-xs leading-4 text-muted-foreground">{SCANS()}</p>
          </div>
          <div class="mt-1.5 flex flex-col">
            <Button variant="ghost" class={ROW} onClick={then(() => setParams({ dashboard: "vod-settings", channel: props.channel.id, tab: undefined, stream: undefined, cut: undefined }))}>
              <PlaneIcon name="preferences" class="size-4 text-muted-foreground" />
              {t("Settings")}
            </Button>
            <Button variant="ghost" class={cx(ROW, "text-destructive hover:bg-destructive/10 hover:text-destructive")} onClick={then(() => void vods.remove(props.channel))}>
              <PlaneIcon name="trash" class="size-4 text-destructive" />
              {t("Remove")}
            </Button>
          </div>
        </PopoverContent>
      </PopoverPortal>
    </Popover>
  );
}
