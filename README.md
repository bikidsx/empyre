# Empyre

Tiny round 3D planets you share with up to 50 people, in the browser. Talk, dance and explore in the light. Fight in the dark. Guns, deathmatch, jetpacks, and a rocket that flies all the way round the planet and comes back for you.

The full vision is in [docs/GAME_PLAN.md](docs/GAME_PLAN.md). This is version 1.

## Play it on your computer

You need [Bun](https://bun.sh).

```bash
bun install
bun run dev
```

Open http://localhost:3000. That one command runs the website and the game server together. To play from your phone, open `http://<your computer's address>:3000` on the same Wi-Fi.

| | Keyboard and mouse | Phone |
|---|---|---|
| Move | W A S D, Shift to sprint | Left thumb, push further to sprint |
| Look | Mouse | Right thumb |
| Jump and fly | Space, hold to fly | Arrow button, hold to fly |
| Fire, zoom | Click, right-click | Red button, or automatic when you're on target |
| Reload, swap guns | R, Q | Automatic, swap button |
| Meet someone | E | Tap them |
| Actions, wave, chat | G, V, Enter | Buttons |

## What's in version 1

- **Three planets:** First Light (no weapons), Halfdark (daylight protects you, the dark side doesn't) and Crater Nine (deathmatch, first to 25)
- **The Mixer:** 12 dials written as a sentence. Every planet you make has its own link, with no database behind it: the code in the link *is* the planet
- **A sun that really moves:** half of every planet is dark, and you can outrun the sunset. Seas freeze on the night side and melt at sunrise
- **Six guns,** including the orbiting Comet
- **Your character:** 12 heads, 8 faces, 8 tops and 8 bottoms, each with its own colours. Every choice is pictured on you
- **Teleporting:** people break into shards of light to land, leave, respawn or join someone, and everyone sees it
- **People:** 50 on a planet at most, then you wait in orbit. Chat, wave, dance, hug, kiss, high-five and slap. Close actions need a yes
- **Safety:** 18+ confirmation, chat filter, links and phone numbers removed, block, report (even after they've left), automatic mute after several reports
- **Practice mode:** the same game against bots, running entirely in your browser

Not built yet: gangs, territory, owning planets, bounties, The Pit, Nightfall, shops and accounts. They're phases 3 to 6 of the plan.

## How the code is laid out

| Folder | What's in it |
|---|---|
| `shared/` | The game's rules: planets, movement, guns, rooms, bots. Runs the same on the server and in the browser |
| `server/` | WebSocket server around those rooms |
| `game/` | The browser game: drawing, sound, controls, prediction |
| `components/`, `app/` | Menus, on-screen controls and pages |
| `e2e/` | Tests in real browsers |

## Checks

```bash
bun run check        # lint, types and unit tests
bun run test         # unit tests only
bun scripts/load-test.ts 50 20 halfdark   # 50 connections against a running server
```

Two more tests play the game in real browsers: `e2e/two-players.mjs` has a phone and a desktop meet on a live planet, and `e2e/controls.mjs` checks the controls on both. The top of each file says how to run it.

## Putting it online

The website and the game server are hosted separately. See [docs/HOSTING.md](docs/HOSTING.md).
