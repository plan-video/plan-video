/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// The site lives in apps/web/site/, a repository of its own; without it `/` opens the dashboard.
// Nothing in src/ imports the site's files: they reach the app only through this one entry (site/src/index.tsx), and its sounds through sound-fx.ts.

import type { Component } from "solid-js";

export type Site = {
  SiteRoutes: Component;
  HomePage: Component;
  /** Seen by a signed-in person not let in yet, in place of the app. */
  WaitlistedPage: Component;
  /** Loads with the sign-in. */
  LoginPanel: Component & { preload: () => Promise<unknown> };
  SiteScrollbar: Component;
  /**
   * Finished clips drifting by, for the editor tour's welcome. `leaving`: they part and go off both sides, and with a place in `landing` (on the screen, asked every frame) the row first rolls on to the project's own video, which flies there, as `onFly` hears, with the ms until it leaves the row.
   * `own`: asked once as it leaves, takes that video out of the preview.
   * `onPart` hears where the gap's two sides are, as shares of the wall's width, and how much to show through it, 0 to 1. `onUnavailable`: the browser can't draw them.
   */
  ClipWall: Component<{ light: boolean; leaving?: boolean; landing?: () => ScreenRect | null; own?: () => OwnVideo | null; onFly?: (after: number) => void; onPart?: (left: number, right: number, shown: number) => void; class?: string; onUnavailable?: () => void }>;
  /** Once the page the HTML drew a hero for won't show. */
  removeHeroShell: (unless?: string) => void;
  /** For the dot on the Assistant's corner button. */
  newestChangelog: () => Promise<string | undefined>;
  /** Whole days, newest first, until there are at least `count` updates. In English like the What's new page. */
  recentChangelog: (count: number) => Promise<ChangelogDay[]>;
};

export type ScreenRect = { x: number; y: number; width: number; height: number };

/** The video in the preview as a picture, with its place there empty until it's put back. */
export type OwnVideo = { picture: HTMLCanvasElement; putBack: () => void };

export type ChangelogNote = {
  id: string;
  kind: "new" | "improved" | "fixed";
  title: string;
  body: string[];
  href?: string;
};

export type ChangelogDay = {
  /** YYYY-MM-DD */
  date: string;
  /** `image`: drawn at /site/changelog/<name>-<theme>.webp. */
  release?: { title: string; summary: string; image?: { name: string; width: number; height: number } };
  entries: ChangelogNote[];
};

const found = import.meta.glob<Site>("../../site/src/index.tsx", { eager: true });

/** Undefined when the app is built without it. */
export const site: Site | undefined = Object.values(found)[0];
