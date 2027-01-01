/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import Calendar from "lucide-solid/icons/calendar";
import Captions from "lucide-solid/icons/captions";
import Clapperboard from "lucide-solid/icons/clapperboard";
import HardDrive from "lucide-solid/icons/hard-drive";
import Scissors from "lucide-solid/icons/scissors";
import Users from "lucide-solid/icons/users";
import { For, type JSX } from "solid-js";
import { Dynamic } from "solid-js/web";

import { creatorLines, type PlanLine } from "@/lib/creator-lines";
import { rich, t } from "@/lib/i18n";
import type { Plan } from "@/lib/plans";

const ICONS: Record<PlanLine["about"], typeof Scissors> = { streams: Scissors, editor: Clapperboard, captions: Captions, posts: Calendar, accounts: Users, storage: HardDrive };

/** What Creator has in it, on the pricing page and in Billing. `--plan-ink` colours the icons. */
export function CreatorList(props: { plan: Plan; class?: string; lineClass?: string; style?: JSX.CSSProperties }) {
  return (
    <ul class={props.class} style={props.style}>
      <For each={creatorLines(props.plan)}>
        {(line) => (
          <li class={`flex items-start ${props.lineClass ?? ""}`}>
            <Dynamic component={ICONS[line.about]} aria-hidden="true" class="mt-[0.1em] size-[1.3em] shrink-0 text-(--plan-ink)" stroke-width={1.75} />
            <span class="min-w-0">
              <span class="block text-pretty">{rich(line.title, { ...line.values, b: (words: string) => <b class="font-semibold">{words}</b> })}</span>
              <span class="block text-[0.88em] text-pretty text-current/55">{t(line.note, line.values)}</span>
            </span>
          </li>
        )}
      </For>
    </ul>
  );
}
