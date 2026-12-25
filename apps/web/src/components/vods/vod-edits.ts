/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { createSignal } from "solid-js";

import type { VodPart } from "@/lib/vod-studio";

export type PartChange = { start: number; end: number; label: string; chat: boolean };

const keptOf = (part: VodPart): PartChange => ({ start: part.start_s, end: part.end_s, label: part.label, chat: part.chat ?? false });
const isSame = (a: PartChange, b: PartChange) => a.start === b.start && a.end === b.end && a.label === b.label && a.chat === b.chat;

/** A split to take back: `can` while the other half is still there to join, `join` removes it once the first covers it again. */
type Split = { can(): boolean; join(): void };

/** Changes to a stream's videos: shown at once, saved a moment after the last one, one save at a time. */
export function createPartEdits(options: {
  part(id: string): VodPart | undefined;
  save(part: VodPart, change: PartChange): Promise<void>;
  /** Reads the videos afresh, after a save. */
  refresh(): Promise<void>;
  onError(error: unknown): void;
  waitMs?: number;
}) {
  const [drafts, setDrafts] = createSignal<ReadonlyMap<string, PartChange>>(new Map());
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  const before: { id: string; start: number; end: number; split?: Split }[] = [];
  let line: Promise<unknown> = Promise.resolve();

  const put = (id: string, draft: PartChange | null) =>
    setDrafts((all) => {
      const next = new Map(all);
      if (draft) next.set(id, draft);
      else next.delete(id);
      return next;
    });

  const save = (id: string) => {
    clearTimeout(timers.get(id));
    timers.delete(id);
    const run = line.then(async () => {
      const draft = drafts().get(id);
      const part = options.part(id);
      if (!draft) return true;
      if (!part || isSame(draft, keptOf(part))) {
        put(id, null);
        return true;
      }
      try {
        await options.save(part, draft);
        await options.refresh().catch(() => {});
        // Changed again meanwhile: that one has a save of its own coming.
        if (drafts().get(id) === draft) put(id, null);
        return true;
      } catch (error) {
        if (drafts().get(id) === draft) put(id, null);
        options.onError(error);
        return false;
      }
    });
    line = run;
    return run;
  };

  const change = (id: string, patch: Partial<PartChange>) => {
    const part = options.part(id);
    if (!part) return;
    put(id, { ...(drafts().get(id) ?? keptOf(part)), ...patch });
    clearTimeout(timers.get(id));
    timers.set(id, setTimeout(() => void save(id), options.waitMs ?? 300));
  };

  return {
    /** A video as it's been changed, saved or not. */
    of: (part: VodPart): PartChange => drafts().get(part.id) ?? keptOf(part),
    change,
    /** Moves a video's ends, in a way `undo` can take back. */
    move(id: string, range: { start: number; end: number }) {
      const part = options.part(id);
      if (!part) return;
      const { start, end } = drafts().get(id) ?? keptOf(part);
      if (start === range.start && end === range.end) return;
      before.push({ id, start, end });
      change(id, range);
    },
    /** Has `undo` put a video that was split back to `range`. */
    wasSplit(id: string, range: { start: number; end: number }, split: Split) {
      before.push({ id, ...range, split });
    },
    /** Takes back the last move or split, and gives the id of the video it was made on. */
    undo(): { id: string; joined: boolean } | null {
      let last = before.pop();
      while (last?.split && !last.split.can()) last = before.pop();
      if (!last) return null;
      const { id, start, end, split } = last;
      change(id, { start, end });
      if (split) void save(id).then((done) => done && split.join());
      return { id, joined: !!split };
    },
    /** Saves what's waiting now; false when something couldn't be. */
    async flush(): Promise<boolean> {
      const saves = [...drafts().keys()].map(save);
      return (await Promise.all(saves)).every(Boolean);
    },
  };
}
