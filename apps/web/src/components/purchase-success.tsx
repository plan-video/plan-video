/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { useSearchParams } from "@solidjs/router";
import { Show, createMemo, createSignal, onCleanup, onMount, type Accessor } from "solid-js";
import PartyPopperLucide from "lucide-solid/icons/party-popper";

import { Icon } from "@/components/dashboard/dashboard-icon";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogPortal, DialogTitle } from "@/components/ui/dialog";
import { confetti } from "@/lib/confetti";
import { t } from "@/lib/i18n";

const [shown, setShown] = createSignal(false);

/** For a plan change Stripe charges without leaving the app, so no `?checkout=success` comes back. */
export function showPurchaseSuccess() {
  setShown(true);
}

/** Back from Stripe the page reloads: true while index.html's loading screen still covers it. */
function loadingScreenUp(): Accessor<boolean> {
  const html = document.documentElement;
  const [up, setUp] = createSignal(!!html.dataset.boot);
  const watch = new MutationObserver(() => setUp(!!html.dataset.boot));
  watch.observe(html, { attributes: true, attributeFilter: ["data-boot"] });
  onCleanup(() => watch.disconnect());
  return up;
}

export function PurchaseSuccess() {
  const [params, setParams] = useSearchParams();
  const loading = loadingScreenUp();
  // Clip Studio greets a return from Checkout itself, with the scan it was sent to start.
  const open = createMemo(() => (shown() || (params.checkout === "success" && params.dashboard !== "clips")) && !loading());

  const close = (next?: string) => {
    setShown(false);
    setParams({ checkout: undefined, ...(next ? { dashboard: next, date: undefined, view: undefined } : {}) }, { replace: !next });
  };

  return (
    <Show when={open()}>
      <Dialog open preventScroll={false} onOpenChange={(value) => !value && close()}>
        <DialogPortal>
          <DialogContent
            showCloseButton={false}
            // Focusing a button on open draws its ring, since nothing has been clicked yet on a fresh page.
            onOpenAutoFocus={(event: Event) => {
              event.preventDefault();
              (event.currentTarget as HTMLElement).focus();
            }}
            class="gap-0 border-border-strong bg-popover px-6 pt-14 pb-10 text-center outline-none sm:max-w-[640px] sm:px-12 sm:pt-[76px] sm:pb-[60px]"
          >
            <Celebration onStart={() => close("new-post")} />
            <Button type="button" variant="ghost" size="icon-square" class="absolute top-3 right-3" aria-label={t("Close")} onClick={() => close()}>
              <Icon name="close-remove" class="size-5" />
            </Button>
          </DialogContent>
        </DialogPortal>
      </Dialog>
    </Show>
  );
}

const RINGS = [50, 64, 78];
const EASE_OUT = "cubic-bezier(0.2, 0, 0, 1)";
const OVERSHOOT = "cubic-bezier(0.34, 1.56, 0.64, 1)";
// When the tick starts to draw, and the confetti goes off with it.
const BURST_MS = 300;

function Celebration(props: { onStart: () => void }) {
  let badge!: HTMLDivElement;
  let check!: SVGPathElement;
  let title!: HTMLHeadingElement;
  let line!: HTMLParagraphElement;
  let actions!: HTMLDivElement;
  const rings: SVGCircleElement[] = [];

  const burst = () => {
    const box = badge.getBoundingClientRect();
    confetti({ x: box.left + box.width / 2, y: box.top + box.height / 2 });
  };

  onMount(() => {
    if (typeof badge.animate !== "function" || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const rise = (element: Element, delay: number) =>
      element.animate(
        [
          { opacity: 0, transform: "translateY(8px)" },
          { opacity: 1, transform: "none" },
        ],
        { duration: 420, delay, easing: EASE_OUT, fill: "backwards" },
      );
    badge.animate(
      [
        { opacity: 0, transform: "scale(0.4)" },
        { opacity: 1, transform: "scale(1)" },
      ],
      { duration: 480, delay: 60, easing: OVERSHOOT, fill: "backwards" },
    );
    check.animate([{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], { duration: 320, delay: BURST_MS, easing: "cubic-bezier(0.65, 0, 0.35, 1)", fill: "backwards" });
    rings.forEach((ring, index) =>
      ring.animate(
        [
          { opacity: 0, transform: "scale(0.72)" },
          { opacity: 1, transform: "scale(1)" },
        ],
        { duration: 700, delay: BURST_MS - 40 + index * 70, easing: EASE_OUT, fill: "backwards" },
      ),
    );
    rise(title, 140);
    rise(line, 200);
    rise(actions, 260);
    const pop = window.setTimeout(burst, BURST_MS);
    onCleanup(() => window.clearTimeout(pop));
  });

  return (
    <>
      <div aria-hidden="true" class="relative mx-auto grid size-[72px] place-items-center">
        <svg
          viewBox="0 0 220 220"
          fill="none"
          class="pointer-events-none absolute top-1/2 left-1/2 size-[220px] max-w-none -translate-x-1/2 -translate-y-1/2 [mask-image:radial-gradient(closest-side,#000_25%,transparent)]"
        >
          {RINGS.map((radius) => (
            <circle ref={(ring) => rings.push(ring)} cx="110" cy="110" r={radius} class="origin-center stroke-(--plane-border-subtle-1) [transform-box:fill-box]" />
          ))}
        </svg>
        <div
          ref={badge}
          class="relative grid size-[72px] place-items-center rounded-full bg-emerald-500 text-white"
          style={{ "box-shadow": "inset 0 1px 0 rgb(255 255 255 / 0.3), inset 0 0 0 1px rgb(0 0 0 / 0.1), var(--depth-card)" }}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" class="size-9">
            <path ref={check} d="M5.5 12.5l4.2 4.2L18.5 8" pathLength="1" stroke-dasharray="1" />
          </svg>
        </div>
      </div>
      <DialogTitle ref={title} class="mt-11 text-[26px] leading-8 font-[560] tracking-[-0.02em] text-foreground sm:text-[32px] sm:leading-[38px]">
        {t("Your plan is ready!")}
      </DialogTitle>
      <DialogDescription ref={line} class="mx-auto mt-3 max-w-[400px] text-[15px] leading-6 text-balance text-muted-foreground">
        {t("Thanks for upgrading. Everything in your new plan is yours to use now.")}
      </DialogDescription>
      <div ref={actions} class="mt-9 flex flex-wrap justify-center gap-2">
        <Button type="button" variant="secondary" class="h-10 gap-2 rounded-lg px-4 !text-sm" onClick={burst}>
          <PartyPopperLucide class="size-4" stroke-width={1.75} />
          {t("Celebrate!")}
        </Button>
        <Button type="button" class="h-10 rounded-lg px-4 !text-sm" onClick={props.onStart}>
          {t("Start creating")}
        </Button>
      </div>
    </>
  );
}
