# Empyre: game plan

Empyre is a 3D social war game that runs in the browser. You live on small round planets with up to 50 people. You chat, flirt, build and trade. You also join a gang, pick up a gun, and fight to paint the galaxy in your colours.

**The hook:** the planet is the weapon. Its gravity, sun, weather and seas change how people fight and hang out, and they keep changing as day turns to night.

All balance numbers here are starting points. We tune them once people play.

> **Where we are:** phases 0 to 2 are built as version 1, plus all 12 Mixer dials, shareable planets and all six guns from phase 3 and beyond. What version 1 still has to prove is in [section 16](#16-build-order). Parts that aren't built yet are marked *later*.

## 1. The rules we don't break

1. **50 people per planet, never more.**
2. **Rank is earned, never bought.** Money buys looks. It never buys damage, rank or power over another player.
3. **Your home is safe.** Nobody can take or wreck a planet you own personally.
4. **The server decides every hit.** Browser code can be edited by cheaters, so we never trust it.
5. **It runs on a mid-range phone.** If a feature breaks that, we cut the feature.

## 2. What we take from Galaxy

We borrow the mechanics. All names, art and text are our own.

| Galaxy | Empyre |
|---|---|
| Planets as chat rooms | Round 3D planets you can run all the way around |
| Fly to a person | Teleport: you break into shards, streak over the planet as light, and reassemble beside them |
| Actions such as a kiss or hug | Animated two-person actions, plus slap, dance, salute and challenge to a duel |
| Buying a planet | Everyone gets a free moonlet, and bigger planets are earned |
| Wardens and allow/block lists | The same, plus a log of every kick |
| Authority stars | **Reign**, a rank everyone can see on you |
| Jail planet | **The Pit**, a prison you can play and break out of |
| Clans with a base | Gangs with an HQ planet, territory and wars |
| Game planets | Deathmatch, Nightfall, Mafia, Gold Rush, races, cannons |
| Weddings, families, pets, gifts | All kept, with ceremonies held on a planet |

## 3. Planets

### Sizes

| Size | Radius | Walk around it | How far you see a standing player | Best for |
|---|---|---|---|---|
| Moonlet | 40 m | 50 s | 28 m | Homes, duels |
| Planet | 60 m | 75 s | 34 m | Hangouts, deathmatch |
| Giant | 100 m | 126 s | 44 m | Gang wars |

People drop below the horizon as they walk away. High ground matters: from a 10 m hill on a standard planet, you see 56 m instead of 34 m.

### The 50 limit

- 50 places, open to anyone. *Later:* two are held for the owner and wardens.
- When a planet is full, you wait **in orbit**. You can watch the planet, chat with others in orbit, and drop in when a place opens.
- People in orbit don't count towards the 50, because they get a lighter, slower feed.
- *Later:* public hub planets open extra copies when full. Player-owned planets never do, so a full planet means something.
- If you're away for 3 minutes on a full planet, your place goes to the next person. When nobody is waiting, you can rest for 15.

### Three law levels

| Law | Weapons |
|---|---|
| **Haven** | None. Chat, games, weddings, shops. New players start here. |
| **Wild** | Open fighting in the dark. Daylight protects you, and so does the lit town square. Both people must be in the dark, so nobody can snipe from the safety of the sun. *Later:* duels by agreement in daylight. |
| **Warzone** | Always on. |

The law level shows on the galaxy map and again before you land.

## 4. Day and night

The sun is real and planets are round, so **half of every planet is always in the dark**. Night is a place you can walk into, and it moves.

- A normal day lasts **24 real minutes**, so one game hour is one real minute.
- On a standard planet, sunset crosses the ground at about 0.26 m/s. You can outwalk it and live in permanent golden hour.
- Owners can pick 12, 24 or 48 minutes, endless day or endless night.
- Time comes from the server clock, so it costs no network traffic. An empty planet sleeps and is at the right time when someone lands.

| Time | What changes |
|---|---|
| **Dawn** | Planet income pays out and shops restock |
| **Day** | Long sight lines. Wild planets are peaceful. |
| **Dusk** | Lamps come on and a warning horn sounds on Wild planets |
| **Night** | Colder. Wild planets turn violent. The night market opens and glowing plants give away footsteps. |
| **Blood Moon** | Every 7th night (2 h 48 min on a normal day). On Wild planets, daylight stops protecting anyone until dawn. *Later:* double loot. |

## 5. The Mixer: environment variables

Each planet is made from 12 dials and a random seed. In the Mixer they're written as one sentence. Tap a word to change it, and the planet rebuilds behind the words. The whole planet fits in a 12-character code, so every mix has its own link.

| Dial | Options |
|---|---|
| Size | Moonlet, Planet, Giant |
| Gravity | Feather (3), Light (6), Normal (10), Heavy (16) m/s² |
| Day length | 12 min, 24 min, 48 min, endless day, endless night |
| Sun | Yellow, red dwarf, blue giant, twin suns, black hole |
| Air | None, thin, clear, thick, toxic |
| Heat | Frozen, cold, mild, hot, scorched |
| Land | Plains, dunes, canyons, craters, islands, ruined city |
| Liquid | Dry, water, lava, acid, slime |
| Weather | Calm, rain, fog, lightning, sandstorm, meteors |
| Wind | Still, breeze, gale |
| Life | Barren, meadow, jungle, giant mushrooms, crystals, haunted |
| Sky | Empty, moon, rings, aurora |

That makes about 97 million mixes before the seed changes the terrain.

### Mixes that create something new

| Mix | Result |
|---|---|
| Cold + water | The sea freezes at night and opens new paths. At sunrise it melts under you. |
| Hot + water | The sea steams at midday and gives everyone cover |
| Feather gravity + gale | You can glide, and grenades drift |
| Heavy gravity + canyons | Falls hurt more and rockets drop short |
| Lava + endless night | Lava is the only light, so standing near it exposes you |
| Slime + light gravity | Every pool is a trampoline |
| Lightning + thick air | Strikes hit whoever is standing highest |
| No air + any weather | No weather and almost no sound, so nobody hears you coming |
| Black hole + anything | Gravity cuts out for 10 seconds at noon |
| Toxic air + jungle | Plants release clean air, so the jungle is the safe zone |

These are fixed rules that we write and test one by one. War planets use a "chaos budget", so a defender can't turn every dangerous dial to maximum.

## 6. Guns

You have 100 health and 50 shield. When you die you burst into stardust and come back after 5 seconds. This keeps the tone fun, and it's cheap to draw.

| Weapon | Damage | Shots per min | Time to kill | Role |
|---|---|---|---|---|
| Sidearm | 25 | 300 | 1.00 s | Everyone starts with it |
| Buzzer | 14 | 800 | 0.75 s | Close-range spray |
| Scattergun | 110 | 70 | 0.86 s | Corners and tunnels |
| Ranger | 24 | 480 | 0.75 s | All-round rifle that needs good aim |
| Longshot | 130 | 40 | 1.50 s | Hilltops. A headshot (×1.5) kills in one. |
| **Comet** | 120 | 45 | 1.33 s | Rockets that orbit the planet |

**The Comet is our signature gun.** Its rocket flies at the planet's orbit speed. On a standard planet with normal gravity that's about 25 m/s, so a miss circles the world and comes back in about 15 seconds. It can hit your enemy from behind, or you.

**Gadgets** *(later)*:
- **Frostbite:** freezes liquid into a bridge
- **Grapple:** pulls you to high ground
- **Gravity Well:** drags people together
- **Bat:** sends people flying on low gravity

You carry two guns, and later one gadget. In version 1 you start with a Sidearm and pick the rest up from the ground. *Later:* every weapon is unlocked by playing, and skins change only the look.

## 7. Deathmatch and arena modes

| Mode | Players | How it works |
|---|---|---|
| **Free-for-all** | Up to 16 | First to 25 kills. Guns are picked up from the ground, so everyone starts equal. |
| **Team deathmatch** | 12 v 12 | First team to 75 kills |
| **Nightfall** | 50 | Last one standing. **The dark kills you.** |
| **Crater King** | 8 v 8 | Hold a crater that moves with the sun |
| **Duel** | 1 v 1 | Challenge anyone and bet Scrap, while the planet watches |
| **Party games** | Varies | Mafia, Gold Rush, hover races, cannons |

**Nightfall is the mode people will share.** It's a battle royale where the safe zone is daylight. The sun starts at 2 m/s and speeds up to 6 m/s, while your sprint is 8 m/s. Every fight costs you time against the dark. The poles are lava, because otherwise people would camp there in permanent twilight.

## 8. Kills, bounties and The Pit

- Killing someone on a Wild planet takes the loose **Scrap** they're carrying. It never takes items they own.
- Repeated kills, or killing much weaker players, make you **Wanted** at 1 to 5 stars.
- From 3 stars, your planet shows on the galaxy map and anyone can hunt you for the bounty.
- If you're killed while Wanted, you go to **The Pit** for 5 to 20 minutes.
- In The Pit you can mine to cut your sentence, fight in the arena, or wait for your gang to **break you out**.

The Pit is only for game crimes. Real abuse is handled by moderators with mutes and bans. This replaces Galaxy's system, where people could pay to jail someone they didn't like.

## 9. Gangs

- **Identity:** name, crest, two colours, motto, war cry
- **Ranks:** Boss, Underboss, Captain, Soldier, Recruit, each with set permissions
- **Size:** starts at 10 members and grows to 50, which fills one planet
- **HQ planet:** vault, armoury, trophy hall, war room, practice range
- **Alliances:** up to 3 gangs
- **Vault safety:** big withdrawals need two officers, so one traitor can't empty it

## 10. War

### The map
The galaxy has three zones:
- **The Core:** safe hubs
- **The Belt:** homes and gang HQs, which can never be captured
- **The Frontier:** unowned planets that gangs fight over

Captured planets glow in your gang's colours, and everyone sees it on the galaxy map.

### Types of war

| War | Size | Length | Prize |
|---|---|---|---|
| **Raid** | 10 v 10 | 8 min | Part of the Scrap in an HQ's outer vault |
| **Turf war** | 25 v 25 | 15 min | A Frontier planet |
| **Planetfall** | 75 v 75 across 3 planets | 30 min | A whole sector, fought by alliances |

### How a turf war runs
1. **Declare.** The attackers stake Scrap. The fight must land in the defenders' chosen 4-hour window, so nobody is raided in their sleep.
2. **Prepare.** The defenders place turrets and walls. The attackers scout from orbit.
3. **Fight.** Three beacons sit a third of the way around the planet from each other. None can be seen from another, so scouts and callouts matter.
4. **Dial Strike.** Each side can change one environment dial for 2 minutes, once per war. You could cut gravity, freeze the sea or call in meteors.
5. **Reinforce.** Extra members wait in orbit and drop in when a teammate gives up their place.
6. **Settle.** The winner's flag goes up and income starts. The planet can't be attacked again for 48 hours.

### Seasons
A season lasts 6 weeks. The gang holding the most territory wins, and its Boss becomes **Emperor** or **Empress** with a statue in the Core. Then the Frontier resets so new gangs have a chance. Homes, HQs, rank and items stay.

## 11. Reign (rank)

Drifter → Settler → Outlaw → Raider → Warlord → Baron → Overlord → Titan

You earn it three ways, so talkers can rise as well as fighters:
- **Respect** from other players: one per person per day, and new accounts can't give it
- **Winning** matches, duels and wars
- **Hosting** a planet people choose to spend time on

Rank changes how you look and unlocks planet slots, decorations and titles. It never gives you extra damage or health.

## 12. Money

| Currency | How you get it | What it buys |
|---|---|---|
| **Scrap** | Playing, hosting, territory, bounties | Planets, defences, bets, gang upgrades |
| **Crowns** | Real money | Outfits, skins, pets, decorations, gifts, wedding themes |

Crowns can't be turned into Scrap. There are no paid random boxes, and nothing can be cashed out.

## 13. A new player's first five minutes

1. Open the link and pick a look. No download, and you can play as a guest.
2. Land on a hub at sunset with people already there.
3. Wave at someone and send your first message.
4. Follow a glowing trail to a practice deathmatch.
5. Get your free moonlet, turn three dials and watch it change.
6. See the galaxy map in gang colours and get an offer to join one.

## 14. Safety

Galaxy's reviews complain about harassment, scams and adults pressuring minors. We're adding guns and private chat with strangers, so this comes with the first online version.

- Block and report on every player, from the first online version
- Chat filter, message limits, and links blocked for new accounts
- Private messages need both people to accept
- Kick log and appeals, so wardens can't quietly abuse people
- **18+ at launch.** Going lower later needs parental consent and child-safety work for each country.

## 15. How we build it

| Part | Choice | Why |
|---|---|---|
| Website, login, shop, map | Next.js (already set up) | Good for pages and menus |
| 3D | Three.js, outside React's update loop | Fast and well supported |
| Graphics | WebGL2 first, WebGPU as an upgrade | WebGPU is still missing in Firefox on Android |
| Game server | Bun, always on, separate from the website | Planets need a process that stays alive |
| Network | WebSockets first, WebTransport later if fights need it | WebSockets are simpler, and current major browsers support both |
| Timing | 40 simulation steps a second. Updates go out 20 times a second in fights and 10 elsewhere | Shots are judged by what the shooter saw, up to 0.3 s ago |
| Data | *Later:* Postgres, plus Redis for who is online | Version 1 has no accounts, so it needs no database |
| Shared code | Movement, guns, dials and time in one package | Browser and server follow the same rules |

### Why it can be fast
- **Planets are recipes, not downloads.** Twelve dials, a seed and a list of objects take a few KB. The browser builds the rest.
- **The horizon hides people.** We don't draw or send players you can't see. This also stops most wallhacks, because the data never reaches the cheater.
- **Low traffic.** All 50 players cost each person about 48 kbps when hanging out and 96 kbps in a fight, before we hide anyone.
- **Everyone is drawn in one batch.** Each outfit is a list of small pieces from one shared wardrobe, at three levels of detail, so a planet full of different people costs the same as a planet of twins. Clothes are made the first time someone wears them.
- **Empty planets are switched off.**

The browser and server must build identical terrain, so the generator sticks to basic maths that gives the same result on every device.

### Speed targets

| Target | Limit |
|---|---|
| Download before you can walk | 5 MB |
| Frame rate with 50 people | 60 on desktop, 30 or more on a mid-range phone |
| Draw calls | 100 |
| Browser memory | 300 MB |
| Server work per planet update | 5 ms |

### What version 1 measures

Taken on a test machine with 50 people on one planet. Frame rate isn't listed, because that machine has no graphics card. It has to be measured on real phones.

| | Limit | Measured |
|---|---|---|
| Download before you can walk | 5 MB | 0.5 MB |
| Draw calls | 100 | 26 to 40 |
| Our own code per frame | – | about 1.3 ms |
| Script memory | 300 MB for the whole tab | 38 to 44 MB, not counting graphics memory |
| Server work per step | 5 ms | about 0.7 ms, 2.5 ms at worst |
| Download while hanging out | 48 kbit/s | about 45 |
| Download in a fight | 96 kbit/s | about 91, 98 for the busiest person |

### Controls
The camera is third-person. Phones use two thumbs with light aim assist. Ranked matches keep touch players and mouse players apart.

## 16. Build order

Each phase must pass its test before the next one starts.

**Phases 0 to 2 are built, but none of their tests has been passed yet, because all three need real people and real phones.** That comes before phase 3.

| Phase | We build | It passes when |
|---|---|---|
| **0. Feel** (built) | One planet, walking all the way round, day and night, 4 dials, 49 bots | It meets the speed targets on a real phone and running around is fun with nothing else to do |
| **1. Together** (built) | Real players, chat bubbles, actions, guests, block and report | 50 people share a planet smoothly |
| **2. Guns** (built) | 3 weapons including the Comet, free-for-all | People ask for another round |
| **3. Your planet** | Free moonlets, all 12 dials, building, wardens, law levels | People visit each other's planets without being told to |
| **4. Gangs** | Gangs, HQs, Reign, raids, turf wars, galaxy map | Two gangs fight a full 25 v 25 |
| **5. Outlaws** | Bounties, The Pit, jailbreaks, Nightfall | Players hunt each other on their own |
| **6. Empire** | Seasons, Planetfall, shop, pets, weddings, party games | A full season runs start to finish |

## 17. Biggest risks

| Risk | What we do |
|---|---|
| The world feels empty at launch | Open one hub at first, and add another only when it fills up |
| 50 armed avatars are too slow on phones | Phase 0 tests exactly this before we build anything else |
| Aiming on a round world feels strange | Try it early in Phase 2 with only 3 guns |
| Big gangs crush everyone | Protected homes, attack windows, 48-hour shields, season resets |
| Cheating | Server decides hits, hidden players are never sent |
| The game is too big to finish | Each phase works as a game on its own, so we can stop and ship at any of them |

## 18. Open decisions

1. **Age:** 18+ at launch (recommended), or lower with much more safety work
2. **Art style:** chunky low-poly with neon nights (recommended because it's fast and recognisable), or something more realistic and slower
3. **First device:** phone browsers first (recommended), or desktop first
