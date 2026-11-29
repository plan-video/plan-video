/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { For, Match, Show, Switch, createDeferred, createMemo, createSignal, onCleanup, type JSX } from "solid-js";

import { Icon } from "@/components/dashboard/dashboard-icon";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogPortal, DialogTitle } from "@/components/ui/dialog";
import { track } from "@/lib/analytics";
import { clipAtHit, clipFromMoment, clock, heardOf, heardSeconds, searchHeard, type ClipEdit, type ClipStream, type HeardHit } from "@/lib/clip-studio";
import { cx } from "@/lib/cva";
import { t } from "@/lib/i18n";
import { ClipsRefused, findMoment, type FindStep, type Heard, type StreamMoment } from "@/lib/stream-clips";

import { StoryboardThumb } from "./clip-list";

const MOST_HITS = 30;

type Finding = { query: string; step: FindStep | null };
type Found = { query: string; moments: StreamMoment[]; note?: string };

/**
 * Finds a moment the scan missed: described in the person's own words and looked for across the whole stream,
 * or searched for word for word in what's been transcribed.
 */
export function FindMoments(props: { stream: ClipStream; onAdd(clip: ClipEdit): void; onHeard(heard: Heard): void }) {
  const [open, setOpen] = createSignal(false);
  const [query, setQuery] = createSignal("");
  const [finding, setFinding] = createSignal<Finding | null>(null);
  const [found, setFound] = createSignal<Found | null>(null);
  const [error, setError] = createSignal("");
  let abort: AbortController | null = null;
  onCleanup(() => abort?.abort());

  const heard = createMemo(() => heardOf(props.stream));
  const typed = createDeferred(query, { timeoutMs: 150 });
  const hits = createMemo(() => (typed().trim().length >= 2 ? searchHeard(heard(), typed(), MOST_HITS) : []));
  const video = () => props.stream.video;
  // A sentence describing a moment rarely matches word for word, so "not said" is only worth saying for a few words.
  const showSaid = () => hits().length > 0 || (typed().trim().length >= 2 && typed().trim().split(/\s+/).length <= 3 && !found() && !finding());

  async function find() {
    const asked = query().replace(/\s+/g, " ").trim();
    if (!asked || finding()) return;
    setError("");
    setFound(null);
    abort = new AbortController();
    setFinding({ query: asked, step: null });
    try {
      const result = await findMoment(video(), asked, heard(), { signal: abort.signal, onStep: (step) => setFinding((now) => now && { ...now, step }) });
      if (result.heard.words.length || result.heard.spans.length) props.onHeard(result.heard);
      setFound({ query: asked, moments: result.moments, ...(result.note ? { note: result.note } : {}) });
      track("clips_moment_found", { found: result.moments.length });
    } catch (failure) {
      if (!abort.signal.aborted) setError(failure instanceof ClipsRefused ? failure.message : t("Looking for that moment failed. Try again."));
    } finally {
      setFinding(null);
      abort = null;
    }
  }

  const stop = () => {
    abort?.abort();
    setFinding(null);
  };

  const add = (clip: ClipEdit) => {
    props.onAdd(clip);
    setOpen(false);
  };

  return (
    <>
      <Button variant="ghost" class="gap-1 pl-1.5 max-md:w-7 max-md:px-0" aria-label={t("Find moments")} onClick={() => setOpen(true)}>
        <Show when={finding()} fallback={<Icon name="search" class="size-4" />}>
          <Icon name="spinner-loader" class="size-4 animate-spin" />
        </Show>
        <span class="max-md:sr-only">{t("Find moments")}</span>
      </Button>
      <Dialog open={open()} onOpenChange={setOpen}>
        <DialogPortal>
          <DialogContent class="flex max-h-[min(720px,calc(100dvh-2rem))] w-[min(600px,calc(100%-2rem))] flex-col gap-0 overflow-hidden p-0 sm:max-w-none">
            <div class="flex flex-col gap-1 px-5 pt-5 pb-4 pr-12">
              <DialogTitle class="text-[15px] font-medium">{t("Find moments")}</DialogTitle>
              <p class="text-xs text-muted-foreground">
                {t("Missed a moment? Describe it in your own words and Stream Clipper finds it in your stream. Or search for any word or phrase that was said.")}
              </p>
            </div>
            <form
              class="px-5"
              onSubmit={(event) => {
                event.preventDefault();
                void find();
              }}
            >
              <label class="flex h-11 items-center gap-2 rounded-lg border border-border-input bg-(--plane-surface-1) pr-1.5 pl-3 focus-within:border-primary">
                <Icon name="search" class="size-4 shrink-0 text-muted-foreground" />
                <input
                  class="min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-(--plane-text-placeholder)"
                  placeholder={t("When I clutched the 1v4, or a word like “insane”")}
                  aria-label={t("Describe the moment, or a word that was said")}
                  maxLength={200}
                  value={query()}
                  onInput={(event) => setQuery(event.currentTarget.value)}
                  autofocus
                />
                <Button type="submit" disabled={!query().trim() || !!finding()}>
                  {t("Find it")}
                </Button>
              </label>
            </form>

            <div class="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-5 pt-4 pb-5">
              <Switch>
                <Match when={finding()}>
                  {(now) => (
                    <div class="flex items-center gap-2.5 rounded-lg bg-(--plane-layer-1) px-3 py-2.5 text-sm">
                      <Icon name="spinner-loader" class="size-4 shrink-0 animate-spin text-primary" />
                      <span class="min-w-0 flex-1 truncate text-foreground">{stepText(now().step)}</span>
                      <Button variant="ghost" onClick={stop}>
                        {t("Stop")}
                      </Button>
                    </div>
                  )}
                </Match>
                <Match when={error()}>
                  <p class="text-sm text-destructive">{error()}</p>
                </Match>
                <Match when={found()}>
                  {(result) => (
                    <section class="flex flex-col gap-1.5">
                      <h3 class="truncate text-xs font-medium text-muted-foreground">{t("Found for “{query}”", { query: result().query })}</h3>
                      <Show
                        when={result().moments.length}
                        fallback={
                          <p class="text-sm text-muted-foreground">
                            {t("That moment couldn't be found. Try describing it another way, or add it by hand with Add a clip.")}
                          </p>
                        }
                      >
                        <ul class="flex flex-col gap-0.5">
                          <For each={result().moments}>
                            {(moment, index) => (
                              <Row
                                board={video().storyboard}
                                still={moment.thumb}
                                start={moment.start}
                                end={moment.end}
                                title={moment.title}
                                line={moment.reason}
                                primary={index() === 0}
                                onAdd={() => add(clipFromMoment(moment, video()))}
                              />
                            )}
                          </For>
                        </ul>
                      </Show>
                      <Show when={result().note}>
                        <p class="text-xs text-muted-foreground">{t("Only part of the stream was checked: {reason}", { reason: result().note! })}</p>
                      </Show>
                    </section>
                  )}
                </Match>
              </Switch>

              <Show
                when={showSaid()}
                fallback={
                  <Show when={!finding() && !found() && !error()}>
                    <p class="text-xs text-muted-foreground">{t("Press Find it to look through the whole stream. Words typed here are also searched for in what was said.")}</p>
                  </Show>
                }
              >
                <section class="flex flex-col gap-1.5">
                  <h3 class="flex items-baseline gap-2 text-xs font-medium text-muted-foreground">
                    <span>{t("Said in the stream")}</span>
                    <Show when={hits().length}>
                      <span class="tabular-nums">{hits().length >= MOST_HITS ? `${MOST_HITS}+` : hits().length}</span>
                    </Show>
                    <Show when={heardSeconds(heard()) > 0}>
                      <span class="ml-auto font-normal">{t("Searches the {time} heard so far", { time: clock(heardSeconds(heard())) })}</span>
                    </Show>
                  </h3>
                  <Show when={hits().length} fallback={<p class="text-sm text-muted-foreground">{t("Not said in what's been heard so far. Press Find it to look through the whole stream.")}</p>}>
                    <ul class="flex flex-col gap-0.5">
                      <For each={hits()}>
                        {(hit) => (
                          <Row
                            board={video().storyboard}
                            start={hit.start}
                            end={hit.end}
                            title={<Snippet hit={hit} />}
                            onAdd={() => add(clipAtHit(hit, video(), heard()))}
                          />
                        )}
                      </For>
                    </ul>
                  </Show>
                </section>
              </Show>
            </div>
          </DialogContent>
        </DialogPortal>
      </Dialog>
    </>
  );
}

function stepText(step: FindStep | null): string {
  if (step?.step === "listening") return t("Reading the stream's chat and sound");
  if (step?.step === "transcribing") return t("Listening to the likeliest parts ({done}/{total})", { done: step.done, total: step.total });
  if (step?.step === "picking") return t("Cutting the clip");
  return t("Looking through the stream");
}

function Snippet(props: { hit: HeardHit }) {
  return (
    <span class="text-muted-foreground">
      <Show when={props.hit.before}>…{props.hit.before} </Show>
      <mark class="bg-transparent font-medium text-foreground">{props.hit.match}</mark>
      <Show when={props.hit.after}> {props.hit.after}…</Show>
    </span>
  );
}

function Row(props: {
  board: ClipStream["video"]["storyboard"];
  still?: string;
  start: number;
  end: number;
  title: JSX.Element;
  line?: string;
  primary?: boolean;
  onAdd(): void;
}) {
  return (
    <li>
      <button type="button" class="group flex w-full items-center gap-3 rounded-lg p-1.5 text-left outline-none hover:bg-(--plane-layer-1) focus-ring" onClick={() => props.onAdd()}>
        <StoryboardThumb board={props.board} seconds={(props.start + props.end) / 2} still={props.still} class="w-20" />
        <span class="flex min-w-0 flex-1 flex-col gap-0.5">
          <span class="line-clamp-2 text-xs text-foreground">{props.title}</span>
          <span class="line-clamp-2 text-xxs text-muted-foreground tabular-nums">
            {clock(props.start)}
            <Show when={props.line}> · {props.line}</Show>
          </span>
        </span>
        <span
          class={cx(
            "flex h-7 shrink-0 items-center gap-1 rounded-md px-2 text-xs font-medium",
            props.primary ? "bg-primary text-primary-foreground" : "text-muted-foreground group-hover:bg-accent group-hover:text-foreground",
          )}
        >
          <Icon name="plus-add" class="size-4" />
          {t("Add clip")}
        </span>
      </button>
    </li>
  );
}
