/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { onCleanup, onMount } from "solid-js";

/** Calls back once the end of what the library shows comes near. */
export function NearEnd(props: { onReach(): void }) {
  let mark!: HTMLDivElement;
  onMount(() => {
    const observer = new IntersectionObserver((entries) => entries.some((entry) => entry.isIntersecting) && props.onReach(), {
      root: mark.closest("[data-library-scroll]"),
      rootMargin: "500px 0px",
    });
    observer.observe(mark);
    onCleanup(() => observer.disconnect());
  });
  return <div ref={mark} class="h-px" />;
}
