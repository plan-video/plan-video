/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/** The browser's wording when a page's code could not be fetched or linked (Chrome, Safari, Firefox). */
export function isModuleLoadError(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  return /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|does not provide an export named|import not found|Importing binding name .* is not found/i.test(message);
}
