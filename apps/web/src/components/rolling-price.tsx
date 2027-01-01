/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { createEffect, createSignal, on, onCleanup } from "solid-js";

import { prefersLessMotion } from "@/lib/motion";
import { formatPrice } from "@/lib/plans";

const ROLL_MS = 350;

/** A price that counts to its new amount when it changes. */
export function RollingPrice(props: { amount: number }) {
  const [shown, setShown] = createSignal(props.amount);
  let frame = 0;
  createEffect(
    on(
      () => props.amount,
      (to) => {
        cancelAnimationFrame(frame);
        const from = shown();
        if (from === to) return;
        if (prefersLessMotion()) return void setShown(to);
        const start = performance.now();
        const step = (now: number) => {
          const done = Math.min(1, Math.max(0, (now - start) / ROLL_MS));
          setShown(done === 1 ? to : Math.round(from + (to - from) * (1 - (1 - done) ** 3)));
          if (done < 1) frame = requestAnimationFrame(step);
        };
        frame = requestAnimationFrame(step);
      },
    ),
  );
  onCleanup(() => cancelAnimationFrame(frame));
  return <>{formatPrice(shown())}</>;
}
