// What ElevenLabs is told to listen for in a video of a game: every name in it, and the slang it gets wrong, such as "raise"
// for Raze or "banked" for ganked. Names are spelled the game's own way; items and places are the short form people say.
// Everyday words it hears right anyway stay out: tried on real streams, a hundred of them made it miss others.

const list = (words) => words.split(",").map((word) => word.trim());

const MOBA = "gank, ganked, ganking, ganks, jungler, ult, ulted, ulting, inting, inted, diffed, smurf, smurfing, tilted, split push, tower dive, top lane, mid lane, bot lane, laner";
const SHOOTER = "clutch, ace, eco, one tap, whiffed, whiffing, headshot, wallbang, prefire, peek, lurk, smurf, smurfing, tilted, diffed";

/** `name` as a category, a title or a recording's file name writes it: "VALORANT 2026.12.23 - 14.02.11.mp4". */
const GAMES = [
  {
    name: /valorant/i,
    words: list(`Jett, Raze, Cypher, Reyna, Sova, Omen, Vyse, Iso, Clove, Yoru, KAY/O, Killjoy, Gekko, Tejo, Waylay, Veto, Skye, Fade, Neon, Astra, Harbor, Breach, Chamber, Sage, Viper, Brimstone, Phoenix, Deadlock, Miks, Hush,
      ult, ulted, spike, molly, satchel, insta-lock, anti-eco, force buy,
      Vandal, Phantom, Operator, Sheriff, Spectre, Bulldog, Guardian, Odin, Ares, Judge, Bucky, Outlaw, Marshal, Warden, Bandit, Stinger, Frenzy, Shorty,
      Ascent, Bind, Haven, Split, Icebox, Breeze, Fracture, Pearl, Lotus, Sunset, Abyss, Corrode, Summit,
      Radiant, Immortal, Ascendant, RR, ${SHOOTER}`),
  },
  {
    name: /league\W*of\W*legends/i,
    words: list(`${MOBA},
      Aatrox, Ahri, Akali, Akshan, Alistar, Ambessa, Amumu, Anivia, Annie, Aphelios, Ashe, Aurelion Sol, Aurora, Azir, Bard, Bel'Veth, Blitzcrank, Brand, Braum, Briar, Caitlyn, Camille, Cassiopeia, Cho'Gath, Corki, Darius, Diana, Draven, Dr. Mundo, Mundo, Ekko, Elise, Evelynn, Ezreal, Fiddlesticks, Fiora, Fizz, Galio, Gangplank, Garen, Gnar, Gragas, Graves, Gwen, Hecarim, Heimerdinger, Hwei, Illaoi, Irelia, Ivern, Janna, Jarvan, Jax, Jayce, Jhin, Jinx, Kai'Sa, Kalista, Karma, Karthus, Kassadin, Katarina, Kayle, Kayn, Kennen, Kha'Zix, Kindred, Kled, Kog'Maw, K'Sante, LeBlanc, Lee Sin, Leona, Lillia, Lissandra, Locke, Lucian, Lulu, Lux, Malphite, Malzahar, Maokai, Master Yi, Mel, Milio, Miss Fortune, Wukong, Mordekaiser, Morgana, Naafiri, Nami, Nasus, Nautilus, Neeko, Nidalee, Nilah, Nocturne, Nunu, Olaf, Orianna, Ornn, Pantheon, Poppy, Pyke, Qiyana, Quinn, Rakan, Rammus, Rek'Sai, Rell, Renata Glasc, Renekton, Rengar, Riven, Rumble, Ryze, Samira, Sejuani, Senna, Seraphine, Sett, Shaco, Shen, Shyvana, Singed, Sion, Sivir, Skarner, Smolder, Sona, Soraka, Swain, Sylas, Syndra, Tahm Kench, Taliyah, Talon, Taric, Teemo, Thresh, Tristana, Trundle, Tryndamere, Twisted Fate, Twitch, Udyr, Urgot, Varus, Vayne, Veigar, Vel'Koz, Vex, Vi, Viego, Viktor, Vladimir, Volibear, Warwick, Xayah, Xerath, Xin Zhao, Yasuo, Yone, Yorick, Yunara, Yuumi, Zaahen, Zac, Zed, Zeri, Ziggs, Zilean, Zoe, Zyra,
      Smite, Baron, Rift Herald, Void Grubs, Scuttle, Gromp, Krugs, Nexus, inhibitor, Summoner's Rift, ARAM, ADC,
      Zhonya's, Rabadon's, Bork, Sterak's, Heartsteel, Warmog's, Randuin's, Banshee's, Luden's, Liandry's, Rylai's, Nashor's Tooth, Guinsoo's, Runaan's, Statikk Shiv, Youmuu's, Shojin, Jak'Sho, Challenger, Grandmaster`),
  },
  {
    name: /\bdota/i,
    words: list(`${MOBA},
      Abaddon, Alchemist, Ancient Apparition, Anti-Mage, Arc Warden, Axe, Bane, Batrider, Beastmaster, Bex & Bogg, Bloodseeker, Bounty Hunter, Brewmaster, Bristleback, Broodmother, Centaur Warrunner, Chaos Knight, Chen, Clinkz, Clockwerk, Crystal Maiden, Dark Seer, Dark Willow, Dawnbreaker, Dazzle, Death Prophet, Disruptor, Doom, Dragon Knight, Drow Ranger, Earth Spirit, Earthshaker, Elder Titan, Ember Spirit, Enchantress, Enigma, Faceless Void, Grimstroke, Gyrocopter, Hoodwink, Huskar, Invoker, Io, Jakiro, Juggernaut, Keeper of the Light, Kez, Kunkka, Largo, Legion Commander, Leshrac, Lich, Lifestealer, Lina, Lion, Lone Druid, Luna, Lycan, Magnus, Marci, Mars, Medusa, Meepo, Mirana, Monkey King, Morphling, Muerta, Naga Siren, Nature's Prophet, Necrophos, Night Stalker, Nyx Assassin, Ogre Magi, Omniknight, Oracle, Outworld Destroyer, Pangolier, Phantom Assassin, Phantom Lancer, Phoenix, Primal Beast, Puck, Pudge, Pugna, Queen of Pain, Razor, Riki, Ringmaster, Rubick, Sand King, Shadow Demon, Shadow Fiend, Shadow Shaman, Silencer, Skywrath Mage, Slardar, Slark, Snapfire, Sniper, Spectre, Spirit Breaker, Storm Spirit, Sven, Techies, Templar Assassin, Terrorblade, Tidehunter, Timbersaw, Tinker, Tiny, Treant Protector, Troll Warlord, Tusk, Underlord, Undying, Ursa, Vengeful Spirit, Venomancer, Viper, Visage, Void Spirit, Warlock, Weaver, Windranger, Winter Wyvern, Witch Doctor, Wraith King, Zeus,
      Roshan, Rosh, Aegis, Radiant, Dire, creeps, buyback, smoke gank,
      BKB, Blink Dagger, Aghanim's, Aghs, Manta, Desolator, Daedalus, Skadi, Mjollnir, Eul's, Linken's, Shiva's, Midas, Mekansm, Armlet, Dagon, Gleipnir, Sange, Yasha, Kaya, MMR`),
  },
  {
    name: /\bdeadlock\b/i,
    words: list(`${MOBA},
      Infernus, Seven, Vindicta, Lady Geist, Abrams, Wraith, McGinnis, Paradox, Dynamo, Kelvin, Haze, Holliday, Bebop, Calico, Grey Talon, Mo & Krill, Shiv, Ivy, Warden, Yamato, Lash, Viscous, Pocket, Mirage, Vyper, Sinclair, Mina, Drifter, Venator, Victor, Paige, The Doorman, Billy, Graves, Apollo, Deadman Danny, Rem, Silver, Celeste, Rat King, Solomon, Violet, Nurse Harrow, Baba,
      souls, urn, Mid Boss, Rejuvenator, Patron, Walker, zipline, parry, Metal Skin, Warp Stone, Echo Shard`),
  },
  {
    name: /counter\W*strike|\bcs\W?(2|go)\b/i,
    words: list(`AWP, AWPer, AWPing, Deagle, Desert Eagle, AK, AK-47, M4, M4A4, M4A1-S, USP-S, Glock, Galil, FAMAS, AUG, SG 553, Scout, MAC-10, MP9, MP7, MP5, UMP, P90, PP-Bizon, Bizon, Negev, Nova, XM1014, MAG-7, Tec-9, Five-SeveN, P250, CZ75, Dualies, Zeus, molly, Molotov, incendiary, flashbang, HE grenade, decoy, Kevlar,
      Mirage, Inferno, Nuke, Ancient, Anubis, Dust 2, Overpass, Train, Vertigo, Cache, Cobblestone, Office, Italy,
      bomb site, defuse, ninja defuse, banana, catwalk, CT, anti-eco, force buy, Faceit, HLTV, counter-strafe,
      Karambit, Bayonet, Falchion, Doppler, Asiimov, StatTrak, ${SHOOTER}`),
  },
  {
    name: /overwatch/i,
    words: list(`Ana, Anran, Ashe, Baptiste, Bap, Bastion, Brigitte, Brig, Cassidy, D.Mon, Doctrine, Domina, Doomfist, D.Va, Echo, Emre, Freja, Genji, Hanzo, Hazard, Hudson, Illari, Jetpack Cat, Junker Queen, Junkrat, Juno, Kiriko, Kiri, Lifeweaver, Lúcio, Mauga, Mei, Mercy, Mizuki, Moira, Orisa, Pharah, Ramattra, Ram, Reaper, Reinhardt, Rein, Roadhog, Hog, Shion, Sierra, Sigma, Sojourn, Soldier, Sombra, Symmetra, Sym, Torbjörn, Torb, Tracer, Vendetta, Venture, Widowmaker, Widow, Winston, Wrecking Ball, Wuyang, Zarya, Zenyatta, Zen,
      ult, ulted, nano, nanoblade, Dragonblade, Graviton Surge, Grav, Earthshatter, Pulse Bomb, Kitsune Rush, Suzu, anti-nade, Rip-Tire,
      King's Row, Eichenwalde, Hanamura, Hollywood, Numbani, Dorado, Junkertown, Rialto, Route 66, Havana, Circuit Royal, Shambali, Watchpoint Gibraltar, Blizzard World, Midtown, Paraíso, Ilios, Lijiang Tower, Nepal, Oasis, Busan, Samoa, Antarctic Peninsula, Colosseo, Esperança, New Queen Street, Runasapi, Suravasa, New Junk City, Aatlis, Hanaoka,
      ${SHOOTER}`),
  },
  {
    name: /marvel\W*rivals/i,
    words: list(`Adam Warlock, Angela, Black Cat, Black Panther, Black Widow, Blade, Bruce Banner, Hulk, Captain America, Cloak & Dagger, Cyclops, Daredevil, Deadpool, Devil Dinosaur, Doctor Doom, Doctor Strange, Dracula, Elsa Bloodstone, Emma Frost, Gambit, Gorr, Groot, Hawkeye, Hela, Human Torch, Invisible Woman, Sue Storm, Iron Fist, Iron Man, Jeff, Jeff the Land Shark, Jubilee, Loki, Luna Snow, Luna, Magik, Magneto, Mantis, Mister Fantastic, Moon Knight, Namor, Nightcrawler, Peni Parker, Peni, Phoenix, Psylocke, Rocket Raccoon, Rogue, Scarlet Witch, Wanda, Spider-Man, Squirrel Girl, Star-Lord, Storm, The Hood, The Punisher, The Thing, Thor, Ultron, Venom, White Fox, Winter Soldier, Bucky, Wolverine, Galacta,
      ult, ulted, team-up, triple support, Vanguard, Duelist, Strategist, Klyntar, Yggsgard, Tokyo 2099, Wakanda, Krakoa, K'un-Lun,
      Celestial, Eternity, One Above All, ${SHOOTER}`),
  },
  {
    name: /apex\W*legends/i,
    words: list(`Alter, Ash, Axle, Ballistic, Bangalore, Bloodhound, Catalyst, Caustic, Conduit, Crypto, Fuse, Gibraltar, Gibby, Horizon, Lifeline, Loba, Mad Maggie, Maggie, Mirage, Newcastle, Octane, Pathfinder, Rampart, Revenant, Rev, Seer, Sparrow, Valkyrie, Valk, Vantage, Wattson, Wraith,
      R-99, R-301, Kraber, Peacekeeper, PK, Wingman, Mastiff, Nemesis, Flatline, Hemlok, HAVOC, Mozambique, EVA-8, Alternator, Volt, C.A.R. SMG, Prowler, Devotion, L-STAR, Spitfire, Rampage, 30-30 Repeater, Bocek, Bocek Bow, Triple Take, G7 Scout, Longbow, Charge Rifle, Sentinel, P2020, RE-45, Sheila, Arc Star, thermite,
      Kings Canyon, World's Edge, Olympus, Storm Point, Broken Moon, E-District, Fragment, Skull Town,
      third party, third partied, thirsted, thirsting, tap strafe, superglide, ALGS,
      Predator, Pred, ${SHOOTER}`),
  },
  {
    name: /fortnite/i,
    words: list(`Victory Royale, Zero Build, Battle Bus, Fortnite OG, cranked, cranking 90s, box fight, piece control, mats, tarping, pickaxe, third partied, bot lobby, sweats, sweaty, griddy,
      Tilted Towers, Pleasant Park, Retail Row, Salty Springs, Greasy Grove, Lazy Lake, Dusty Depot, Loot Lake, Fatal Fields, Moisty Mire, Risky Reels, Paradise Palms, Mega City,
      pump shotgun, tac shotgun, SCAR, shockwave, chug jug, slurp, minis, big pot, port-a-fort, Boogie Bomb,
      V-Bucks, Peely, Jonesy, Fishstick, Midas, Renegade Raider, Skull Trooper, FNCS, Cash Cup, ${SHOOTER}`),
  },
  {
    name: /call\W*of\W*duty|warzone|black\W*ops|modern\W*warfare/i,
    words: list(`Warzone, Verdansk, Rebirth Island, Rebirth, Resurgence, Fortune's Keep, Caldera, Al Mazrah, Urzikstan, Vondel, Ashika Island, Haven's Hollow, Gulag, loadout, buy station, plates, UAV, killstreak, scorestreak, nuke, squad wipe, bot lobby, third partied,
      sweaty, sweats, slide cancel, omnimovement, quickscope, no-scope, trickshot, headglitch, drop shot, hipfire, TTK, SBMM,
      Nuketown, Rust, Shipment, Shoot House, Terminal, Hijacked, Raid, Firing Range, Kill Block, Hardpoint, Search and Destroy, S&D, Domination, Kill Confirmed, Team Deathmatch, Gunfight, Pack-a-Punch, Juggernog, Ray Gun,
      MP5, M4, AK-47, Kar98k, SPR, HDR, Kilo, Grau, MP7, M13, FAMAS, SMG, LMG, Claymore, Semtex,
      Captain Price, Iridescent, ${SHOOTER}`),
  },
  {
    name: /rainbow\W*six|\br6\b/i,
    words: list(`Ace, Alibi, Amaru, Aruni, Ash, Azami, Bandit, Blackbeard, Blitz, Brava, Buck, Capitão, Castle, Caveira, Cav, Clash, Deimos, Denari, Doc, Dokkaebi, Echo, Ela, Fenrir, Finka, Flores, Frost, Fuze, Glaz, Goyo, Gridlock, Grim, Hibana, IQ, Iana, Jackal, Jäger, Kaid, Kali, Kapkan, Lesion, Lion, Maestro, Maverick, Melusi, Mira, Montagne, Monty, Mozzie, Mute, Nomad, Noor, Nøkk, Oryx, Osa, Pulse, Ram, Rauora, Rook, Sens, Sentry, Skopós, Sledge, Smoke, Solid Snake, Solis, Striker, Tachanka, Thatcher, Thermite, Thorn, Thunderbird, Tubarão, Twitch, Valkyrie, Valk, Vigil, Wamai, Warden, Ying, Zero, Zofia,
      defuser, hard breach, spawn peek, spawn peeking, runout, C4, nitro cell, Claymore, Black Ice,
      Bank, Border, Chalet, Clubhouse, Coastline, Consulate, Kafe, Kafe Dostoyevsky, Kanal, Oregon, Outback, Skyscraper, Theme Park, Villa, Nighthaven Labs, Lair, Emerald Plains, Favela, Fortress, Hereford, House,
      ${SHOOTER}`),
  },
  {
    name: /rocket\W*league/i,
    words: list(`flip reset, ceiling shot, air dribble, musty, musty flick, breezi flick, double tap, demo, demoed, kickoff, speedflip, half flip, wavedash, aerial, kuxir pinch, redirect, backboard, 50-50, ball chasing, whiffed, diffed, smurf, smurfing, tilted,
      Octane, Fennec, Dominus, Breakout, Merc, Batmobile, Psyonix, RLCS, Rumble, Hoops, Snow Day, Dropshot, Heatseeker, Grand Champ, SSL, Supersonic Legend, MMR`),
  },
];

/** The words of the first game `about` names, a list of what the video says it is; none when it names no game here. */
export function gameWords(about) {
  for (const said of about) {
    const game = typeof said === "string" && GAMES.find(({ name }) => name.test(said));
    if (game) return game.words;
  }
  return [];
}
