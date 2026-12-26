/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { Segmented } from "@/components/publish/controls";
import { CAPTION_FILTERS, type CaptionFilter } from "@/lib/caption-templates";

/** The kinds of style, over the grid in Caption styles, Hook and Text. */
export function StyleFilter(props: { value: CaptionFilter; label: string; onChange(next: CaptionFilter): void }) {
  return <Segmented class="max-w-96" fit options={CAPTION_FILTERS} value={props.value} label={props.label} onChange={props.onChange} />;
}
