/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

import { msg } from '@/lib/i18n';

/** The runtime's names for the weights (FONT_WEIGHTS), marked for translating. */
export const FONT_WEIGHT_LABELS: Record<string, string> = {
  '100': msg({ message: 'Thin', context: 'font weight' }),
  '200': msg({ message: 'Extra Light', context: 'font weight' }),
  '300': msg({ message: 'Light', context: 'font weight' }),
  '400': msg({ message: 'Normal', context: 'font weight' }),
  '500': msg({ message: 'Medium', context: 'font weight' }),
  '600': msg({ message: 'Semi Bold', context: 'font weight' }),
  '700': msg({ message: 'Bold', context: 'font weight' }),
  '800': msg({ message: 'Extra Bold', context: 'font weight' }),
  '900': msg({ message: 'Black', context: 'font weight' }),
};
