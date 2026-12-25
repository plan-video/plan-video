/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { useNavigate } from "@solidjs/router";
import ArrowUp from "lucide-solid/icons/arrow-up";
import Sparkles from "lucide-solid/icons/sparkles";
import { For, Match, Show, Switch, createEffect, createMemo, createSignal, on, type JSX } from "solid-js";
import { toast } from "somoto";

import { Icon } from "@/components/dashboard/dashboard-icon";
import { MediaNotice } from "@/components/sidebar-left/media-tile";
import { Button } from "@/components/ui/button";
import { cx } from "@/lib/cva";
import { t } from "@/lib/i18n";
import { LEAST_HEARD_ON } from "@/lib/vod-rules";
import { askMoment, clockOf, findGames, hearingLeft, learnHearingPace, lengthOf, loadHearingPace, playsGames, stopHearing, watchHearing, type VodMoment, type VodStream } from "@/lib/vod-studio";

import { VodCard } from "./vod-card";
import { said, type Desk } from "./vod-desk";
import { publishRoute, useVods } from "./vod-shared";
import { WIDE } from "./vod-videos";

/** Streams being looked through for games: kept while VOD Studio is open, so leaving the page doesn't lose it. */
const [looking, setLooking] = createSignal<ReadonlySet<string>>(new Set());

const HINT = "text-[11px] leading-4 text-pretty text-muted-foreground";

/** What was found in a stream, each a press from being one of its videos, with a field to ask for more. */
export function MomentList(props: { desk: Desk; onPress(id: string): void; onPeek(id: string): void; onAdded(id: string): void }) {
  const desk = props.desk;
  const vods = useVods();
  const navigate = useNavigate();
  const [question, setQuestion] = createSignal("");
  const [asking, setAsking] = createSignal(false);
  const ids = createMemo(() => desk.moments().map((moment) => moment.id), undefined, { equals: (a, b) => a.length === b.length && a.every((id, i) => id === b[i]) });
  const ready = () => desk.heard()?.state === "ready";

  const ask = async (event: SubmitEvent) => {
    event.preventDefault();
    const heard = desk.heard();
    const asked = question().trim();
    if (!heard || !asked || asking()) return;
    setAsking(true);
    try {
      const found = await askMoment(heard.id, asked);
      if (!found.length) toast(t("Nothing like that came up in this stream."));
      else setQuestion("");
      await vods.refresh();
      if (found[0]) props.onPress(found[0].id);
    } catch (error) {
      said(error);
    } finally {
      setAsking(false);
    }
  };

  const look = async () => {
    const heard = desk.heard();
    if (!heard || looking().has(heard.id)) return;
    setLooking((set) => new Set(set).add(heard.id));
    try {
      const found = await findGames(heard.id);
      if (!found.length) toast(t("No games were found in this stream."));
    } catch (error) {
      said(error);
    } finally {
      await vods.refresh().catch(() => {});
      setLooking((set) => new Set([...set].filter((id) => id !== heard.id)));
    }
  };

  const rangeOf = (moment: VodMoment) => ({ start: moment.start_s, end: moment.end_s, label: moment.title });
  const add = async (moment: VodMoment) => {
    const part = await desk.add(rangeOf(moment));
    if (part) props.onAdded(part.id);
  };
  const publish = async (moment: VodMoment) => {
    const part = await desk.add(rangeOf(moment));
    if (part) navigate(publishRoute(part));
  };

  return (
    <Switch>
      <Match when={!desk.heard()}>
        <Notice text={t("Listens to the stream for the parts worth a video of their own. Counts as one of this month's streams.")} title={t("No moments yet")}>
          <Button class="h-8 px-3.5 text-[11px]!" disabled={desk.busy()} onClick={() => void desk.hear()}>
            {playsGames(desk.chapters()) ? t("Find moments and games") : t("Find moments")}
          </Button>
        </Notice>
      </Match>
      <Match when={desk.heard()?.state === "failed"}>
        <Notice title={t("This stream couldn't be heard")} text={desk.heard()?.error || t("Try again in a moment.")} alert>
          <Button class="h-8 px-3.5 text-[11px]!" disabled={desk.busy()} onClick={() => void desk.hear()}>
            {t("Try again")}
          </Button>
        </Notice>
      </Match>
      <Match when={true}>
        <Show when={desk.listening()}>{(heard) => <Listening heard={heard()} whole={!desk.stream().live && desk.seconds() - heard().seconds < LEAST_HEARD_ON} />}</Show>
        <Show when={ready()}>
          <form class="mx-2 mb-2 flex h-8 shrink-0 items-center gap-2 rounded-md bg-foreground/6 pr-1 pl-2.5 transition-colors focus-within:inset-ring-1 focus-within:inset-ring-ring hover:bg-foreground/8" onSubmit={(event) => void ask(event)}>
            <Sparkles class="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
            <input
              class="h-full min-w-0 flex-1 bg-transparent text-[11px] text-foreground outline-none placeholder:text-muted-foreground"
              value={question()}
              maxlength={200}
              disabled={asking()}
              placeholder={t("Ask for a moment")}
              title={t("Ask for a moment, like “when I talk about the referees”")}
              aria-label={t("Ask for a moment")}
              onInput={(event) => setQuestion(event.currentTarget.value)}
              onKeyDown={(event) => event.key === "Escape" && event.currentTarget.blur()}
            />
            <button type="submit" class="grid size-6 shrink-0 place-items-center rounded text-foreground outline-none hover:bg-accent focus-ring disabled:text-muted-foreground disabled:hover:bg-transparent" disabled={asking() || !question().trim()} aria-label={t("Ask")} title={t("Ask")}>
              <Show when={!asking()} fallback={<Icon name="spinner-loader" class="size-3.5 animate-spin" />}>
                <ArrowUp class="size-3.5" />
              </Show>
            </button>
          </form>
          <Show when={desk.heard()?.error}>
            {(error) => (
              <p class={cx(HINT, "px-3 pb-2")} role="alert">
                {t("The rest of the stream couldn't be heard.")} {error()}
              </p>
            )}
          </Show>
          <Show when={!ids().length}>
            <p class={cx(HINT, "px-3 py-4 text-center")}>{desk.found().length ? t("Everything found is in Videos. Ask for more above.") : t("No part stood out on its own. Ask for one above.")}</p>
          </Show>
        </Show>
        <ul class="grid min-h-0 flex-1 grid-cols-1 content-start items-start gap-2 overflow-y-auto p-2 pt-0.5 @min-[500px]:grid-cols-2 [&>:only-child]:col-span-full">
          <For each={ids()}>
            {(id) => {
              const moment = createMemo((last?: VodMoment) => desk.moments().find((one) => one.id === id) ?? last!);
              return (
                <VodCard
                  vod={desk.vod}
                  board={desk.stream().storyboard}
                  still={desk.stream().thumb}
                  title={moment().title}
                  start={moment().start_s}
                  end={moment().end_s}
                  facts={
                    <span class="truncate">
                      {clockOf(moment().start_s)}
                      <Show when={moment().result}>{(result) => <> · {result() === "won" ? t("Win") : t("Loss")}</>}</Show>
                      <Show when={moment().asked}> · {t("You asked")}</Show>
                    </span>
                  }
                  active={desk.picked()?.id === id}
                  onPress={() => props.onPress(id)}
                  onPeek={() => props.onPeek(id)}
                >
                  <Show when={moment().asked}>{(asked) => <p class={HINT}>{t("You asked: {question}", { question: asked() })}</p>}</Show>
                  <Show when={moment().reason}>
                    <p class="text-[11px] leading-4 text-pretty text-(--plane-text-secondary)">{moment().reason}</p>
                  </Show>
                  <div class="flex flex-wrap gap-1.5">
                    <Button variant="secondary" class="size-7 shrink-0 p-0 pointer-coarse:size-9" aria-label={t("Dismiss")} title={t("Dismiss")} disabled={desk.busy()} onClick={() => void desk.dismissMoment(moment())}>
                      <Icon name="eye-off" class="size-3.5" />
                    </Button>
                    <Button variant="secondary" class={`${WIDE} basis-auto shrink-0`} disabled={desk.busy()} onClick={() => void publish(moment())}>
                      {t("Publish")}
                    </Button>
                    <Button class={`${WIDE} basis-auto shrink-0`} disabled={desk.busy()} onClick={() => void add(moment())}>
                      {t("Add to videos")}
                    </Button>
                  </div>
                </VodCard>
              );
            }}
          </For>
        </ul>
        <Show when={ready() && (desk.goesOn() || playsGames(desk.chapters()))}>
          <div class="flex shrink-0 flex-col gap-1.5 border-t border-(--plane-border-subtle) p-2">
            <Show when={desk.goesOn()}>
              {(heard) => (
                <Button variant="secondary" class="h-7 px-2 text-[11px]! pointer-coarse:h-9" title={t("Listens on from {at}, where it stopped. Doesn't count as another stream.", { at: clockOf(heard().seconds) })} disabled={desk.busy()} onClick={() => void desk.hear()}>
                  {t("Find new moments")}
                </Button>
              )}
            </Show>
            <Show when={playsGames(desk.chapters())}>
              <Button variant="secondary" class="h-7 px-2 text-[11px]! pointer-coarse:h-9" disabled={looking().has(desk.heard()!.id)} onClick={() => void look()}>
                {looking().has(desk.heard()!.id) ? t("Looking for games…") : t("Look for games")}
              </Button>
            </Show>
          </div>
        </Show>
      </Match>
    </Switch>
  );
}

function Notice(props: { title: string; text: string; alert?: boolean; children: JSX.Element }) {
  return (
    <div class="min-h-0 flex-1 overflow-y-auto [&_p]:text-[11px]">
      <MediaNotice icon={Sparkles} title={props.title} text={props.text} alert={props.alert}>
        {props.children}
      </MediaNotice>
    </div>
  );
}

/** Minutes left until a stream's moments are found, not ticking back up by one while the guess settles. */
export function createHearingLeft(heard: () => VodStream | undefined): () => number | null {
  const vods = useVods();
  const savedPace = loadHearingPace();
  const watching = createMemo(() => (heard()?.vod, watchHearing()));
  const seenPace = createMemo<number | null>((seen) => (heard()?.state === "hearing" ? (watching()(heard()!.heard_s) ?? seen) : seen), null);
  createEffect(on(() => heard()?.state === "finding", (finding) => finding && seenPace() && learnHearingPace(seenPace()!)));
  return createMemo<number | null>((shown) => {
    const now = heard();
    const guess = now && now.state !== "ready" && now.state !== "failed" ? hearingLeft(now, seenPace() ?? savedPace, vods.streams()) : null;
    if (guess === null) return null;
    const minutes = Math.max(1, Math.round(guess / 60));
    return shown == null || minutes < shown || minutes > shown + 1 ? minutes : shown;
  }, null);
}

/** How far a stream is through being heard, 0 to 1. */
export const heardShare = (heard: VodStream) => (heard.state === "finding" ? 1 : heard.heard_s / Math.max(1, heard.seconds));

/** How far listening has got, over the moments it has found so far. */
function Listening(props: { heard: VodStream; whole: boolean }) {
  const vods = useVods();
  const [busy, setBusy] = createSignal(false);
  const left = createHearingLeft(() => props.heard);
  const stop = async () => {
    setBusy(true);
    try {
      await stopHearing(props.heard.id);
      await vods.refresh();
    } catch (error) {
      said(error);
    } finally {
      setBusy(false);
    }
  };
  const detail = () => {
    if (props.heard.state === "waiting") return t("Next in line");
    if (props.heard.state === "finding") return props.whole ? t("Whole stream heard") : t("Heard up to {at}", { at: clockOf(props.heard.seconds) });
    return t("{heard} of {length} heard", { heard: lengthOf(props.heard.heard_s), length: lengthOf(props.heard.seconds) });
  };
  return (
    <section class="shrink-0 px-3 pb-3" role="status">
      <div class="flex items-center gap-1">
        <h2 class="min-w-0 flex-1 truncate text-[11px] font-semibold text-foreground">{props.heard.state === "finding" ? t("Picking the moments") : t("Listening to the stream")}</h2>
        <Button variant="ghost" class="-mr-1.5 h-6 px-2 text-[11px]!" disabled={busy()} onClick={() => void stop()}>
          {t("Stop")}
        </Button>
      </div>
      <span class="mt-1.5 block h-1 overflow-hidden rounded-full bg-foreground/10" aria-hidden="true">
        <span class="block h-full rounded-full bg-primary transition-[width] duration-1000 ease-linear motion-reduce:transition-none" style={{ width: `${heardShare(props.heard) * 100}%` }} />
      </span>
      <p class="mt-1.5 flex justify-between gap-2 text-[10px] leading-4 text-muted-foreground tabular-nums">
        <span class="truncate">{detail()}</span>
        <Show when={left()}>{(minutes) => <span class="shrink-0">{t("{count} min left", { count: minutes() })}</span>}</Show>
      </p>
      <p class="mt-2 text-[10px] leading-4 text-muted-foreground">{t("You can leave, we’ll let you know")}</p>
    </section>
  );
}
