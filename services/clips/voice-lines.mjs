// Valorant's own voices in a transcript: the lines agents shout when an ultimate goes off, the spike calls
// and the announcer. They come every round and are never the moment, so the model picking clips doesn't read them.
// Lines a streamer would say themselves ("Watch this!", "Let's go!", "Who's next?") are left off on purpose.

import { normalize } from "./said.mjs";

const ULTIMATES = [
  "I am the hunter!", "Nowhere to run!",
  "Get out of my way!",
  "Joke's over, you're dead!",
  "Your duty is not over!", "You will not kill my allies!",
  "Open up the sky!", "Prepare for hellfire!",
  "Don't get in my way!", "Welcome to my world!",
  "Where is everyone hiding?", "I know exactly where you are!",
  "They will cower!", "The hunt begins!",
  "Initiated!", "You should run.",
  "Off your feet!",
  "Watch them run.", "Scatter!",
  "Here comes the party!", "Fire in the hole!",
  "Seek them out!", "I've got your trail!",
  "World divided!", "You are divided!",
  "No one walks away!", "You are powerless!",
  "They are so dead!", "You want to play? Let's play.",
  "Hoy! I'm pissed!",
  "Nightmare, take them!", "Face your fear!",
  "Let's turn the tide!", "Into the deep!", "I suggest you move!",
  "It's all you, lil' homie!", "It's all you, little homie!", "Oye! Monster on the loose!", "Monster on the loose!",
  "Thrash is going again!", "We're going again!", "She's going again!", "Thrash isn't done with you!", "She's still gunning for ya!", "You want more? Here's more!",
  "Pull them to their grave!", "My territory, my rules!",
  "No distractions!",
  "Back like I never left!", "Ya had your fun, my turn!", "You had your fun, my turn!",
  "Bring me the arsenal!", "Adapt or die!",
  "This is how it ends!", "Go ahead, stand your ground!",
  "Line 'em up, I'm going in!", "Line them up, I'm going in!",
  "Turn it all to dust!", "Not another step!",
  "Right here, right now!",
];

const SPIKE = [
  ...["A", "B", "C", "Mid", "Attacker Spawn", "Defender Spawn"].map((site) => `Spike down ${site}.`),
  ...["A", "B", "C", "Mid"].map((site) => `Spike spotted ${site}.`),
  "Spike planted.", "Spike carrier killed.", "Spike planter killed.", "Spike dropped.", "I got the spike.",
  "Spike's in Attacker Spawn.", "Spike's in Defender Spawn.", "Our spike carrier is killed.",
];

/** The announcer's every-match lines. "Ace!", "Clutch!" and "Flawless!" stay: they come with a real moment. */
const ANNOUNCER = [
  "Last player standing.", "One enemy remaining.", "Match point.", "Last round before the switch.", "Last round in the half.",
  "Switching sides.", "Overtime.", "Sudden death.", "Attackers win!", "Defenders win!", "Thirty seconds left.", "Ten seconds left.",
  "One minute remaining.", "Match found.", "Select your agent.", "Choose your agent.",
];

const LINES = [...ULTIMATES, ...SPIKE, ...ANNOUNCER];

const KEYS = LINES.map((line) => normalize(line).split(" "));
/** A line said as its own sentence: after a stop or pause, and before one. */
const STOP = /[.!?,;…]["'”’)\]]*$/;
const PAUSE = 0.5;

/** `words` without the voice lines said on their own; a line inside the streamer's sentence stays. */
export function withoutVoiceLines(words) {
  const tokens = words.map((word) => normalize(word.text).split(" ").filter(Boolean));
  const startsSentence = (i) => i === 0 || STOP.test(words[i - 1].text) || words[i].start - words[i - 1].end >= PAUSE;
  const endsSentence = (i) => i === words.length - 1 || STOP.test(words[i].text) || words[i + 1].start - words[i].end >= PAUSE;
  const dropped = new Uint8Array(words.length);
  for (let i = 0; i < words.length; i++) {
    if (!startsSentence(i)) continue;
    for (const key of KEYS) {
      const last = lineAt(tokens, i, key);
      if (last === -1 || !endsSentence(last)) continue;
      dropped.fill(1, i, last + 1);
      i = last;
      break;
    }
  }
  return words.filter((_, i) => !dropped[i]);
}

/** The last word of `key` spelled out by whole words from word `from`, or -1. */
function lineAt(tokens, from, key) {
  let at = 0;
  for (let i = from; i < tokens.length; i++) {
    if (!tokens[i].length) return -1;
    for (const token of tokens[i]) if (token !== key[at++]) return -1;
    if (at === key.length) return i;
  }
  return -1;
}
