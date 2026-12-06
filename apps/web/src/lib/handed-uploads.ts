/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

export const UPLOAD_ACCEPT = "video/*,.mp4,.mov,.m4v,.webm,.mkv";

let handed: File[] = [];
/** Files picked on Home or the homepage, for Clip Studio to add once it opens. */
export const handOffUploads = (files: File[]) => void (handed = files);
export function takeHandedUploads(): File[] {
  const files = handed;
  handed = [];
  return files;
}
