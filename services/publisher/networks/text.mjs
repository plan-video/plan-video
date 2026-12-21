// The title only names the post on the calendar, often after its file, so it never goes out on its own.
// A post with no caption that also goes to YouTube says what its YouTube video is called instead.

export function captionOf(post, platform) {
  const own = post.captions?.[platform];
  if (typeof own === "string" && own.trim()) return own;
  const shared = typeof post.description === "string" ? post.description : "";
  if (shared.trim() || platform === "youtube" || !Array.isArray(post.platforms) || !post.platforms.includes("youtube")) return shared;
  return youtubeTitle(post);
}

/** The title YouTube's upload gets: its own, else the post's, up to 100 characters. */
function youtubeTitle(post) {
  const words = (text) => (typeof text === "string" ? text.trim() : "");
  return [...(words(post.youtube?.title) || words(post.title))].slice(0, 100).join("");
}

const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/** Characters as people count them, which is how Bluesky counts its limit. */
export const graphemes = (text) => [...segmenter.segment(text)].length;
