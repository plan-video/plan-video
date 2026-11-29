/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { For, Show } from "solid-js";

import { Icon } from "@/components/dashboard/dashboard-icon";
import { FieldGroup } from "@/components/publish/controls";
import type { ClipEdit } from "@/lib/clip-studio";
import { msg, t } from "@/lib/i18n";
import type { ViralityMarks } from "@/lib/stream-clips";

type Part = {
  id: keyof ViralityMarks;
  label: string;
  question: string;
  max: number;
  tip?: string;
};

/** `max` is each part's share of the 100 points, as weighed by virality() in services/agent/moments.mjs. */
const PARTS: Part[] = [
  {
    id: "hook",
    label: msg("Hook"),
    question: msg("Do the first seconds stop the scroll?"),
    max: 30,
    tip: msg(
      "Start it closer to the action, so the first seconds grab people.",
    ),
  },
  {
    id: "payoff",
    label: msg("Payoff"),
    question: msg("How big is the moment it builds to?"),
    max: 35,
    tip: msg("End it right after the big moment, so it doesn't fade out."),
  },
  {
    id: "buzz",
    label: msg("Stream's reaction"),
    question: msg("How hard did chat and the streamer react?"),
    max: 20,
  },
  {
    id: "standalone",
    label: msg("Makes sense alone"),
    question: msg("Clear to people who never saw the stream?"),
    max: 15,
    tip: msg(
      "Say what's going on in the hook title, for people who never saw the stream.",
    ),
  },
];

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
  const scored = () => {
    const marks = props.clip.marks;
    if (!marks) return null;
    return points(
      marks,
      props.clip.score ??
        PARTS.reduce((sum, part) => sum + (marks[part.id] * part.max) / 10, 0),
    );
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
      class="border-t border-border pt-5"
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
        <Show when={scored()}>
          {(got) => (
            <div class="flex flex-col gap-4">
              <div class="flex gap-0.5" aria-hidden="true">
                <For each={PARTS}>
                  {(part) => (
                    <div
                      class="h-1.5 overflow-hidden rounded-full bg-foreground/10"
                      style={{ "flex-grow": part.max, "flex-basis": 0 }}
                    >
                      <div
                        class="h-full rounded-full bg-primary"
                        style={{
                          width: `${(got()[part.id] / part.max) * 100}%`,
                        }}
                      />
                    </div>
                  )}
                </For>
              </div>
              <dl class="flex flex-col gap-3">
                <For each={PARTS}>
                  {(part) => (
                    <div class="flex items-start justify-between gap-3">
                      <div class="flex min-w-0 flex-col gap-0.5">
                        <dt class="text-[13px] text-foreground">
                          {t(part.label)}
                        </dt>
                        <dd class="text-xs text-muted-foreground">
                          {t(part.question)}
                        </dd>
                      </div>
                      <dd class="shrink-0 tabular-nums">
                        <span class="text-[13px] font-medium text-foreground">
                          {got()[part.id]}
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
