/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { For, Show } from "solid-js";

import { Icon } from "@/components/dashboard/dashboard-icon";
import { FieldGroup } from "@/components/publish/controls";
import type { ClipEdit } from "@/lib/clip-studio";
import { msg, t } from "@/lib/i18n";
import type { ViralityMarks, ViralityParts } from "@/lib/stream-clips";

type Part = {
  id: keyof ViralityMarks;
  label: string;
  max: number;
  tip?: string;
};

/** Older clips' Virality: the model's marks alone, weighed out of 100 like this. */
const PARTS: Part[] = [
  {
    id: "hook",
    label: msg("Hook"),
    max: 30,
    tip: msg(
      "Start it closer to the action, so the first seconds grab people.",
    ),
  },
  {
    id: "payoff",
    label: msg("Payoff"),
    max: 35,
    tip: msg("End it right after the big moment, so it doesn't fade out."),
  },
  {
    id: "buzz",
    label: msg("Stream's reaction"),
    max: 20,
  },
  {
    id: "standalone",
    label: msg("Makes sense alone"),
    max: 15,
    tip: msg(
      "Say what's going on in the hook title, for people who never saw the stream.",
    ),
  },
];

/** Newer clips carry their parts, as viralityOf() in services/agent/moments.mjs adds them up. */
const PART_LABELS: Record<keyof ViralityParts, string> = {
  hook: msg("Hook"),
  payoff: msg("Payoff"),
  chat: msg("Stream's reaction"),
  standalone: msg("Makes sense alone"),
  viewers: msg("Clipped by viewers"),
};

type Row = { id: string; label: string; got: number; max: number };

/** Below this mark out of 10, the weakest part with a tip gets one. */
const WEAK = 5;

/** Each part's whole points, rounded so they add up to the score shown above them. */
export function points(
  marks: ViralityMarks,
  score: number,
): Record<keyof ViralityMarks, number> {
  const exact = PARTS.map((part) => ({
    id: part.id,
    value: (marks[part.id] * part.max) / 10,
  }));
  const whole = Object.fromEntries(
    exact.map(({ id, value }) => [id, Math.floor(value)]),
  ) as Record<keyof ViralityMarks, number>;
  let left = score - exact.reduce((sum, { id }) => sum + whole[id], 0);
  for (const { id, value } of [...exact].sort(
    (a, b) => (b.value % 1) - (a.value % 1),
  )) {
    if (left <= 0) break;
    if (value % 1 === 0) continue;
    whole[id] += 1;
    left -= 1;
  }
  return whole;
}

export function Virality(props: { clip: ClipEdit }) {
  const rows = (): Row[] | null => {
    const parts = props.clip.parts;
    if (parts) {
      return (Object.keys(PART_LABELS) as (keyof ViralityParts)[]).flatMap((id) => {
        const part = parts[id];
        return part ? [{ id, label: PART_LABELS[id], got: part[0], max: part[1] }] : [];
      });
    }
    const marks = props.clip.marks;
    if (!marks) return null;
    const got = points(
      marks,
      props.clip.score ??
        PARTS.reduce((sum, part) => sum + (marks[part.id] * part.max) / 10, 0),
    );
    return PARTS.map((part) => ({ id: part.id, label: part.label, got: got[part.id], max: part.max }));
  };
  const tip = () => {
    const marks = props.clip.marks;
    if (!marks) return null;
    const weakest = PARTS.filter(
      (part) => part.tip && marks[part.id] <= WEAK,
    ).sort((a, b) => marks[a.id] - marks[b.id])[0];
    return weakest?.tip ?? null;
  };
  return (
    <FieldGroup
      label={t("Virality")}
      trailing={
        <Show when={props.clip.score !== null}>
          <span class="tabular-nums">
            <span class="text-base font-semibold text-foreground">
              {props.clip.score}
            </span>
            <span class="text-xs text-muted-foreground">/100</span>
          </span>
        </Show>
      }
    >
      <div class="flex flex-col gap-4">
        <Show when={props.clip.said}>
          {(phrase) => (
            <p class="flex items-center gap-1.5 text-xs text-foreground">
              <Icon name="mic" class="size-4 text-primary" />
              {t("You asked for this clip by saying “{phrase}”.", {
                phrase: phrase(),
              })}
            </p>
          )}
        </Show>
        <Show when={props.clip.typed}>
          {(count) => (
            <p class="flex items-center gap-1.5 text-xs text-foreground">
              <Icon name="ask-chat" class="size-4 text-primary" />
              {t("{count, plural, one {Chat asked for this clip by typing {command}.} other {Chat asked for this clip by typing {command} # times.}}", { count: count(), command: props.clip.command ?? "!clip" })}
            </p>
          )}
        </Show>
        <Show when={props.clip.reason}>
          <p class="text-[13px] leading-relaxed text-foreground">
            {props.clip.reason}
          </p>
        </Show>
        <Show when={rows()}>
          {(list) => (
            <div class="flex flex-col gap-4">
              <div class="flex gap-0.5" aria-hidden="true">
                <For each={list()}>
                  {(part) => (
                    <div
                      class="h-1.5 overflow-hidden rounded-full bg-foreground/10"
                      style={{ "flex-grow": part.max, "flex-basis": 0 }}
                    >
                      <div
                        class="h-full rounded-full bg-primary"
                        style={{
                          width: `${(part.got / part.max) * 100}%`,
                        }}
                      />
                    </div>
                  )}
                </For>
              </div>
              <dl class="flex flex-col gap-3">
                <For each={list()}>
                  {(part) => (
                    <div class="flex items-baseline justify-between gap-3">
                      <dt class="min-w-0 text-[13px] text-foreground">
                        {t(part.label)}
                      </dt>
                      <dd class="shrink-0 tabular-nums">
                        <span class="text-[13px] font-medium text-foreground">
                          {part.got}
                        </span>
                        <span class="text-xs text-muted-foreground">
                          /{part.max}
                        </span>
                      </dd>
                    </div>
                  )}
                </For>
              </dl>
            </div>
          )}
        </Show>
        <Show when={tip()}>
          {(text) => <p class="text-xs text-muted-foreground">{t(text())}</p>}
        </Show>
      </div>
    </FieldGroup>
  );
}
