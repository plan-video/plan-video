/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { useNavigate } from "@solidjs/router";
import ArrowUp from "lucide-solid/icons/arrow-up";
import Sparkles from "lucide-solid/icons/sparkles";
import { For, Match, Show, Switch, createEffect, createMemo, createSignal, on, type JSX } from "solid-js";
import { toast } from "somoto";

import { PageToggle } from "@/components/dashboard/page-toggle";
import { buttonVariants } from "@/components/ui/button";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { cx } from "@/lib/cva";
import { msg, t } from "@/lib/i18n";
import {
  askMoment,
  clockOf,
  dismissMoment,
  findGames,
  hearStream,
  hearingLeft,
  learnHearingPace,
  lengthOf,
  loadHearingPace,
  partOfMoment,
  savePart,
  stopHearing,
  watchHearing,
  vodsOutShown,
  type StreamFacts,
  type VodMoment,
  type VodPart,
  type VodStream,
} from "@/lib/vod-studio";

import { FIELD_HINT, FIELD_LABEL, LengthBadge, MoreMenu, PILL_PRIMARY, SMALL_MUTED, SMALL_PRIMARY, StretchFrame, VideoFrame, stretchOf } from "./vod-parts";
import { momentCut, publishRoute, useVods } from "./vod-shared";

type Kind = "all" | "games" | "moments" | "asked";
const KINDS = [
  { value: "all" as const, label: msg("All") },
  { value: "games" as const, label: msg("Games") },
  { value: "moments" as const, label: msg("Moments") },
  { value: "asked" as const, label: msg("You asked") },
];
const isKind = (kind: Kind, moment: VodMoment) =>
  kind === "all" || (kind === "games" ? moment.kind === "game" : kind === "asked" ? !!moment.asked : moment.kind !== "game" && !moment.asked);

/** Streams being looked through for games: kept while VOD Studio is open, so leaving the page doesn't lose it. */
const [looking, setLooking] = createSignal<ReadonlySet<string>>(new Set());

const CARD = "flex flex-col gap-3 rounded-xl px-5 py-4 inset-ring inset-ring-(--plane-border-subtle)";
const SEND = buttonVariants({ size: "icon-square", class: "size-8" });
/** A question asked before the stream was heard waits on this device, and is asked once it is. */
const waitingKey = (vod: string) => `plan.vod-studio.ask.${vod}`;

function readWaiting(vod: string): string {
  try {
    return localStorage.getItem(waitingKey(vod)) ?? "";
  } catch {
    return "";
  }
}

function keepWaiting(vod: string, question: string) {
  try {
    if (question) localStorage.setItem(waitingKey(vod), question);
    else localStorage.removeItem(waitingKey(vod));
  } catch {
    // Without storage the question is still asked while this page stays open.
  }
}

function AskBar(props: { value: string; busy: boolean; class?: string; ref?: (input: HTMLInputElement) => void; onInput(value: string): void; onSubmit(event: SubmitEvent): void }) {
  return (
    <form
      class={cx("flex h-11 items-center gap-2.5 rounded-xl bg-(--plane-layer-1) pr-1.5 pl-3.5 inset-ring inset-ring-(--plane-border-subtle) focus-within:inset-ring-(--plane-border-strong)", props.class)}
      onSubmit={(event) => props.onSubmit(event)}
    >
      <Sparkles class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      <input
        ref={props.ref}
        class="h-full min-w-0 flex-1 bg-transparent text-[14px] text-foreground outline-none placeholder:text-muted-foreground"
        value={props.value}
        maxlength={200}
        disabled={props.busy}
        placeholder={t("Ask for a moment, like “when I talk about the referees”")}
        aria-label={t("Ask for a moment")}
        onInput={(event) => props.onInput(event.currentTarget.value)}
      />
      <button type="submit" class={SEND} disabled={props.busy || !props.value.trim()} aria-label={t("Ask")} title={t("Ask")}>
        <Show when={!props.busy} fallback={<span class="size-4 animate-spin rounded-full border-2 border-current border-t-transparent motion-reduce:animate-none" />}>
          <ArrowUp class="size-4" />
        </Show>
      </button>
    </form>
  );
}

/** A moment's mark: hollow when Claude found it, filled when it was asked for. */
export function MomentMark(props: { asked: boolean; class?: string }) {
  return <span aria-hidden="true" class={cx("block size-2 shrink-0 rotate-45 rounded-[1px] border-[1.5px]", props.asked ? "border-primary bg-primary" : "border-current", props.class)} />;
}

/** What was found in a stream, games and moments in stream order, each one click from a video of its own. `left` is the part of `found` not made into a video yet. */
export function StreamFound(props: { heading: JSX.Element; vod: string; seconds: number; facts: StreamFacts; heard: VodStream | undefined; found: VodMoment[]; left: VodMoment[]; saved: VodPart[]; playsGames: boolean }) {
  const vods = useVods();
  const [busy, setBusy] = createSignal(false);
  const [question, setQuestion] = createSignal("");
  const [asking, setAsking] = createSignal(false);
  const [kind, setKind] = createSignal<Kind>("all");
  const [waiting, setWaiting] = createSignal(readWaiting(props.vod));
  createEffect(on(() => props.vod, (vod) => setWaiting(readWaiting(vod)), { defer: true }));

  const hear = async (): Promise<boolean> => {
    const channel = vods.channel();
    if (!channel) return false;
    setBusy(true);
    try {
      await hearStream(channel.id, props.vod, props.facts, props.seconds);
      await vods.refresh();
      return true;
    } catch (error) {
      if (!vodsOutShown(error)) toast.error(error instanceof Error ? error.message : String(error));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const wait = (asked: string) => {
    keepWaiting(props.vod, asked);
    setWaiting(asked);
  };

  /** Listening starts either way; a question goes with it, to be asked once the stream is heard. */
  const start = async (asked = "") => {
    if (asked) wait(asked);
    if (await hear()) setQuestion("");
    else if (asked) wait("");
  };

  const submit = (event: SubmitEvent) => {
    event.preventDefault();
    const asked = question().trim();
    if (!asked) return;
    if (props.heard) void askFor(asked);
    else void start(asked);
  };

  const askFor = async (asked: string) => {
    const heard = props.heard;
    if (!heard || !asked || asking()) return;
    setAsking(true);
    try {
      const found = await askMoment(heard.id, asked);
      if (!found.length) toast(t("Nothing like that came up in this stream."));
      else {
        setQuestion("");
        setKind("all");
      }
      await vods.refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error));
    } finally {
      setAsking(false);
    }
  };

  createEffect(() => {
    const asked = waiting();
    if (!asked || props.heard?.state !== "ready" || asking()) return;
    wait("");
    setQuestion(asked);
    void askFor(asked);
  });

  const ready = () => props.heard?.state === "ready";
  const games = () => props.found.filter((moment) => moment.kind === "game");
  const kinds = () => KINDS.filter((one) => one.value === "all" || props.left.some((moment) => isKind(one.value, moment)));
  const current = () => (kinds().some((one) => one.value === kind()) ? kind() : "all");
  const shown = () => props.left.filter((moment) => isKind(current(), moment));
  const gameNumber = (moment: VodMoment) => (moment.kind === "game" ? games().indexOf(moment) + 1 : 0);

  const look = async () => {
    const heard = props.heard;
    if (!heard || looking().has(heard.id)) return;
    setLooking((set) => new Set(set).add(heard.id));
    try {
      const found = await findGames(heard.id);
      if (!found.length) toast(t("No games were found in this stream."));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error));
    } finally {
      await vods.refresh().catch(() => {});
      setLooking((set) => new Set([...set].filter((id) => id !== heard.id)));
    }
  };

  return (
    <Switch>
      <Match when={props.heard?.state === "failed"}>
        {props.heading}
        <div class={cx(CARD, "max-w-[720px]")}>
          <span class={FIELD_LABEL}>{t("This stream couldn't be heard")}</span>
          <p class={cx(FIELD_HINT, "text-destructive")}>{props.heard?.error || t("Try again in a moment.")}</p>
          <button type="button" class={cx(PILL_PRIMARY, "self-start")} disabled={busy()} onClick={() => void hear()}>
            {t("Try again")}
          </button>
        </div>
      </Match>
      <Match when={props.heard}>
        {(heard) => (
          <div class="flex flex-col gap-4">
            <div class="flex min-h-7 items-center justify-between gap-4">
              {props.heading}
              <Show when={kinds().length > 2}>
                <PageToggle label={t("Show")} options={kinds()} value={current()} onChange={setKind} />
              </Show>
            </div>
            <Show when={ready() && heard().error}>
              {(error) => (
                <p class={FIELD_HINT} role="alert">
                  {t("The rest of the stream couldn't be heard.")} {error()}
                </p>
              )}
            </Show>
            <Show when={ready()}>
              <AskBar class="w-full" value={question()} busy={asking()} onInput={setQuestion} onSubmit={submit} />
            </Show>

            <Show
              when={shown().length || !ready()}
              fallback={<p class={FIELD_HINT}>{props.found.length && !props.left.length ? t("Everything found is in Videos. Ask for more above.") : t("No part stood out on its own. Ask for one above.")}</p>}
            >
              <div class="mt-2 grid grid-cols-[repeat(auto-fill,minmax(280px,1fr))] gap-x-4 gap-y-6">
                <For each={shown()}>{(moment) => <FoundCard moment={moment} game={gameNumber(moment)} vod={props.vod} facts={props.facts} saved={props.saved} />}</For>
              </div>
            </Show>

            <Switch>
              <Match when={!ready()}>{null}</Match>
              <Match when={looking().has(heard().id)}>
                <p class={cx(FIELD_HINT, "flex items-center gap-2")} role="status">
                  <span class="size-3.5 animate-spin rounded-full border-2 border-current border-t-transparent motion-reduce:animate-none" aria-hidden="true" />
                  {t("Looking for games…")} {t("About a minute left")}
                </p>
              </Match>
              <Match when={games().length}>
                <Show when={current() === "games"}>
                  <button type="button" class={cx(SMALL_MUTED, "self-start")} onClick={() => void look()}>
                    {t("Look again")}
                  </button>
                </Show>
              </Match>
              <Match when={props.playsGames && heard().games_at}>
                <p class={FIELD_HINT}>
                  {t("No games were found in this stream.")}{" "}
                  <button type="button" class="rounded-sm text-primary outline-none hover:underline focus-ring" onClick={() => void look()}>
                    {t("Look again")}
                  </button>
                </p>
              </Match>
              <Match when={props.playsGames}>
                <p class={FIELD_HINT}>
                  {t("This stream was heard before games were looked for.")}{" "}
                  <button type="button" class="rounded-sm text-primary outline-none hover:underline focus-ring" onClick={() => void look()}>
                    {t("Look for games")}
                  </button>
                </p>
              </Match>
            </Switch>
          </div>
        )}
      </Match>
    </Switch>
  );
}

/** How far listening has got, shown under the stream's timeline while its moments are being found. */
export function HearingStatus(props: { vod: string; heard: VodStream; whole: boolean }) {
  const vods = useVods();
  const [busy, setBusy] = createSignal(false);
  const waiting = createMemo(() => readWaiting(props.vod));

  const stop = async () => {
    setBusy(true);
    try {
      await stopHearing(props.heard.id);
      keepWaiting(props.vod, "");
      await vods.refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };

  const savedPace = loadHearingPace();
  const watching = createMemo(() => (props.vod, watchHearing()));
  const seenPace = createMemo<number | null>((seen) => (props.heard.state === "hearing" ? (watching()(props.heard.heard_s) ?? seen) : seen), null);
  createEffect(on(() => props.heard.state === "finding", (finding) => finding && seenPace() && learnHearingPace(seenPace()!)));
  // In whole minutes, and not ticking back up by one while the guess settles.
  const left = createMemo<number | null>((shown) => {
    const guess = hearingLeft(props.heard, seenPace() ?? savedPace, vods.streams());
    if (guess === null) return null;
    const minutes = Math.max(1, Math.round(guess / 60));
    return shown == null || minutes < shown || minutes > shown + 1 ? minutes : shown;
  }, null);

  return (
    <div class="flex flex-col gap-1" role="status">
      <div class="flex min-h-7 items-center justify-between gap-3">
        <p class="min-w-0 truncate text-[13px] text-muted-foreground">
          <span class={FIELD_LABEL}>{props.heard.state === "finding" ? t("Picking the moments") : t("Listening to the stream")}</span>
          {" · "}
          {props.heard.state === "finding"
            ? props.whole
              ? t("Whole stream heard")
              : t("Heard up to {at}", { at: clockOf(props.heard.seconds) })
            : props.heard.state === "waiting"
              ? t("Next in line")
              : t("{heard} of {length} heard", { heard: lengthOf(props.heard.heard_s), length: lengthOf(props.heard.seconds) })}
        </p>
        <div class="flex shrink-0 items-center gap-3">
          <Show when={left()}>{(minutes) => <span class="text-[13px] text-muted-foreground tabular-nums max-sm:hidden">{t("About {count, plural, one {# minute} other {# minutes}} left", { count: minutes() })}</span>}</Show>
          <button type="button" class={SMALL_MUTED} disabled={busy()} onClick={() => void stop()}>
            {t("Stop")}
          </button>
        </div>
      </div>
      <Show when={waiting()}>{(asked) => <p class={FIELD_HINT}>{t("Your question comes next: “{question}”.", { question: asked() })}</p>}</Show>
    </div>
  );
}

/** What opens to watch and cut a find: its own part while that can still change, otherwise the moment itself. */
export function cutOfMoment(moment: VodMoment, saved: VodPart[]): string {
  const own = partOfMoment(moment, saved);
  return own?.state === "suggested" ? own.id : momentCut(moment);
}

/** What can be done with a moment or a game: watch and cut it, publish it, keep it with the videos, or dismiss it. */
export function useMomentActions(props: { moment: VodMoment; vod: string; facts: StreamFacts; saved: VodPart[] }) {
  const vods = useVods();
  const navigate = useNavigate();
  const [busy, setBusy] = createSignal(false);
  const part = () => partOfMoment(props.moment, props.saved);
  const open = () => vods.go({ stream: props.vod, cut: cutOfMoment(props.moment, props.saved) });

  const act = async (work: () => Promise<void>) => {
    setBusy(true);
    try {
      await work();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };
  const save = async () => {
    const channel = vods.channel();
    if (!channel) throw new Error(t("Pick a channel first."));
    return savePart(channel.id, props.vod, props.facts, { start: props.moment.start_s, end: props.moment.end_s, label: props.moment.title });
  };
  return {
    busy,
    part,
    open,
    publish: () =>
      act(async () => {
        const id = part()?.id ?? (await save());
        navigate(publishRoute({ id }));
      }),
    add: () =>
      act(async () => {
        await save();
        await vods.refresh();
      }),
    dismiss: () =>
      act(async () => {
        await dismissMoment(props.moment.id);
        await vods.refresh();
      }),
  };
}

/** The quieter button, readable on any frame. */
const ON_PICTURE = cx(SMALL_MUTED, "bg-black/60 text-white shadow-none hover:bg-black/75 active:bg-black/80");

/** One game or moment as a card, like a video: its frame opens it to watch and cut. */
function FoundCard(props: { moment: VodMoment; game: number; vod: string; facts: StreamFacts; saved: VodPart[] }) {
  const actions = useMomentActions(props);
  return (
    <article class="flex h-full min-w-0 flex-col gap-3">
      <VideoFrame
        onOpen={() => actions.open()}
        actions={() => (
          <>
            <button type="button" class={SMALL_PRIMARY} disabled={actions.busy()} onClick={() => void actions.publish()}>
              {t("Publish")}
            </button>
            <button type="button" class={ON_PICTURE} disabled={actions.busy()} onClick={() => void actions.add()}>
              {t("Add to videos")}
            </button>
          </>
        )}
      >
        <StretchFrame vod={props.vod} start={props.moment.start_s} end={props.moment.end_s} fallback={props.facts.thumb ?? null} />
        <LengthBadge start={props.moment.start_s} end={props.moment.end_s} />
      </VideoFrame>
      <div class="flex min-w-0 items-start gap-2 px-0.5">
        <div class="flex min-w-0 flex-1 flex-col gap-1">
          <span class="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground tabular-nums">
            <Show when={props.game}>
              <span class="shrink-0 font-medium text-foreground">{t("Game {number}", { number: props.game })}</span>
              <span class="shrink-0">·</span>
            </Show>
            <Show when={props.moment.asked}>
              {(asked) => (
                <>
                  <MomentMark asked class="size-1.5" />
                  <span class="truncate text-primary">{t("You asked: {question}", { question: asked() })}</span>
                  <span class="shrink-0">·</span>
                </>
              )}
            </Show>
            <span class="shrink-0">{stretchOf(props.moment.start_s, props.moment.end_s)}</span>
            <Show when={props.moment.result}>
              {(result) => (
                <span class={cx("shrink-0 rounded-full px-1.5 text-[11px] leading-[18px] font-medium", result() === "won" ? "bg-success-accent text-success-accent-foreground" : "bg-destructive-accent text-destructive-accent-foreground")}>
                  {result() === "won" ? t("Win") : t("Loss")}
                </span>
              )}
            </Show>
          </span>
          <button type="button" class="line-clamp-2 rounded-sm text-left text-sm font-medium text-foreground outline-none hover:underline focus-ring" title={props.moment.reason || undefined} onClick={() => actions.open()}>
            {props.moment.title}
          </button>
        </div>
        <span class="-mt-1.5 -mr-1.5 shrink-0">
          <MoreMenu>
            <DropdownMenuItem tone="neutral" disabled={actions.busy()} onSelect={() => void actions.dismiss()}>
              {t("Dismiss")}
            </DropdownMenuItem>
          </MoreMenu>
        </span>
      </div>
    </article>
  );
}
