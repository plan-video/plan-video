/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Pictures ready to put on a clip: reactions for any stream, and each game's characters.
// Characters are in assets/pictures, one folder per game, each named as the picker shows it. A game whose art is wide
// also has a square close-up of each face in its tiles folder, for the picker.

import { appleEmojiUrl } from "@plan.video/runtime";

import { msg } from "@/lib/i18n";

const CHARACTERS = import.meta.glob<string>("../../../../assets/pictures/*/*.webp", { eager: true, import: "default", query: "?url" });
const TILES = import.meta.glob<string>("../../../../assets/pictures/*/tiles/*.webp", { eager: true, import: "default", query: "?url" });

/** `label` is short enough for the editor's Library; `games` are its stream categories, lower case, as Twitch, Kick and YouTube name them. In the order pickers show them. */
const GAMES = [
  { id: "valorant", label: "Valorant", games: ["valorant"] },
  { id: "league", label: "League", games: ["league of legends"] },
  { id: "fortnite", label: "Fortnite", games: ["fortnite"] },
  { id: "overwatch", label: "Overwatch", games: ["overwatch", "overwatch 2"] },
  { id: "rivals", label: "Marvel Rivals", games: ["marvel rivals"] },
  { id: "apex", label: "Apex Legends", games: ["apex legends"] },
  { id: "siege", label: "Rainbow Six", games: ["rainbow six siege", "tom clancy's rainbow six siege", "tom clancy's rainbow six siege x"] },
  { id: "dota", label: "Dota 2", games: ["dota 2"] },
  { id: "deadlock", label: "Deadlock", games: ["deadlock"] },
] as const;

export type GameId = (typeof GAMES)[number]["id"];

/** `name` is a character's own name, or for a reaction its emoji, which reads aloud in any language; `words` are what a search finds a reaction by, `thumb` a lighter copy for the picker, `headAt` how far down a square tile looks for the face, in %. */
export type LibraryPicture = { id: string; name: string; url: string; thumb?: string; emoji?: string; words?: string; group?: string; headAt?: number };

export type PictureShelf = {
  id: "reactions" | GameId;
  label: string;
  /** Stream categories it fits, lower case. */
  games: readonly string[];
  /** Names shown under each picture: characters' names are the same in every language. */
  labelled: boolean;
  pictures: LibraryPicture[];
};

/** Where a file's name isn't the name the game spells. */
const NAMES: Record<string, string> = {
  Kayo: "KAY/O",
  Lucio: "Lúcio",
  "Soldier 76": "Soldier: 76",
  Torbjorn: "Torbjörn",
  Capitao: "Capitão",
  Jager: "Jäger",
  Nokk: "Nøkk",
  Skopos: "Skopós",
  Tubarao: "Tubarão",
};

/** Characters with a weapon held above their head, which the top of the picture would show instead of them. */
const HEAD_AT: Record<string, number> = {
  "dota/Kez": 50,
  "dota/Sand King": 100,
  "dota/Witch Doctor": 35,
};

/** In the order the picker shows them, the ones clips reach for most first in each group. English words a search finds it by, then the emoji. */
const REACTIONS: [group: string, pictures: [words: string, emoji: string][]][] = [
  [msg("Popular"), [
    ["Fire", "🔥"], ["Skull", "💀"], ["Crying laughing", "😂"], ["Rolling laughing", "🤣"], ["Sobbing", "😭"], ["Mind blown", "🤯"], ["Shocked", "😱"], ["Flushed", "😳"], ["Eyes", "👀"],
    ["Goat", "🐐"], ["100", "💯"], ["Trophy", "🏆"], ["Crown", "👑"], ["Cool", "😎"], ["Thinking", "🤔"], ["Monocle", "🧐"], ["Clown", "🤡"], ["Devil", "😈"], ["Ghost", "👻"], ["Cold", "🥶"],
    ["Hot", "🥵"], ["Pleading", "🥺"], ["Dizzy", "😵‍💫"], ["Cowboy", "🤠"], ["Heart", "❤️"], ["Broken heart", "💔"], ["Boom", "💥"], ["Sparkles", "✨"], ["Rocket", "🚀"], ["Bomb", "💣"],
    ["Gem", "💎"], ["Money bag", "💰"], ["Party", "🎉"], ["Clapping", "👏"], ["Raised hands", "🙌"], ["Praying", "🙏"], ["Flexed", "💪"], ["Thumbs up", "👍"], ["Thumbs down", "👎"],
    ["Chart up", "📈"], ["Chart down", "📉"], ["Siren", "🚨"], ["Warning", "⚠️"], ["Check", "✅"], ["Cross", "❌"],
  ]],
  [msg("Faces"), [
    ["Holding back tears", "🥹"], ["Partying", "🥳"], ["Star struck", "🤩"], ["Heart eyes", "😍"], ["Smiling with hearts", "🥰"], ["Face throwing a kiss", "😘"], ["Yum", "😋"], ["Tongue out", "😛"],
    ["Winking tongue", "😜"], ["Zany", "🤪"], ["Squinting tongue", "😝"], ["Money face", "🤑"], ["Hugging face", "🤗"], ["Hand over mouth", "🤭"], ["Gasp", "🫢"], ["Peeking", "🫣"],
    ["Shushing", "🤫"], ["Salute", "🫡"], ["Zipper-mouth face", "🤐"], ["Raised eyebrow", "🤨"], ["Neutral face", "😐"], ["Expressionless face", "😑"], ["Face without mouth", "😶"],
    ["Dotted line face", "🫥"], ["Face in clouds", "😶‍🌫️"], ["Smirk", "😏"], ["Unamused face", "😒"], ["Eye roll", "🙄"], ["Grimacing", "😬"], ["Exhaling", "😮‍💨"], ["Lying face", "🤥"],
    ["Relieved face", "😌"], ["Pensive face", "😔"], ["Sleepy face", "😪"], ["Drooling", "🤤"], ["Sleeping", "😴"], ["Melting", "🫠"], ["Grinning face", "😀"], ["Big smile", "😃"],
    ["Grinning smile", "😄"], ["Beaming", "😁"], ["Laughing", "😆"], ["Sweat smile", "😅"], ["Slightly smiling face", "🙂"], ["Upside-down face", "🙃"], ["Winking face", "😉"],
    ["Blushing smile", "😊"], ["Smiling face with halo", "😇"], ["Face with medical mask", "😷"], ["Face with thermometer", "🤒"], ["Face with head-bandage", "🤕"], ["Nauseated", "🤢"],
    ["Vomiting", "🤮"], ["Sneezing face", "🤧"], ["Woozy", "🥴"], ["Dizzy face", "😵"], ["Disguised", "🥸"], ["Nerd", "🤓"], ["Confused face", "😕"], ["Diagonal mouth", "🫤"], ["Worried face", "😟"],
    ["Slightly frowning face", "🙁"], ["White frowning face", "☹️"], ["Face with open mouth", "😮"], ["Hushed face", "😯"], ["Astonished face", "😲"], ["Frowning open mouth", "😦"],
    ["Anguished face", "😧"], ["Fearful face", "😨"], ["Anxious sweat", "😰"], ["Sad but relieved", "😥"], ["Crying face", "😢"], ["Confounded face", "😖"], ["Persevering face", "😣"],
    ["Disappointed face", "😞"], ["Face with cold sweat", "😓"], ["Weary face", "😩"], ["Tired face", "😫"], ["Yawning face", "🥱"], ["Huffing", "😤"], ["Pouting face", "😡"], ["Angry face", "😠"],
    ["Swearing", "🤬"], ["Imp", "👿"], ["Skull and crossbones", "☠️"], ["Poop", "💩"], ["Japanese ogre", "👹"], ["Japanese goblin", "👺"], ["Extraterrestrial alien", "👽"], ["Alien monster", "👾"],
    ["Robot face", "🤖"], ["Grinning cat", "😺"], ["Grinning cat smiling eyes", "😸"], ["Cat tears of joy", "😹"], ["Cat heart eyes", "😻"], ["Cat wry smile", "😼"], ["Kissing cat", "😽"],
    ["Weary cat face", "🙀"], ["Crying cat face", "😿"], ["Pouting cat face", "😾"], ["See no evil", "🙈"], ["Hear no evil", "🙉"], ["Speak no evil", "🙊"],
  ]],
  [msg("Hype"), [
    ["Anger symbol", "💢"], ["Dizzy symbol", "💫"], ["Splashing sweat symbol", "💦"], ["Dash symbol", "💨"], ["Hole", "🕳️"], ["Speech balloon", "💬"], ["Right anger bubble", "🗯️"],
    ["Thought balloon", "💭"], ["Sleeping symbol", "💤"], ["White medium star", "⭐"], ["Glowing star", "🌟"], ["High voltage sign", "⚡"], ["Comet", "☄️"], ["Rainbow", "🌈"],
    ["Confetti ball", "🎊"], ["Balloon", "🎈"], ["Wrapped present", "🎁"], ["First place medal", "🥇"], ["Second place medal", "🥈"], ["Third place medal", "🥉"], ["Sports medal", "🏅"],
    ["Military medal", "🎖️"], ["Money with wings", "💸"], ["Dollar banknote", "💵"], ["Coin", "🪙"], ["Bullseye", "🎯"], ["Video game", "🎮"], ["Joystick", "🕹️"], ["Game die", "🎲"],
    ["Jigsaw puzzle piece", "🧩"], ["Slot machine", "🎰"], ["Cross mark button", "❎"], ["No entry", "⛔"], ["No entry sign", "🚫"], ["Exclamation", "❗"], ["Question", "❓"],
    ["Double exclamation", "‼️"], ["Exclamation question", "⁉️"], ["Squared ok", "🆗"], ["Squared cool", "🆒"], ["Squared new", "🆕"], ["Squared free", "🆓"], ["Top", "🔝"], ["Loudspeaker", "📢"],
    ["Cheering megaphone", "📣"], ["Bell", "🔔"], ["Bell off", "🔕"], ["Chequered flag", "🏁"], ["Red flag", "🚩"], ["Waving white flag", "🏳️"], ["Pirate flag", "🏴‍☠️"], ["18+", "🔞"],
    ["SOS", "🆘"], ["Large red circle", "🔴"], ["Large orange circle", "🟠"], ["Large yellow circle", "🟡"], ["Large green circle", "🟢"], ["Large blue circle", "🔵"],
    ["Large purple circle", "🟣"], ["Medium black circle", "⚫"], ["Medium white circle", "⚪"], ["Heavy plus sign", "➕"], ["Heavy minus sign", "➖"], ["Multiply", "✖️"],
    ["Heavy division sign", "➗"], ["Permanent paper sign", "♾️"], ["Dollar sign", "💲"], ["Trade mark sign", "™️"],
  ]],
  [msg("People"), [
    ["Handshake", "🤝"], ["Heart hands", "🫶"], ["Waving hand sign", "👋"], ["Raised back of hand", "🤚"], ["Raised hand", "✋"], ["Vulcan salute", "🖖"], ["Ok hand sign", "👌"],
    ["Pinched fingers", "🤌"], ["Pinching hand", "🤏"], ["Victory hand", "✌️"], ["Crossed fingers", "🤞"], ["Finger heart", "🫰"], ["I love you hand sign", "🤟"], ["Sign of the horns", "🤘"],
    ["Call me hand", "🤙"], ["Pointing left", "👈"], ["Pointing right", "👉"], ["Pointing up", "👆"], ["Pointing down", "👇"], ["Index up", "☝️"], ["Pointing at you", "🫵"], ["Raised fist", "✊"],
    ["Fisted hand sign", "👊"], ["Left-facing fist", "🤛"], ["Right-facing fist", "🤜"], ["Open hands sign", "👐"], ["Palms up together", "🤲"], ["Writing hand", "✍️"], ["Nail polish", "💅"],
    ["Mechanical arm", "🦾"], ["Brain", "🧠"], ["Anatomical heart", "🫀"], ["Eye", "👁️"], ["Tongue", "👅"], ["Mouth", "👄"], ["Biting lip", "🫦"], ["Facepalm", "🤦"], ["Shrug", "🤷"],
    ["Raising hand", "🙋"], ["No gesture", "🙅"], ["OK gesture", "🙆"], ["Bowing", "🙇"], ["Tipping hand", "💁"], ["Deaf person", "🧏"], ["Pouting person", "🙎"], ["Person frowning", "🙍"],
    ["Runner", "🏃"], ["Pedestrian", "🚶"], ["Kneeling person", "🧎"], ["Man dancing", "🕺"], ["Dancer", "💃"], ["Meditating", "🧘"], ["Weight lifter", "🏋️"], ["Person doing cartwheel", "🤸"],
    ["Fencer", "🤺"], ["Ninja", "🥷"], ["Superhero", "🦸"], ["Supervillain", "🦹"], ["Mage", "🧙"], ["Vampire", "🧛"], ["Zombie", "🧟"], ["Genie", "🧞"], ["Merperson", "🧜"], ["Fairy", "🧚"],
    ["Speaking head", "🗣️"], ["Bust in silhouette", "👤"], ["Busts in silhouette", "👥"], ["Hug", "🫂"], ["Baby", "👶"], ["Older adult", "🧓"], ["Baby angel", "👼"], ["Father christmas", "🎅"],
  ]],
  [msg("Hearts"), [
    ["Heart on fire", "❤️‍🔥"], ["Mending heart", "❤️‍🩹"], ["Orange heart", "🧡"], ["Yellow heart", "💛"], ["Green heart", "💚"], ["Blue heart", "💙"], ["Light blue heart", "🩵"],
    ["Purple heart", "💜"], ["Brown heart", "🤎"], ["Black heart", "🖤"], ["Grey heart", "🩶"], ["White heart", "🤍"], ["Pink heart", "🩷"], ["Two hearts", "💕"], ["Revolving hearts", "💞"],
    ["Beating heart", "💓"], ["Growing heart", "💗"], ["Sparkling heart", "💖"], ["Heart with arrow", "💘"], ["Heart with ribbon", "💝"], ["Heart decoration", "💟"], ["Heart exclamation", "❣️"],
    ["Love letter", "💌"], ["Kiss mark", "💋"],
  ]],
  [msg("Things"), [
    ["Musical note", "🎵"], ["Multiple musical notes", "🎶"], ["Microphone", "🎤"], ["Headphone", "🎧"], ["Guitar", "🎸"], ["Drum with drumsticks", "🥁"], ["Trumpet", "🎺"], ["Saxophone", "🎷"],
    ["Musical keyboard", "🎹"], ["Violin", "🎻"], ["Clapper board", "🎬"], ["Camera with flash", "📸"], ["Video camera", "📹"], ["Movie camera", "🎥"], ["Television", "📺"], ["Mobile phone", "📱"],
    ["Personal computer", "💻"], ["Keyboard", "⌨️"], ["Three button mouse", "🖱️"], ["Desktop computer", "🖥️"], ["Studio microphone", "🎙️"], ["Radio", "📻"], ["Alarm clock", "⏰"],
    ["Hourglass flowing", "⏳"], ["Hourglass", "⌛"], ["Stopwatch", "⏱️"], ["Lock", "🔒"], ["Open lock", "🔓"], ["Key", "🔑"], ["Old key", "🗝️"], ["Electric light bulb", "💡"],
    ["Electric torch", "🔦"], ["Candle", "🕯️"], ["Firecracker", "🧨"], ["Axe", "🪓"], ["Hocho", "🔪"], ["Dagger knife", "🗡️"], ["Crossed swords", "⚔️"], ["Shield", "🛡️"], ["Bow and arrow", "🏹"],
    ["Pistol", "🔫"], ["Boomerang", "🪃"], ["Hammer", "🔨"], ["Carpentry saw", "🪚"], ["Wrench", "🔧"], ["Gear", "⚙️"], ["Magnet", "🧲"], ["Pill", "💊"], ["Syringe", "💉"], ["Drop of blood", "🩸"],
    ["Test tube", "🧪"], ["Dna double helix", "🧬"], ["Microscope", "🔬"], ["Telescope", "🔭"], ["Coffin", "⚰️"], ["Headstone", "🪦"], ["Moai", "🗿"], ["Crystal ball", "🔮"], ["Nazar amulet", "🧿"],
    ["Magic wand", "🪄"], ["Top hat", "🎩"], ["Eyeglasses", "👓"], ["Dark sunglasses", "🕶️"], ["Goggles", "🥽"], ["Athletic shoe", "👟"], ["High-heeled shoe", "👠"], ["Billed cap", "🧢"],
    ["School satchel", "🎒"], ["Briefcase", "💼"], ["Package", "📦"], ["Books", "📚"], ["Memo", "📝"], ["Pencil", "✏️"], ["Pushpin", "📌"], ["Paperclip", "📎"], ["Black scissors", "✂️"],
    ["Wastebasket", "🗑️"], ["Roll of paper", "🧻"], ["Chair", "🪑"], ["Toilet", "🚽"], ["Bathtub", "🛁"], ["Bar of soap", "🧼"], ["Toothbrush", "🪥"], ["Teddy bear", "🧸"], ["Pinata", "🪅"],
    ["Mirror ball", "🪩"], ["Performing arts", "🎭"], ["Artist palette", "🎨"], ["Ball of yarn", "🧶"], ["Kite", "🪁"], ["Skateboard", "🛹"], ["Roller skate", "🛼"], ["Soccer ball", "⚽"],
    ["Basketball and hoop", "🏀"], ["American football", "🏈"], ["Baseball", "⚾"], ["Tennis", "🎾"], ["Volleyball", "🏐"], ["Ping pong", "🏓"], ["Boxing glove", "🥊"], ["Goal net", "🥅"],
    ["Flag in hole", "⛳"], ["Bowling", "🎳"], ["Automobile", "🚗"], ["Racing car", "🏎️"], ["Police car", "🚓"], ["Ambulance", "🚑"], ["Fire engine", "🚒"], ["Taxi", "🚕"], ["Bus", "🚌"],
    ["Bicycle", "🚲"], ["Motor scooter", "🛵"], ["Racing motorcycle", "🏍️"], ["Airplane", "✈️"], ["Flying saucer", "🛸"], ["Helicopter", "🚁"], ["Sailboat", "⛵"], ["Ship", "🚢"],
    ["Steam locomotive", "🚂"], ["Anchor", "⚓"], ["World map", "🗺️"], ["House building", "🏠"], ["European castle", "🏰"], ["Stadium", "🏟️"], ["Tent", "⛺"], ["Volcano", "🌋"],
    ["Mount fuji", "🗻"], ["Desert island", "🏝️"], ["Ferris wheel", "🎡"], ["Roller coaster", "🎢"],
  ]],
  [msg("Food"), [
    ["Popcorn", "🍿"], ["Slice of pizza", "🍕"], ["Hamburger", "🍔"], ["French fries", "🍟"], ["Hot dog", "🌭"], ["Taco", "🌮"], ["Burrito", "🌯"], ["Sandwich", "🥪"], ["Doughnut", "🍩"],
    ["Cookie", "🍪"], ["Birthday cake", "🎂"], ["Shortcake", "🍰"], ["Cupcake", "🧁"], ["Pie", "🥧"], ["Chocolate bar", "🍫"], ["Candy", "🍬"], ["Lollipop", "🍭"], ["Custard", "🍮"],
    ["Soft ice cream", "🍦"], ["Ice cream", "🍨"], ["Shaved ice", "🍧"], ["Watermelon", "🍉"], ["Lemon", "🍋"], ["Banana", "🍌"], ["Pineapple", "🍍"], ["Mango", "🥭"], ["Red apple", "🍎"],
    ["Green apple", "🍏"], ["Pear", "🍐"], ["Tangerine", "🍊"], ["Strawberry", "🍓"], ["Blueberries", "🫐"], ["Grapes", "🍇"], ["Cherries", "🍒"], ["Peach", "🍑"], ["Aubergine", "🍆"],
    ["Avocado", "🥑"], ["Coconut", "🥥"], ["Kiwifruit", "🥝"], ["Tomato", "🍅"], ["Hot pepper", "🌶️"], ["Ear of maize", "🌽"], ["Carrot", "🥕"], ["Broccoli", "🥦"], ["Potato", "🥔"],
    ["Garlic", "🧄"], ["Onion", "🧅"], ["Mushroom", "🍄"], ["Peanuts", "🥜"], ["Bread", "🍞"], ["Croissant", "🥐"], ["Baguette bread", "🥖"], ["Pretzel", "🥨"], ["Bagel", "🥯"], ["Pancakes", "🥞"],
    ["Waffle", "🧇"], ["Cheese wedge", "🧀"], ["Egg", "🥚"], ["Cooking", "🍳"], ["Bacon", "🥓"], ["Poultry leg", "🍗"], ["Meat on bone", "🍖"], ["Cut of meat", "🥩"], ["Fried shrimp", "🍤"],
    ["Steaming bowl", "🍜"], ["Spaghetti", "🍝"], ["Pot of food", "🍲"], ["Curry and rice", "🍛"], ["Sushi", "🍣"], ["Bento box", "🍱"], ["Dumpling", "🥟"], ["Rice ball", "🍙"],
    ["Cooked rice", "🍚"], ["Green salad", "🥗"], ["Salt shaker", "🧂"], ["Canned food", "🥫"], ["Hot beverage", "☕"], ["Teacup without handle", "🍵"], ["Beverage box", "🧃"],
    ["Cup with straw", "🥤"], ["Bubble tea", "🧋"], ["Sake bottle and cup", "🍶"], ["Beer mug", "🍺"], ["Clinking beer mugs", "🍻"], ["Clinking glasses", "🥂"], ["Wine glass", "🍷"],
    ["Tumbler glass", "🥃"], ["Cocktail glass", "🍸"], ["Tropical drink", "🍹"], ["Champagne", "🍾"], ["Ice cube", "🧊"], ["Glass of milk", "🥛"], ["Baby bottle", "🍼"],
  ]],
  [msg("Nature"), [
    ["Dog face", "🐶"], ["Cat face", "🐱"], ["Mouse face", "🐭"], ["Hamster face", "🐹"], ["Rabbit face", "🐰"], ["Fox face", "🦊"], ["Bear face", "🐻"], ["Panda face", "🐼"],
    ["Polar bear", "🐻‍❄️"], ["Koala", "🐨"], ["Tiger face", "🐯"], ["Lion face", "🦁"], ["Cow face", "🐮"], ["Pig face", "🐷"], ["Frog face", "🐸"], ["Monkey face", "🐵"], ["Chicken", "🐔"],
    ["Penguin", "🐧"], ["Bird", "🐦"], ["Baby chick", "🐤"], ["Duck", "🦆"], ["Eagle", "🦅"], ["Owl", "🦉"], ["Bat", "🦇"], ["Wolf face", "🐺"], ["Boar", "🐗"], ["Horse face", "🐴"],
    ["Unicorn face", "🦄"], ["Honeybee", "🐝"], ["Bug", "🐛"], ["Butterfly", "🦋"], ["Snail", "🐌"], ["Lady beetle", "🐞"], ["Ant", "🐜"], ["Beetle", "🪲"], ["Spider", "🕷️"], ["Scorpion", "🦂"],
    ["Turtle", "🐢"], ["Snake", "🐍"], ["Lizard", "🦎"], ["T-rex", "🦖"], ["Sauropod", "🦕"], ["Octopus", "🐙"], ["Squid", "🦑"], ["Shrimp", "🦐"], ["Lobster", "🦞"], ["Crab", "🦀"],
    ["Blowfish", "🐡"], ["Tropical fish", "🐠"], ["Fish", "🐟"], ["Dolphin", "🐬"], ["Spouting whale", "🐳"], ["Whale", "🐋"], ["Shark", "🦈"], ["Seal", "🦭"], ["Crocodile", "🐊"], ["Tiger", "🐅"],
    ["Leopard", "🐆"], ["Zebra face", "🦓"], ["Elephant", "🐘"], ["Hippopotamus", "🦛"], ["Rhinoceros", "🦏"], ["Gorilla", "🦍"], ["Orangutan", "🦧"], ["Dromedary camel", "🐪"],
    ["Giraffe face", "🦒"], ["Kangaroo", "🦘"], ["Bison", "🦬"], ["Water buffalo", "🐃"], ["Ox", "🐂"], ["Cow", "🐄"], ["Horse", "🐎"], ["Pig", "🐖"], ["Ram", "🐏"], ["Sheep", "🐑"], ["Llama", "🦙"],
    ["Deer", "🦌"], ["Dog", "🐕"], ["Poodle", "🐩"], ["Cat", "🐈"], ["Black cat", "🐈‍⬛"], ["Rooster", "🐓"], ["Turkey", "🦃"], ["Dodo", "🦤"], ["Peacock", "🦚"], ["Parrot", "🦜"], ["Swan", "🦢"],
    ["Flamingo", "🦩"], ["Dove of peace", "🕊️"], ["Rabbit", "🐇"], ["Raccoon", "🦝"], ["Skunk", "🦨"], ["Badger", "🦡"], ["Beaver", "🦫"], ["Otter", "🦦"], ["Sloth", "🦥"], ["Mouse", "🐁"],
    ["Rat", "🐀"], ["Chipmunk", "🐿️"], ["Hedgehog", "🦔"], ["Paw prints", "🐾"], ["Dragon", "🐉"], ["Dragon face", "🐲"], ["Microbe", "🦠"], ["Cactus", "🌵"], ["Christmas tree", "🎄"],
    ["Evergreen tree", "🌲"], ["Deciduous tree", "🌳"], ["Palm tree", "🌴"], ["Wood", "🪵"], ["Seedling", "🌱"], ["Herb", "🌿"], ["Shamrock", "☘️"], ["Four leaf clover", "🍀"], ["Maple leaf", "🍁"],
    ["Fallen leaf", "🍂"], ["Leaves in wind", "🍃"], ["Potted plant", "🪴"], ["Cherry blossom", "🌸"], ["Rose", "🌹"], ["Hibiscus", "🌺"], ["Sunflower", "🌻"], ["Blossom", "🌼"], ["Tulip", "🌷"],
    ["Wilted flower", "🥀"], ["Bouquet", "💐"], ["Earth Europe Africa", "🌍"], ["Earth Americas", "🌎"], ["Earth Asia Australia", "🌏"], ["Full moon symbol", "🌕"], ["New moon symbol", "🌑"],
    ["New moon with face", "🌚"], ["Full moon with face", "🌝"], ["Sun with face", "🌞"], ["Crescent moon", "🌙"], ["Ringed planet", "🪐"], ["Black sun with rays", "☀️"],
    ["Sun behind cloud", "⛅"], ["Cloud with rain", "🌧️"], ["Thunder cloud and rain", "⛈️"], ["Cloud with lightning", "🌩️"], ["Cloud with tornado", "🌪️"], ["Fog", "🌫️"], ["Snowflake", "❄️"],
    ["Snowman", "☃️"], ["Snowman without snow", "⛄"], ["Water wave", "🌊"], ["Droplet", "💧"],
  ]],
];
const fileName = (path: string) => decodeURIComponent(path.split("/").pop()!.replace(/\.webp$/, ""));

function characters(game: GameId): LibraryPicture[] {
  return Object.entries(CHARACTERS)
    .filter(([path]) => path.split("/").at(-2) === game)
    .map(([path, url]) => ({ file: fileName(path), url, thumb: TILES[path.replace(/[^/]+$/, "tiles/$&")] }))
    .sort((a, b) => a.file.localeCompare(b.file))
    .map(({ file, url, thumb }) => ({ id: `${game}/${file}`, name: NAMES[file] ?? file, url, thumb, headAt: HEAD_AT[`${game}/${file}`] ?? 0 }));
}

const reactionShelf = (): LibraryPicture[] =>
  REACTIONS.flatMap(([group, pictures]) =>
    pictures.map(([words, emoji]) => ({ id: `reactions/${words}`, name: emoji, url: appleEmojiUrl(emoji), thumb: appleEmojiUrl(emoji, 64), emoji, words, group })),
  );

export const GAME_SHELVES: (PictureShelf & { id: GameId })[] = GAMES.map((game) => ({ ...game, labelled: true, pictures: characters(game.id) }));

export const PICTURE_SHELVES: PictureShelf[] = [
  { id: "reactions", label: msg("Reactions"), games: [], labelled: false, pictures: reactionShelf() },
  ...GAME_SHELVES,
];

/** Fills a square tile with a character's head and shoulders, however tall the whole picture is. */
export const headShot = (picture: LibraryPicture) => ({ "object-fit": "cover", "object-position": `50% ${picture.headAt ?? 0}%` }) as const;

/** The name as people type it, without its marks: "kaisa" for Kai'Sa, "dva" for D.Va. */
export const typedName = (picture: LibraryPicture): string => picture.id.split("/")[1]!.toLowerCase().replace(/[^a-z0-9]/g, "");

/** The shelf of the game the stream was in, if there's one; else the reactions. */
export const shelfFor = (game: string | null | undefined): PictureShelf =>
  PICTURE_SHELVES.find((entry) => entry.games.includes(game?.trim().toLowerCase() ?? "")) ?? PICTURE_SHELVES[0]!;

/** Pictures with a word in their name, or a reaction's English words or emoji, that starts with `search`, ignoring case and accents. */
export function searchShelf(pictures: LibraryPicture[], search: string): LibraryPicture[] {
  const plain = (text: string) => ` ${text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().replace(/[\s/&.:'’-]+/g, " ").trim()}`;
  const wanted = plain(search);
  return wanted.trim() ? pictures.filter((picture) => plain(`${picture.name} ${picture.words ?? ""} ${typedName(picture)}`).includes(wanted)) : pictures;
}
