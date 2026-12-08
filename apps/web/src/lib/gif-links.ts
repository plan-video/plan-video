/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * What a pasted link points at: a file to fetch as it is, or a Tenor post, whose page a browser can't read
 * and whose file the clips service finds by the post's number. Null when the text isn't a link.
 */
export type GifLink = { url: string } | { tenor: string };

export function gifLink(text: string): GifLink | null {
  const trimmed = text.trim();
  if (/\s/.test(trimmed)) return null;
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : /^([a-z0-9-]+\.)*(giphy|tenor)\.com\//i.test(trimmed) ? `https://${trimmed}` : null;
  let url: URL;
  try {
    url = new URL(withScheme ?? "");
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase();
  if (host === "giphy.com" || host.endsWith(".giphy.com")) {
    const id = giphyId(host, url.pathname);
    return id ? { url: `https://media.giphy.com/media/${id}/giphy.gif` } : { url: url.href };
  }
  if (host === "tenor.com" || host === "www.tenor.com") {
    const post = /\/view\/(?:[^/]*-)?(\d+)(?:\.gif)?\/?$/.exec(url.pathname);
    if (post) return { tenor: post[1]! };
  }
  return { url: url.href };
}

/** A Giphy GIF's id from its page (`/gifs/name-ID`, `/stickers/…`, `/embed/ID`) or one of its files. */
function giphyId(host: string, path: string): string | null {
  const page = /^\/(?:gifs|stickers|embed)\/(?:[^/]*-)?([A-Za-z0-9]+)\/?$/.exec(path);
  if (page && (host === "giphy.com" || host === "www.giphy.com")) return page[1]!;
  const file = /^\/media\/(?:v1\.[^/]+\/)?([A-Za-z0-9]+)\/[^/]+$/.exec(path) ?? (host === "i.giphy.com" ? /^\/([A-Za-z0-9]+)\.(?:gif|webp)$/.exec(path) : null);
  return file ? file[1]! : null;
}
