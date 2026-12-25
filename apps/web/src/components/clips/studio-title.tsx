/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { Show, type JSX } from "solid-js";

import { LogoMark } from "@/components/brand/logo";

/** What a page of Clip Studio opens with. */
export function StudioTitle(props: { title: string }) {
  return (
    <>
      <LogoMark class="size-10 text-foreground max-md:size-8" />
      <h2 class="mt-5 text-center text-[36px] leading-[1.1] font-normal tracking-[-0.03em] text-balance text-foreground max-md:mt-4 max-md:text-[28px]">{props.title}</h2>
    </>
  );
}

/** A page of Clip Studio with nothing in it, set where Streams puts its own title. `children` are its buttons. */
export function StudioEmpty(props: { title: string; text: string; children?: JSX.Element }) {
  return (
    <div class="my-auto flex w-full flex-col items-center px-2 pt-16 pb-[max(7rem,22vh)] max-md:pt-10">
      <StudioTitle title={props.title} />
      <p class="mt-3 max-w-md text-center text-sm text-balance text-muted-foreground">{props.text}</p>
      <Show when={props.children}>
        <div class="mt-8 flex flex-wrap justify-center gap-2 max-md:mt-6 [&_button]:h-9 [&_button]:rounded-lg [&_button]:px-3.5 [&_button]:text-sm">{props.children}</div>
      </Show>
    </div>
  );
}
