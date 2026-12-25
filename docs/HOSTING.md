# Putting Empyre online

There are two parts:

| Part | What it needs | Works on |
|---|---|---|
| **Website** | Anywhere that runs Next.js | Vercel, or any Node.js host |
| **Game server** | A machine that stays on and accepts WebSockets | Fly.io, Railway, Render, or any server with Docker |

The game server can't run on Vercel functions, because planets live in memory and need a process that never stops.

Without a game server the website still works, but only offers practice with bots.

## 1. Game server

```bash
docker build -t empyre-server .
docker run -p 4100:4100 -v empyre-data:/data \
  -e ALLOWED_ORIGINS=https://your-site.com \
  empyre-server
```

Check it with `curl http://localhost:4100/health`.

| Setting | Default | What it does |
|---|---|---|
| `ALLOWED_ORIGINS` | any | Websites allowed to connect, separated by commas. **Set this in production** |
| `ADDRESS_HEADER` | none | The header your host puts the visitor's address in, if it has one, such as `fly-client-ip` on Fly.io |
| `TRUST_PROXY` | 0 | Otherwise, how many proxies in front of the server add to `x-forwarded-for`. Usually `1` or `2` |
| `MAX_PER_ADDRESS` | 8 | Connections from one address at once |
| `JOINS_PER_MINUTE` | 40 | New connections from one address each minute |
| `MAX_PLANETS` | 200 | Player-made planets awake at once. Official ones are always available |
| `REPORT_FILE` | `/data/reports.jsonl` in Docker | Where player reports are saved, one per line |
| `MAX_REPORT_MB` | 20 | Past this size, the report file is renamed to end in `.old` and a new one starts |
| `PORT` | 4100 | |

**Check the address settings before inviting anyone.** Hosts put a proxy in front of your server, and without the right setting everyone counts as one visitor and shares one limit: 8 people for the whole site. Open `https://your-game-server.com/whoami`. It should show your own address, not your host's. If it doesn't, set `ADDRESS_HEADER` or change `TRUST_PROXY` until it does. This hasn't been tried on any particular host yet.

It must be reached over `https`/`wss`, because browsers refuse insecure connections from a secure page. The hosts above do this for you.

Run **one copy only**. Each copy has its own planets, so two people with the same link could land on different copies and never meet. One copy goes a long way: in testing, a full planet took about 0.2 to 0.7 ms of work per 25 ms step.

Restarting the server briefly disconnects everyone. Browsers reconnect by themselves, but rounds in progress are lost.

## 2. Website

Set this before building, because it is baked into the pages:

```
NEXT_PUBLIC_GAME_SERVER=wss://your-game-server.com/play
```

Then `bun run build` and `bun run start`, or push to Vercel with that variable set.

## Reading reports

Each line in the report file has who reported whom, why, and the last 25 chat lines on that planet. Someone needs to read them.

Three people in different places reporting the same person mutes them for 15 minutes. That's only a stopgap: blocks and mutes are kept in memory, so they're lost when the server restarts, and without accounts someone can start over by clearing their browser.

## Before inviting strangers

- Read reports daily, and decide who does it
- Get legal advice on privacy, terms and age checks where your players live. Version 1 only asks people to confirm they're 18
- Test on a few real phones, including an older Android
