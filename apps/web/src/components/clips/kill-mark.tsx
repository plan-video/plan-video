/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/** A kill on a timeline: a crosshair drawn for 14px, where Lucide's clogs up. */
export const KillMark = () => (
  <svg class="block size-3.5 text-rose-500" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true">
    <circle cx="7" cy="7" r="4.25" />
    <path d="M7 .75v3M7 10.25v3M.75 7h3M10.25 7h3" />
  </svg>
);
