/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { useNavigate } from "@solidjs/router";
import ArrowUp from "lucide-solid/icons/arrow-up";
import Sparkles from "lucide-solid/icons/sparkles";
import { For, Match, Show, Switch, createSignal } from "solid-js";
import { toast } from "somoto";

import { Icon } from "@/components/dashboard/dashboard-icon";
import { PageToggle } from "@/components/dashboard/page-toggle";
import { cx } from "@/lib/cva";
import { msg, t } from "@/lib/i18n";
import { askMoment, dismissMoment, hearStream, lengthOf, savePart, type StreamFacts, type VodMoment, type VodPart, type VodStream } from "@/lib/vod-studio";

import { FIELD_HINT, FIELD_LABEL, PILL_PRIMARY, SMALL_ICON, SMALL_MUTED, SMALL_PRIMARY, StretchBadges, StretchFrame } from "./vod-parts";
import { publishRoute, stateOf, useVods } from "./vod-shared";

type Kind = "all" | "found" | "asked";
const KINDS = [
  { value: "all" as const, label: msg("All") },
  { value: "found" as const, label: msg("Found by Claude") },
  { value: "asked" as const, label: msg("You asked") },
];

const CARD = "flex flex-col gap-3 rounded-xl px-5 py-4 inset-ring inset-ring-(--plane-border-subtle)";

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

  const hear = async () => {
    const channel = vods.channel();
    if (!channel) return;
    setBusy(true);
    try {
      await hearStream(channel.id, props.vod, props.facts, props.seconds);
      await vods.refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };

  const ask = async (event: SubmitEvent) => {
    event.preventDefault();
    const heard = props.heard;
    const asked = question().trim();
    if (!heard || !asked || asking()) return;
    setAsking(true);
    try {
      const found = await askMoment(heard.id, asked);
      if (!found.length) toast(t("Claude didn't find that in this stream."));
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

  const shown = () => props.moments.filter((moment) => kind() === "all" || (kind() === "asked") === !!moment.asked);
  const heardShare = () => Math.min(1, (props.heard?.heard_s ?? 0) / Math.max(1, props.seconds));

  return (
    <Switch>
      <Match when={!props.heard}>
        <div class={CARD}>
          <span class={FIELD_LABEL}>{t("Find this stream's moments")}</span>
          <p class={FIELD_HINT}>
            {t("Claude listens to the whole stream and picks the parts worth a video of their own, and you can ask it for any moment. It counts as one of this month's streams, as publishing does.")}
          </p>
          <button type="button" class={cx(PILL_PRIMARY, "self-start")} disabled={busy()} onClick={() => void hear()}>
            {t("Find moments")}
          </button>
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
          <span class={FIELD_LABEL}>{props.heard?.state === "finding" ? t("Claude is picking the moments") : t("Claude is listening to the stream")}</span>
          <p class={FIELD_HINT}>
            {props.heard?.state === "finding"
              ? t("The whole stream is heard. Its moments show up here in a minute or two.")
              : props.heard?.state === "waiting"
                ? t("It's next in line. Moments show up here once it's heard.")
                : t("{heard} of {length} heard. Moments show up here once it's done.", { heard: lengthOf(props.heard?.heard_s ?? 0), length: lengthOf(props.seconds) })}
          </p>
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
          <form
            class="flex h-11 items-center gap-2.5 rounded-xl bg-(--plane-layer-1) pr-1.5 pl-3.5 inset-ring inset-ring-(--plane-border-subtle) focus-within:inset-ring-(--plane-border-strong)"
            onSubmit={(event) => void ask(event)}
          >
            <Sparkles class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <input
              class="h-full min-w-0 flex-1 bg-transparent text-[14px] text-foreground outline-none placeholder:text-muted-foreground"
              value={question()}
              maxlength={200}
              disabled={asking()}
              placeholder={t("Ask Claude for a moment, like “when I talk about the referees”")}
              aria-label={t("Ask Claude for a moment")}
              onInput={(event) => setQuestion(event.currentTarget.value)}
            />
            <button type="submit" class={SMALL_ICON} disabled={asking() || !question().trim()} aria-label={t("Ask")} title={t("Ask")}>
              <Show when={!asking()} fallback={<span class="size-4 animate-spin rounded-full border-2 border-current border-t-transparent motion-reduce:animate-none" />}>
                <ArrowUp class="size-4" />
              </Show>
            </button>
          </form>

          <Show when={props.moments.some((moment) => moment.asked)}>
            <div class="flex">
              <PageToggle label={t("Moments")} options={KINDS} value={kind()} onChange={setKind} />
            </div>
          </Show>

          <Show when={shown().length} fallback={<p class={FIELD_HINT}>{t("Claude didn't find a part that stands on its own. Ask it for one above.")}</p>}>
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
  const part = () => props.saved.find((one) => one.start_s === props.moment.start_s && one.end_s === props.moment.end_s);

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
      <div class="relative aspect-video overflow-hidden rounded-xl bg-(--plane-layer-3)">
        <StretchFrame vod={props.vod} start={props.moment.start_s} end={props.moment.end_s} fallback={props.facts.thumb ?? null} />
        <StretchBadges start={props.moment.start_s} end={props.moment.end_s} />
      </div>
      <div class="flex min-w-0 flex-col gap-1 px-0.5">
        <span class={cx("flex min-w-0 items-center gap-1.5 text-xs", props.moment.asked ? "text-primary" : "text-muted-foreground")}>
          <MomentMark asked={!!props.moment.asked} class="size-1.5" />
          <span class="truncate">{props.moment.asked ? t("You asked: {question}", { question: props.moment.asked }) : t("Found by Claude")}</span>
        </span>
        <p class="line-clamp-2 text-sm font-medium text-foreground" title={props.moment.reason || undefined}>
          {props.moment.title}
        </p>
      </div>
      <div class="flex items-center gap-1.5 px-0.5">
        <Show
          when={part()}
          fallback={
            <>
              <button type="button" class={SMALL_PRIMARY} disabled={busy()} onClick={() => void publish()}>
                {t("Publish")}
              </button>
              <button type="button" class={SMALL_MUTED} disabled={busy()} onClick={() => void add()}>
                {t("Add to videos")}
              </button>
              <button type="button" class={SMALL_ICON} disabled={busy()} aria-label={t("Dismiss")} title={t("Dismiss")} onClick={() => void dismiss()}>
                <Icon name="close-remove-small" class="size-4" />
              </button>
            </>
          }
        >
          {(found) => (
            <Show when={found().state === "suggested"} fallback={<span class={cx("text-xs", found().state === "failed" ? "text-destructive" : "text-muted-foreground")}>{stateOf(found())}</span>}>
              <button type="button" class={SMALL_PRIMARY} disabled={busy()} onClick={() => void publish()}>
                {t("Publish")}
              </button>
              <span class="text-xs text-muted-foreground">{t("In Videos")}</span>
            </Show>
          )}
        </Show>
      </div>
    </article>
  );
}
