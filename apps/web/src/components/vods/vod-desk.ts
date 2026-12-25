/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { batch, createMemo, createSignal, on, createEffect, onCleanup, untrack, type Accessor } from "solid-js";
import { toast } from "somoto";

import { t } from "@/lib/i18n";
import { factsOfBroadcast, LEAST_HEARD_ON, WORTH_HEARING_ON } from "@/lib/vod-rules";
import {
  deletePart,
  dismissMoment,
  dismissParts,
  hearStream,
  nextPart,
  partOfMoment,
  savePart,
  splitByLengths,
  splitStream,
  vodsOutShown,
  type BroadcastDetail,
  type VodMoment,
  type VodPart,
  type VodRange,
  type VodSplit,
} from "@/lib/vod-studio";

import { createPartEdits } from "./vod-edits";
import { settingsOf, useVods } from "./vod-shared";

export type DeskTab = "videos" | "moments" | "chat";
export type Picked = { kind: "video" | "moment"; id: string } | null;

/** Shorter than this, a waiting screen isn't worth cutting. */
const LEAST_WAITING = 60;
/** A new video of a stream that's still live starts as its last minutes: what just happened is what's wanted. */
const LIVE_PART = 600;

/** What was open in each stream, so leaving and coming back finds it there. */
const left = new Map<string, { picked: Picked; tab: DeskTab }>();

export const isReady = (part: Pick<VodPart, "state">) => part.state === "suggested" || part.state === "failed";
export const said = (error: unknown) => toast.error(error instanceof Error ? error.message : String(error));

/** One stream open in VOD Studio: its videos, its moments, how it's split, and what's picked of them. */
export function createDesk(detail: Accessor<BroadcastDetail>, onLatest: () => Promise<void>) {
  const vods = useVods();
  const stream = () => detail().stream;
  const vod = untrack(() => stream().id);
  const seconds = () => stream().seconds;
  const chapters = () => detail().chapters;
  const settings = () => settingsOf(vods.channel());

  const heard = () => vods.streams().find((one) => one.vod === vod && one.channel_id === vods.channel()?.id);
  /** The heard stream while listening is still under way. */
  const listening = () => {
    const one = heard();
    return one && one.state !== "ready" && one.state !== "failed" ? one : undefined;
  };
  /** The heard stream, when it goes on past where its moments were found. */
  const goesOn = () => {
    const one = heard();
    return one?.state === "ready" && (stream().live || seconds() - one.seconds >= WORTH_HEARING_ON) ? one : undefined;
  };

  const mine = createMemo(() =>
    vods
      .parts()
      .filter((part) => part.vod === vod && part.channel_id === vods.channel()?.id)
      .sort((a, b) => a.start_s - b.start_s),
  );
  const saved = createMemo(() => mine().filter((part) => part.state !== "dismissed"));
  const dismissed = createMemo(() => mine().filter((part) => part.state === "dismissed"));
  const found = createMemo(() => vods.moments().filter((moment) => moment.stream_id === heard()?.id).sort((a, b) => a.start_s - b.start_s));
  /** What was found and isn't one of the videos yet. */
  const moments = createMemo(() => found().filter((moment) => !partOfMoment(moment, saved())));

  const [busy, setBusy] = createSignal(false);
  const act = async (work: () => Promise<void>): Promise<boolean> => {
    setBusy(true);
    try {
      await work();
      await vods.refresh();
      return true;
    } catch (error) {
      if (!vodsOutShown(error)) said(error);
      return false;
    } finally {
      setBusy(false);
    }
  };
  const channelId = () => {
    const id = vods.channel()?.id;
    if (!id) throw new Error(t("Pick a channel first."));
    return id;
  };
  const save = (range: VodRange & { id?: string; chat?: boolean }) => savePart(channelId(), vod, factsOfBroadcast(stream()), range);

  const edits = createPartEdits({
    part: (id) => mine().find((part) => part.id === id),
    // Chat is written only when it changes, so saving works the same for videos that never had it.
    save: async (part, change) => void (await save({ id: part.id, start: change.start, end: change.end, label: change.label.trim(), chat: change.chat === (part.chat ?? false) ? undefined : change.chat })),
    refresh: vods.refresh,
    onError: said,
  });
  onCleanup(() => void edits.flush());

  const first = () => saved().find(isReady) ?? saved()[0];
  const [picked, setPicked] = createSignal<Picked>(
    untrack(() => {
      const before = left.get(vod)?.picked;
      const there = before && (before.kind === "video" ? mine() : found()).some((one) => one.id === before.id);
      return there ? before : first() ? { kind: "video", id: first()!.id } : null;
    }),
  );
  const [tab, setTab] = createSignal<DeskTab>(untrack(() => left.get(vod)?.tab ?? "videos"));
  createEffect(on([picked, tab], ([picked, tab]) => left.set(vod, { picked, tab })));
  const video = createMemo(() => (picked()?.kind === "video" ? mine().find((part) => part.id === picked()!.id) : undefined));
  const moment = createMemo(() => (picked()?.kind === "moment" ? moments().find((one) => one.id === picked()!.id) : undefined));

  // How it would be split, until its videos are made.
  const [kind, setKind] = createSignal<VodSplit>(untrack(() => (settings().split === "manual" ? "whole" : settings().split)));
  const [hours, setHours] = createSignal(untrack(() => settings().hours));
  const [custom, setCustom] = createSignal(false);
  const [lengths, setLengths] = createSignal([3600]);
  const [again, setAgain] = createSignal(false);
  /** Where talking starts, once the stream is heard and has a waiting screen worth cutting. */
  const waitingEnds = () => {
    const at = heard()?.starts_s ?? 0;
    return at >= LEAST_WAITING ? at : null;
  };
  const cutsWaiting = () => settings().waiting !== "keep";
  /** The videos `kind` would make of this stream. */
  const draftsFor = (kind: VodSplit): VodRange[] => {
    const from = cutsWaiting() ? waitingEnds() : null;
    if (kind === "hours" && custom()) return splitByLengths(seconds(), from ?? 0, lengths());
    const ranges = splitStream(seconds(), chapters(), kind, hours());
    return from === null ? ranges : ranges.map((range) => (range.start === 0 && range.end - from >= 60 ? { ...range, start: from } : range));
  };
  /** Videos on their way or sent stay as they are, and nothing is made over them. */
  const kept = () => saved().filter((part) => !isReady(part));
  const willMake = (kind: VodSplit) => draftsFor(kind).filter((range) => !kept().some((part) => part.start_s < range.end && part.end_s > range.start));
  const drafts = createMemo(() => willMake(kind()));
  const splitting = () => again() || !saved().length;

  const hear = () =>
    act(async () => {
      if (stream().live) await onLatest();
      const before = heard();
      if (before?.state === "ready" && seconds() - before.seconds < LEAST_HEARD_ON) return void toast(t("Nothing new to listen to yet."));
      await hearStream(channelId(), vod, factsOfBroadcast(stream()), seconds());
    });

  return {
    vod,
    stream,
    seconds,
    chapters,
    settings,
    heard,
    listening,
    goesOn,
    hear,
    saved,
    dismissed,
    found,
    moments,
    busy,
    act,
    edits,
    picked,
    setPicked,
    video,
    moment,
    tab,
    setTab,
    kind,
    setKind,
    hours,
    setHours,
    custom,
    setCustom,
    lengths,
    setLengths,
    waitingEnds,
    cutsWaiting,
    draftsFor,
    willMake,
    drafts,
    splitting,
    again,
    setAgain,

    /** The channel's choice, and this stream's first video moved to match if it isn't on its way yet. */
    setWaiting: (waiting: "cut" | "keep") =>
      void act(async () => {
        await vods.saveSettings({ waiting });
        const from = waitingEnds();
        if (from === null || !vods.channel()) return;
        const [was, now] = waiting === "cut" ? [0, from] : [from, 0];
        for (const part of saved()) if (part.state === "suggested" && part.start_s === was && part.end_s - now >= 60) await save({ id: part.id, start: now, end: part.end_s, label: part.label });
      }),

    /** Makes the videos the split draws, in place of any not sent yet, and has the stream heard as well if asked. */
    async make(listen: boolean) {
      const ranges = drafts();
      const done = await act(async () => {
        for (const part of saved()) if (isReady(part)) await deletePart(part.id);
        for (const range of ranges) await save(range);
      });
      batch(() => {
        if (done) setAgain(false);
        const next = first();
        setPicked(next ? { kind: "video", id: next.id } : null);
        setTab("videos");
      });
      if (done && listen) await hear();
    },

    /** A stretch made one of the videos, and picked. */
    async add(range: VodRange): Promise<VodPart | undefined> {
      let id = "";
      const done = await act(async () => void (id = await save(range)));
      if (!done) return undefined;
      batch(() => {
        setAgain(false);
        setPicked({ kind: "video", id });
        setTab("videos");
      });
      return saved().find((part) => part.id === id);
    },

    /** Cuts a video in two at `at`, and picks the second half. */
    async split(part: VodPart, at: number) {
      // First, so a change still being saved can't put its old end back.
      if (!(await edits.flush())) return;
      const { start, end, label, chat } = edits.of(part);
      const known = new Set(mine().map((one) => one.id));
      let id = "";
      const done = await act(async () => {
        // The new half before the old one gives it up: if either fails, nothing of the stream is left out.
        id = await save({ start: at, end, label, chat: chat || undefined });
        try {
          await save({ id: part.id, start, end: at, label });
        } catch (error) {
          if (!known.has(id)) await deletePart(id).catch(() => {});
          throw error;
        }
      });
      if (!done) return;
      const half = () => mine().find((one) => one.id === id);
      edits.wasSplit(part.id, { start, end }, { can: () => !!half() && isReady(half()!), join: () => void act(() => deletePart(id)) });
      batch(() => {
        setPicked({ kind: "video", id });
        setTab("videos");
      });
    },

    /** Where a new video goes when nothing is marked. */
    nextRange(playhead: number): { start: number; end: number } {
      if (stream().live) return { start: Math.max(0, Math.floor(seconds()) - LIVE_PART), end: Math.floor(seconds()) };
      return nextPart(seconds(), chapters(), saved().map(edits.of), cutsWaiting() ? waitingEnds() : null, playhead);
    },

    async dismiss(parts: VodPart[]) {
      const ids = parts.map((part) => part.id);
      await edits.flush();
      if (!(await act(() => dismissParts(ids, true)))) return;
      toast(t("{count, plural, one {# video dismissed} other {# videos dismissed}}", { count: ids.length }), {
        action: { label: t("Undo"), onClick: () => void dismissParts(ids, false).then(vods.refresh).catch(said) },
      });
    },
    bringBack: (parts: VodPart[]) => act(() => dismissParts(parts.map((part) => part.id), false)),

    async dismissMoment(moment: VodMoment) {
      if (!(await act(() => dismissMoment(moment.id)))) return;
      toast(t("Moment dismissed"), { action: { label: t("Undo"), onClick: () => void dismissMoment(moment.id, false).then(vods.refresh).catch(said) } });
    },
  };
}

export type Desk = ReturnType<typeof createDesk>;
