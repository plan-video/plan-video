/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { useNavigate } from "@solidjs/router";
import ArrowUp from "lucide-solid/icons/arrow-up";
import Play from "lucide-solid/icons/play";
import Sparkles from "lucide-solid/icons/sparkles";
import { For, Match, Show, Switch, createEffect, createMemo, createSignal, on } from "solid-js";
import { toast } from "somoto";

import { PageToggle } from "@/components/dashboard/page-toggle";
import { planeButton } from "@/components/dashboard/plane-button";
import { buttonVariants } from "@/components/ui/button";
import { DropdownMenuItem, DropdownMenuSeparator } from "@/components/ui/dropdown-menu";
import { cx } from "@/lib/cva";
import { msg, t } from "@/lib/i18n";
import {
  askMoment,
  dismissMoment,
  hearStream,
  hearingLeft,
  learnHearingPace,
  lengthOf,
  loadHearingPace,
  partOfMoment,
  savePart,
  stopHearing,
  watchHearing,
  type StreamFacts,
  type VodMoment,
  type VodPart,
  type VodStream,
} from "@/lib/vod-studio";

import { FIELD_HINT, FIELD_LABEL, LengthBadge, MoreMenu, PILL_PRIMARY, SMALL_MUTED, StretchFrame, stretchOf } from "./vod-parts";
import { momentCut, publishRoute, stateOf, useVods } from "./vod-shared";

type Kind = "all" | "found" | "asked";
const KINDS = [
  { value: "all" as const, label: msg("All") },
  { value: "found" as const, label: msg("Found for you") },
  { value: "asked" as const, label: msg("You asked") },
];

const CARD = "flex flex-col gap-3 rounded-xl px-5 py-4 inset-ring inset-ring-(--plane-border-subtle)";
const SEND = buttonVariants({ size: "icon-square", class: "size-8" });
const STARTER =
  "h-8 rounded-full border border-(--plane-border-subtle-1) bg-(--plane-surface-1) px-3.5 text-[13px] leading-5 text-(--plane-text-secondary) outline-none press hover:border-(--plane-border-strong) hover:bg-(--plane-layer-transparent-hover) hover:text-(--plane-text-primary) focus-ring disabled:opacity-50";

/** Asks that fit nearly any stream, whatever is played in it. */
const EXAMPLES = [msg("The funniest moment"), msg("The best play"), msg("The biggest reaction")];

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

/** The first ask, shaped like the Assistant's box: Enter asks, Shift+Enter starts a new line. */
function AskBox(props: { value: string; busy: boolean; ref?: (input: HTMLTextAreaElement) => void; onInput(value: string): void; onSubmit(event: SubmitEvent): void }) {
  return (
    <form
      class="flex w-full max-w-[640px] flex-col rounded-xl border border-(--plane-border-subtle-1) bg-(--plane-layer-2) text-left transition-colors focus-within:border-(--plane-border-strong)"
      onSubmit={(event) => props.onSubmit(event)}
    >
      <textarea
        ref={props.ref}
        rows={2}
        class="w-full resize-none bg-transparent px-4 pt-3.5 pb-1 text-[14px] leading-[22px] text-(--plane-text-primary) caret-(--plane-accent-primary) outline-none placeholder:text-(--plane-text-placeholder)"
        value={props.value}
        maxlength={200}
        disabled={props.busy}
        placeholder={t("Ask for a moment, like “when I talk about the referees”")}
        aria-label={t("Ask for a moment")}
        onInput={(event) => props.onInput(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key !== "Enter" || event.shiftKey || event.isComposing) return;
          event.preventDefault();
          event.currentTarget.form?.requestSubmit();
        }}
      />
      <div class="flex justify-end px-2.5 pb-2.5">
        <button type="submit" class={planeButton({ variant: "primary", size: "lg", class: "size-7 rounded-full px-0" })} disabled={props.busy || !props.value.trim()} aria-label={t("Ask")} title={t("Ask")}>
          <Show when={!props.busy} fallback={<span class="size-3.5 animate-spin rounded-full border-2 border-current border-t-transparent motion-reduce:animate-none" />}>
            <ArrowUp class="size-4" aria-hidden="true" />
          </Show>
        </button>
      </div>
    </form>
  );
}

/** A moment's mark: hollow when Claude found it, filled when it was asked for. */
export function MomentMark(props: { asked: boolean; class?: string }) {
  return <span aria-hidden="true" class={cx("block size-2 shrink-0 rotate-45 rounded-[1px] border-[1.5px]", props.asked ? "border-primary bg-primary" : "border-current", props.class)} />;
}

/** A stream's moments: the sections Claude found and the ones asked for, each one click from a video of its own. */
export function StreamMoments(props: { vod: string; seconds: number; facts: StreamFacts; heard: VodStream | undefined; moments: VodMoment[]; saved: VodPart[] }) {
  const vods = useVods();
  const [busy, setBusy] = createSignal(false);
  const [question, setQuestion] = createSignal("");
  const [asking, setAsking] = createSignal(false);
  const [kind, setKind] = createSignal<Kind>("all");
  const [waiting, setWaiting] = createSignal(readWaiting(props.vod));
  let input: HTMLTextAreaElement | undefined;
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
      toast.error(error instanceof Error ? error.message : String(error));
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

  const stop = async () => {
    const heard = props.heard;
    if (!heard) return;
    setBusy(true);
    try {
      await stopHearing(heard.id);
      wait("");
      await vods.refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };

  const savedPace = loadHearingPace();
  const watching = createMemo(() => (props.vod, watchHearing()));
  const seenPace = createMemo<number | null>((seen) => (props.heard?.state === "hearing" ? (watching()(props.heard.heard_s) ?? seen) : seen), null);
  createEffect(on(() => props.heard?.state === "finding", (finding) => finding && seenPace() && learnHearingPace(seenPace()!)));
  // In whole minutes, and not ticking back up by one while the guess settles.
  const left = createMemo<number | null>((shown) => {
    const heard = props.heard;
    const guess = heard ? hearingLeft(heard, seenPace() ?? savedPace, vods.streams()) : null;
    if (guess === null) return null;
    const minutes = Math.max(1, Math.round(guess / 60));
    return shown == null || minutes < shown || minutes > shown + 1 ? minutes : shown;
  }, null);

  const shown = () => props.moments.filter((moment) => kind() === "all" || (kind() === "asked") === !!moment.asked);
  const heardShare = () => Math.min(1, (props.heard?.heard_s ?? 0) / Math.max(1, props.seconds));

  return (
    <Switch>
      <Match when={!props.heard}>
        <div class="flex flex-col items-center gap-4 px-2 pt-10 pb-12 text-center">
          <h2 class="mb-1 text-[24px] leading-8 font-medium tracking-[-0.02em] text-(--plane-text-primary)">{t("What happened in this stream?")}</h2>
          <AskBox ref={(el) => (input = el)} value={question()} busy={busy()} onInput={setQuestion} onSubmit={submit} />
          <div class="flex flex-wrap justify-center gap-2">
            <For each={EXAMPLES}>
              {(example) => (
                <button
                  type="button"
                  class={STARTER}
                  disabled={busy()}
                  onClick={() => {
                    setQuestion(t(example));
                    input?.focus();
                  }}
                >
                  {t(example)}
                </button>
              )}
            </For>
          </div>
          <div class="mt-4 flex w-full max-w-[640px] items-center gap-3 text-[12px] text-(--plane-text-tertiary) before:h-px before:flex-1 before:bg-(--plane-border-subtle-1) after:h-px after:flex-1 after:bg-(--plane-border-subtle-1)">{t("or")}</div>
          <button type="button" class={planeButton({ variant: "secondary", size: "xl", class: "gap-1.5 px-3" })} disabled={busy()} onClick={() => void start()}>
            <Sparkles class="size-4 text-(--plane-text-secondary)" aria-hidden="true" />
            {t("Find every moment")}
          </button>
          <p class="-mt-1 text-[12px] text-pretty text-(--plane-text-tertiary)">{t("Either way, it counts as one of this month's streams.")}</p>
        </div>
      </Match>
      <Match when={props.heard?.state === "failed"}>
        <div class={CARD}>
          <span class={FIELD_LABEL}>{t("This stream couldn't be heard")}</span>
          <p class={cx(FIELD_HINT, "text-destructive")}>{props.heard?.error || t("Try again in a moment.")}</p>
          <button type="button" class={cx(PILL_PRIMARY, "self-start")} disabled={busy()} onClick={() => void hear()}>
            {t("Try again")}
          </button>
        </div>
      </Match>
      <Match when={props.heard?.state !== "ready"}>
        <div class={CARD} role="status">
          <div class="flex items-center justify-between gap-3">
            <span class={FIELD_LABEL}>{props.heard?.state === "finding" ? t("Picking the moments") : t("Listening to the stream")}</span>
            <div class="flex shrink-0 items-center gap-3">
              <Show when={left()}>{(minutes) => <span class="text-[13px] text-muted-foreground tabular-nums">{t("About {count, plural, one {# minute} other {# minutes}} left", { count: minutes() })}</span>}</Show>
              <button type="button" class={SMALL_MUTED} disabled={busy()} onClick={() => void stop()}>
                {t("Stop")}
              </button>
            </div>
          </div>
          <p class={FIELD_HINT}>
            {props.heard?.state === "finding"
              ? t("The whole stream is heard. Its moments show up here in a minute or two.")
              : props.heard?.state === "waiting"
                ? t("It's next in line. Moments show up here once it's heard.")
                : t("{heard} of {length} heard. Moments show up here once it's done.", { heard: lengthOf(props.heard?.heard_s ?? 0), length: lengthOf(props.seconds) })}
          </p>
          <Show when={waiting()}>{(asked) => <p class={FIELD_HINT}>{t("Your question comes next: “{question}”.", { question: asked() })}</p>}</Show>
          <span class="block h-1 overflow-hidden rounded-full bg-foreground/10">
            <span
              class="block h-full rounded-full bg-primary transition-[width] duration-500 motion-reduce:transition-none"
              style={{ width: `${Math.max(2, Math.round((props.heard?.state === "finding" ? 1 : heardShare()) * 100))}%` }}
            />
          </span>
        </div>
      </Match>
      <Match when={props.heard}>
        <div class="flex flex-col gap-5">
          <AskBar class="w-full max-w-[640px]" value={question()} busy={asking()} onInput={setQuestion} onSubmit={submit} />

          <Show when={props.moments.some((moment) => moment.asked)}>
            <div class="flex">
              <PageToggle label={t("Moments")} options={KINDS} value={kind()} onChange={setKind} />
            </div>
          </Show>

          <Show when={shown().length} fallback={<p class={FIELD_HINT}>{t("No part stood out on its own. Ask for one above.")}</p>}>
            <div class="grid grid-cols-[repeat(auto-fill,minmax(280px,1fr))] gap-x-4 gap-y-6">
              <For each={shown()}>{(moment) => <MomentCard moment={moment} vod={props.vod} facts={props.facts} saved={props.saved} />}</For>
            </div>
          </Show>
        </div>
      </Match>
    </Switch>
  );
}

function MomentCard(props: { moment: VodMoment; vod: string; facts: StreamFacts; saved: VodPart[] }) {
  const vods = useVods();
  const navigate = useNavigate();
  const [busy, setBusy] = createSignal(false);
  const part = () => partOfMoment(props.moment, props.saved);
  /** Its own part while that can still change; otherwise the moment, to watch and cut again. */
  const open = () => {
    const own = part();
    vods.go({ cut: own?.state === "suggested" ? own.id : momentCut(props.moment) });
  };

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
  const publish = () =>
    act(async () => {
      const id = part()?.id ?? (await save());
      navigate(publishRoute({ id }));
    });
  const add = () =>
    act(async () => {
      await save();
      await vods.refresh();
    });
  const dismiss = () =>
    act(async () => {
      await dismissMoment(props.moment.id);
      await vods.refresh();
    });

  return (
    <article class="flex min-w-0 flex-col gap-3">
      <button type="button" class="group/frame relative aspect-video overflow-hidden rounded-xl bg-(--plane-layer-3) outline-none focus-ring" aria-label={t("Watch and cut")} title={t("Watch and cut")} onClick={open}>
        <StretchFrame vod={props.vod} start={props.moment.start_s} end={props.moment.end_s} fallback={props.facts.thumb ?? null} />
        <span class="absolute inset-0 grid place-items-center bg-black/0 transition-colors group-hover/frame:bg-black/25">
          <span class="grid size-11 place-items-center rounded-full bg-black/60 text-white opacity-0 transition-opacity group-hover/frame:opacity-100 group-focus-visible/frame:opacity-100">
            <Play class="size-5 translate-x-px fill-current" />
          </span>
        </span>
        <LengthBadge start={props.moment.start_s} end={props.moment.end_s} />
      </button>
      <div class="flex min-w-0 items-start gap-2 px-0.5">
        <div class="flex min-w-0 flex-1 flex-col gap-0.5">
          <button type="button" class="line-clamp-2 rounded-sm text-left text-sm font-medium text-foreground outline-none hover:underline focus-ring" title={props.moment.reason || undefined} onClick={open}>
            {props.moment.title}
          </button>
          <span class="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground tabular-nums">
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
            <Show when={part()}>
              {(found) => (
                <span class={cx("truncate", found().state === "failed" && "text-destructive")}>· {found().state === "suggested" ? t("In Videos") : stateOf(found())}</span>
              )}
            </Show>
          </span>
        </div>
        <Show when={!part() || part()!.state === "suggested"}>
          <div class="-mt-1 -mr-1.5 shrink-0">
            <MoreMenu>
              <DropdownMenuItem tone="neutral" disabled={busy()} onSelect={() => void publish()}>
                {t("Publish")}
              </DropdownMenuItem>
              <Show when={!part()}>
                <DropdownMenuItem tone="neutral" disabled={busy()} onSelect={() => void add()}>
                  {t("Add to videos")}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem tone="neutral" disabled={busy()} onSelect={() => void dismiss()}>
                  {t("Dismiss")}
                </DropdownMenuItem>
              </Show>
            </MoreMenu>
          </div>
        </Show>
      </div>
    </article>
  );
}
