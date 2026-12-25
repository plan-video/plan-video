/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Drawn by hand: the browser's own drag shows one still picture and can't put it in a folder.

import { createSignal, onCleanup } from "solid-js";

import { intlLocale } from "@/lib/i18n";
import { prefersLessMotion } from "@/lib/motion";

/** The sidebar folder held open: `landing` once the cards are let go and on their way in. */
const [openFolder, setOpenFolder] = createSignal<{ id: string; landing: boolean } | null>(null);
export { openFolder };

const THRESHOLD_PX = 4;
const HELD_PX = 184;
const BY_FOLDERS_PX = 96;
const ON_FOLDER_PX = 72;
const IN_FOLDER_PX = 12;
/** More would only hide behind these. */
const PILE = 3;
const MAX_FLYING = 8;
const PILE_TILT = [0, 5, -5];
const HOP_MS = 260;
const SINK_MS = 130;
const STAGGER_MS = 55;
const RETURN_MS = 260;
const SCROLL_EDGE_PX = 28;

type Spring = { at: number; speed: number };
const spring = (at: number): Spring => ({ at, speed: 0 });

/** Critically damped, so nothing overshoots. */
function pull(value: Spring, target: number, stiffness: number, dt: number) {
  const off = value.at - target;
  const fade = Math.exp(-stiffness * dt);
  const push = (value.speed + stiffness * off) * dt;
  value.speed = (value.speed - stiffness * push) * fade;
  value.at = target + (off + push) * fade;
  if (Math.abs(value.at - target) > 0.001 || Math.abs(value.speed) > 0.01) return true;
  value.at = target;
  value.speed = 0;
  return false;
}

const between = (from: number, to: number, t: number) => from + (to - from) * t;
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const easeOut = (t: number, power: number) => 1 - (1 - t) ** power;

type Pose = { x: number; y: number; scale: number; turn: number };

type Flying = {
  source: HTMLElement;
  picture: HTMLElement;
  width: number;
  height: number;
  /** The point held, on screen and as a fraction of the picture. */
  x: Spring;
  y: Spring;
  holdX: Spring;
  holdY: Spring;
  scale: Spring;
  tilt: Spring;
  /** Where its centre is drawn. */
  pose: Pose;
};

const previewOf = (card: HTMLElement) => card.querySelector<HTMLElement>('[data-slot="card-preview"]');

/** Images become canvases: a copied `<img>` decodes again and would show empty first. */
function copyPicture(preview: HTMLElement): HTMLElement {
  const copy = preview.cloneNode(true) as HTMLElement;
  for (const button of copy.querySelectorAll("button")) (button.parentElement === copy ? button : button.parentElement)?.remove();
  const images = [...preview.querySelectorAll("img")];
  [...copy.querySelectorAll("img")].forEach((image, index) => {
    const from = images[index];
    if (!from?.naturalWidth) return;
    const fit = Math.min(1, Math.max(from.clientWidth / from.naturalWidth, from.clientHeight / from.naturalHeight) * devicePixelRatio);
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(from.naturalWidth * fit);
    canvas.height = Math.round(from.naturalHeight * fit);
    canvas.className = from.className;
    canvas.getContext("2d")?.drawImage(from, 0, 0, canvas.width, canvas.height);
    image.replaceWith(canvas);
  });
  return copy;
}

const folderRow = (id: string) => document.querySelector<HTMLElement>(`[data-project-folder="${CSS.escape(id)}"]`);

type ProjectDragOptions = {
  /** The cards that go along, the pressed one first, and how many projects that is. */
  moving(index: string): { cards: HTMLElement[]; count: number } | undefined;
  accepts(index: string, folder: string): boolean;
  onDrop(index: string, folder: string): void;
};

/** Call during a component's setup. `onPointerDown` says whether it took the press. */
export function createProjectDrag(options: ProjectDragOptions) {
  let stop: (() => void) | undefined;

  const onPointerDown = (event: PointerEvent): boolean => {
    if (stop || event.button !== 0 || event.pointerType === "touch" || event.shiftKey || event.metaKey || event.ctrlKey) return false;
    const target = event.target as HTMLElement;
    const card = target.closest<HTMLElement>('[data-slot="card-button"][data-marquee-index]');
    if (!card || target.closest("input, textarea, a")) return false;

    const { pointerId, clientX, clientY } = event;
    const index = card.dataset.marqueeIndex!;
    const onMove = (move: PointerEvent) => {
      if (move.pointerId !== pointerId || Math.hypot(move.clientX - clientX, move.clientY - clientY) < THRESHOLD_PX) return;
      stop?.();
      const moving = options.moving(index);
      if (moving) stop = carry(options, index, moving, event, move, () => (stop = undefined));
    };
    const letGo = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", letGo);
      window.removeEventListener("pointercancel", letGo);
      document.documentElement.style.userSelect = "";
      stop = undefined;
    };
    document.documentElement.style.userSelect = "none";
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", letGo);
    window.addEventListener("pointercancel", letGo);
    stop = letGo;
    return true;
  };

  onCleanup(() => stop?.());
  return { onPointerDown };
}

function carry(options: ProjectDragOptions, index: string, moving: { cards: HTMLElement[]; count: number }, press: PointerEvent, now: PointerEvent, onLetGo: () => void) {
  const still = prefersLessMotion();
  let pointerX = now.clientX;
  let pointerY = now.clientY;

  // It covers the page, so nothing under it lights up on the way.
  const layer = document.createElement("div");
  layer.setAttribute("aria-hidden", "true");
  Object.assign(layer.style, { position: "fixed", inset: "0", zIndex: "2147483647", overflow: "clip", cursor: "grabbing", touchAction: "none" });

  const flying = moving.cards.flatMap((source): Flying[] => {
    const preview = previewOf(source);
    const box = preview?.getBoundingClientRect();
    if (!preview || !box?.width || box.bottom < 0 || box.top > innerHeight) return [];
    return [{ source, picture: copyPicture(preview), width: box.width, height: box.height, ...heldAt(box, press), tilt: spring(0), scale: spring(1), pose: { x: 0, y: 0, scale: 1, turn: 0 } }];
  }).slice(0, MAX_FLYING);

  function heldAt(box: DOMRect, at: PointerEvent) {
    const first = previewOf(moving.cards[0])!.getBoundingClientRect();
    const holdX = (at.clientX - first.left) / first.width;
    const holdY = (at.clientY - first.top) / first.height;
    return { x: spring(box.left + holdX * box.width), y: spring(box.top + holdY * box.height), holdX: spring(holdX), holdY: spring(holdY) };
  }

  const heldX = clamp(flying[0]?.holdX.at ?? 0.5, 0.2, 0.8);
  const heldY = clamp(flying[0]?.holdY.at ?? 0.5, 0.2, 0.8);

  for (const card of [...flying].reverse()) {
    Object.assign(card.picture.style, {
      position: "absolute",
      left: "0",
      top: "0",
      width: `${card.width}px`,
      height: `${card.height}px`,
      transformOrigin: "0 0",
      willChange: "transform",
      boxShadow: "0 0 0 transparent",
      transition: still ? "none" : "box-shadow 180ms ease-out, border-radius 180ms ease-out",
    });
    layer.append(card.picture);
  }

  const badge = document.createElement("span");
  if (moving.count > 1) {
    badge.className = "absolute top-0 left-0 flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1.5 text-xs font-medium text-primary-foreground tabular-nums";
    badge.textContent = moving.count.toLocaleString(intlLocale());
    layer.append(badge);
  }
  document.body.append(layer);
  layer.setPointerCapture(press.pointerId);

  for (const { source, picture } of flying) {
    source.style.transition = "opacity 160ms ease-out";
    source.style.opacity = "0.35";
    void picture.offsetWidth;
    Object.assign(picture.style, { boxShadow: "0 28px 64px -12px rgb(0 0 0 / 0.6), 0 8px 20px -6px rgb(0 0 0 / 0.4)", borderRadius: "14px" });
  }

  const badgeSize = spring(0);
  const sway = spring(0);
  let over: string | null = null;
  let besideFolders = false;
  let swayTo = 0;
  let last = 0;
  let lastX = pointerX;
  let frame = 0;
  let play: ((time: number) => boolean) | undefined;

  const look = (dt: number): boolean => {
    const under = document.elementsFromPoint(pointerX, pointerY);
    const row = under.map((element) => element.closest<HTMLElement>("[data-project-folder]")).find(Boolean);
    const folder = row?.dataset.projectFolder;
    const next = folder && options.accepts(index, folder) ? folder : null;
    if (next !== over) {
      over = next;
      setOpenFolder(next ? { id: next, landing: false } : null);
    }

    const list = under.map((element) => element.closest<HTMLElement>("[data-sidebar-scroll]")).find(Boolean);
    besideFolders = !!list;
    if (!list) return false;
    const box = list.getBoundingClientRect();
    const into = Math.max(0, pointerY - (box.bottom - SCROLL_EDGE_PX)) - Math.max(0, box.top + SCROLL_EDGE_PX - pointerY);
    const before = list.scrollTop;
    list.scrollTop += Math.sign(into) * Math.ceil(Math.abs(into) * 20 * dt);
    return list.scrollTop !== before;
  };

  const draw = () => {
    flying.forEach((card, place) => {
      const { x, y, scale, turn } = card.pose;
      card.picture.style.transform = `translate(${x}px, ${y}px) rotate(${turn}deg) scale(${scale}) translate(${-card.width / 2}px, ${-card.height / 2}px)`;
      if (place) return;
      const angle = (turn * Math.PI) / 180;
      const cornerX = (card.width / 2) * scale - 2;
      const cornerY = (-card.height / 2) * scale + 2;
      badge.style.transform = `translate(${x + cornerX * Math.cos(angle) - cornerY * Math.sin(angle)}px, ${y + cornerX * Math.sin(angle) + cornerY * Math.cos(angle)}px) translate(-50%, -50%) scale(${badgeSize.at})`;
    });
  };

  /** False once everything has come to rest. */
  const follow = (dt: number): boolean => {
    let busy = look(dt);
    const wide = over ? ON_FOLDER_PX : besideFolders ? BY_FOLDERS_PX : HELD_PX;
    // Beside the folders it hangs below the pointer, so it never covers a name.
    const holdX = besideFolders ? -0.14 : heldX;
    const holdY = besideFolders ? -0.24 : heldY;
    const move = (value: Spring, target: number, stiffness: number) => {
      if (still) value.at = target;
      else busy = pull(value, target, stiffness, dt) || busy;
    };

    const speed = dt ? (pointerX - lastX) / dt : 0;
    lastX = pointerX;
    swayTo = between(swayTo, besideFolders ? 0 : clamp(speed * 0.004, -5, 5), Math.min(1, dt * 14));
    if (Math.abs(swayTo) < 0.01) swayTo = 0;
    else busy = true;
    move(sway, swayTo, 16);

    flying.forEach((card, place) => {
      if (place) {
        move(card.x, pointerX, 34 - Math.min(place, PILE) * 5);
        move(card.y, pointerY, 34 - Math.min(place, PILE) * 5);
      } else {
        card.x.at = pointerX;
        card.y.at = pointerY;
      }
      move(card.holdX, holdX, 20);
      move(card.holdY, holdY, 20);
      move(card.scale, Math.min(1, wide / card.width), 20);
      move(card.tilt, PILE_TILT[place] ?? 0, 16);
      if (place >= PILE) card.picture.style.opacity = String(clamp(Math.hypot(card.x.at - pointerX, card.y.at - pointerY) / 60, 0, 1));

      const offX = (0.5 - card.holdX.at) * card.width * card.scale.at;
      const offY = (0.5 - card.holdY.at) * card.height * card.scale.at;
      const angle = (sway.at * Math.PI) / 180;
      card.pose = {
        x: card.x.at + offX * Math.cos(angle) - offY * Math.sin(angle),
        y: card.y.at + offX * Math.sin(angle) + offY * Math.cos(angle),
        scale: card.scale.at,
        turn: sway.at + card.tilt.at,
      };
    });
    move(badgeSize, 1, 18);
    return busy;
  };

  const tick = (time: number) => {
    frame = 0;
    // A first frame, or one after a rest, has no length of its own.
    const dt = last ? Math.min(0.032, (time - last) / 1000) : 1 / 60;
    const busy = play ? play(time) : follow(dt);
    draw();
    last = busy ? time : 0;
    if (busy) frame = requestAnimationFrame(tick);
    else if (play) clear();
  };
  const wake = () => {
    if (!frame) frame = requestAnimationFrame(tick);
  };

  const showSources = (fade: boolean) => {
    for (const { source } of flying) {
      if (!fade) source.style.transition = "none";
      source.style.opacity = "";
      window.setTimeout(() => {
        if (!source.style.opacity) source.style.transition = "";
      }, 200);
    }
  };

  const clear = () => {
    cancelAnimationFrame(frame);
    layer.remove();
  };

  const release = () => {
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onUp);
    window.removeEventListener("pointercancel", goBack);
    window.removeEventListener("blur", goBack);
    window.removeEventListener("keydown", onKeyDown, true);
    document.documentElement.style.userSelect = "";
    layer.style.pointerEvents = "none";
    badge.style.transition = "opacity 100ms";
    badge.style.opacity = "0";
    onLetGo();
  };

  function goBack() {
    release();
    setOpenFolder(null);
    if (still) {
      showSources(false);
      return clear();
    }
    const from = flying.map((card) => card.pose);
    for (const { picture } of flying) Object.assign(picture.style, { boxShadow: "0 0 0 transparent", borderRadius: "" });
    let start = 0;
    play = (time) => {
      start ||= time;
      const done = Math.min(1, (time - start) / RETURN_MS);
      const t = easeOut(done, 4);
      flying.forEach((card, place) => {
        const home = previewOf(card.source)?.getBoundingClientRect();
        if (!home?.width) return;
        const { x, y, scale, turn } = from[place];
        card.pose = { x: between(x, home.left + home.width / 2, t), y: between(y, home.top + home.height / 2, t), scale: between(scale, home.width / card.width, t), turn: between(turn, 0, t) };
        if (place >= PILE) card.picture.style.opacity = String(t);
      });
      if (done === 1) showSources(false);
      return done < 1;
    };
    wake();
  }

  function goInto(folder: string) {
    release();
    // Held open before the move: the row is drawn again with it.
    setOpenFolder({ id: folder, landing: true });
    const close = () => setOpenFolder((current) => (current?.landing && current.id === folder ? null : current));
    options.onDrop(index, folder);
    showSources(!still);
    if (still) {
      close();
      return clear();
    }

    const landing = flying.slice(0, PILE);
    for (const { picture } of flying.slice(PILE)) picture.remove();
    const from = landing.map((card) => card.pose);
    const landed = new Set<Flying>();
    let mouth: DOMRect | undefined;
    let start = 0;
    play = (time) => {
      start ||= time;
      mouth = folderRow(folder)?.querySelector("[data-folder-icon]")?.getBoundingClientRect() ?? mouth;
      if (!mouth) return false;
      // The top edge of the open flap; below it a card is inside.
      const flap = mouth.top + mouth.height * 0.52;
      const middle = mouth.left + mouth.width / 2;
      landing.forEach((card, place) => {
        const since = time - start - place * STAGGER_MS;
        if (since < 0 || landed.has(card)) return;
        const small = IN_FOLDER_PX / card.width;
        const tall = card.height * small;
        const above = flap - tall / 2 - 5;
        const { x, y, scale, turn } = from[place];
        if (since < HOP_MS) {
          const t = since / HOP_MS;
          const eased = easeOut(t, 2);
          card.pose = { x: between(x, middle, eased), y: between(y, above, eased) - Math.sin(Math.PI * t) * 12, scale: between(scale, small, eased), turn: between(turn, 0, eased) };
          return;
        }
        const t = Math.min(1, (since - HOP_MS) / SINK_MS);
        const sunk = above + (tall + 5) * t * t;
        card.pose = { x: middle, y: sunk, scale: small, turn: 0 };
        card.picture.style.clipPath = `inset(0 0 ${clamp((sunk + tall / 2 - flap) / tall, 0, 1) * 100}% 0)`;
        if (t < 1) return;
        card.picture.remove();
        landed.add(card);
        if (landed.size === landing.length) close();
        folderRow(folder)
          ?.querySelector("[data-folder-icon]")
          ?.animate([{ transform: "none" }, { transform: "translateY(1.5px) scale(1.08, 0.94)", offset: 0.35 }, { transform: "none" }], { duration: 240, easing: "ease-out" });
      });
      return landed.size < landing.length;
    };
    wake();
    // A backstop for a tab hidden on the way, where no frame comes.
    window.setTimeout(() => {
      close();
      clear();
    }, 1500);
  }

  function onMove(event: PointerEvent) {
    if (event.pointerId !== press.pointerId) return;
    pointerX = event.clientX;
    pointerY = event.clientY;
    wake();
  }

  function onUp(event: PointerEvent) {
    if (event.pointerId !== press.pointerId) return;
    pointerX = event.clientX;
    pointerY = event.clientY;
    look(0);
    swallowClick();
    if (over) goInto(over);
    else goBack();
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopImmediatePropagation();
    window.addEventListener("pointerup", swallowClick, { once: true });
    goBack();
  }

  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onUp);
  window.addEventListener("pointercancel", goBack);
  window.addEventListener("blur", goBack);
  window.addEventListener("keydown", onKeyDown, true);
  document.documentElement.style.userSelect = "none";
  follow(0);
  draw();
  wake();

  return () => {
    release();
    setOpenFolder(null);
    showSources(false);
    clear();
  };
}

/** The press ends over some card or the page; the click that follows isn't one. */
function swallowClick() {
  const swallow = (event: MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
  };
  window.addEventListener("click", swallow, { capture: true, once: true });
  window.setTimeout(() => window.removeEventListener("click", swallow, true));
}

/** Runs `change`, then slides the grid's cards from where they were. */
export function glideCards(grid: Element | null | undefined, change: () => void) {
  const cards = () => [...(grid?.querySelectorAll<HTMLElement>('[data-slot="card-button"]') ?? [])];
  const before = new Map(prefersLessMotion() ? [] : cards().map((card) => [card, card.getBoundingClientRect()] as const));
  change();
  for (const card of cards()) {
    const from = before.get(card);
    if (!from) continue;
    const to = card.getBoundingClientRect();
    if (from.left === to.left && from.top === to.top) continue;
    card.animate([{ transform: `translate(${from.left - to.left}px, ${from.top - to.top}px)` }, { transform: "none" }], { duration: 300, easing: "cubic-bezier(0.2, 0, 0, 1)" });
  }
}
