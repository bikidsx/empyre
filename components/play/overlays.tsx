import { useEffect, useRef } from "react";
import { Button } from "@/components/ui";
import { useStore } from "@/components/use-store";
import type { Game, GameSettings } from "@/game/client/game";

export function Scores({ game }: { game: Game }) {
  const show = useStore(game.hud, (s) => s.showScores);
  const scores = useStore(game.hud, (s) => s.scores);
  const round = useStore(game.hud, (s) => s.round);
  const left = useStore(game.hud, (s) => s.roundLeft);
  const planet = useStore(game.hud, (s) => s.planet);
  if (!show) return null;
  const fights = planet.law !== "haven";
  const over = round.phase === "break";
  const winner = over ? scores.find((row) => row.id === round.winner) : undefined;
  return (
    <section aria-label="Everyone here" className="absolute inset-x-4 top-[max(5.5rem,12dvh)] mx-auto max-h-[70dvh] max-w-md animate-fade overflow-y-auto rounded-[1.75rem] scheme-light bg-paper p-6 text-ink">
      <h2 className="poster text-[clamp(2rem,8vw,2.75rem)]">
        {over ? (winner ? `${winner.me ? "You win" : `${winner.name} wins`}` : "Nobody wins") : planet.name}
      </h2>
      {over && <p className="numerals mt-1 text-ink-soft">Next round in {left}</p>}
      <table className="numerals mt-4 w-full text-left text-[1.0625rem]">
        <thead className="text-[0.9375rem] text-ink-soft">
          <tr><th className="pb-1 font-medium">Name</th>{fights && <><th className="pb-1 text-right font-medium">Kills</th><th className="pb-1 text-right font-medium">Deaths</th></>}</tr>
        </thead>
        <tbody>
          {scores.map((row) => (
            <tr key={row.id} className={row.me ? "font-extrabold text-flare" : ""}>
              <td className="py-1">{row.name}{row.bot && <span className="text-ink-soft"> · bot</span>}</td>
              {fights && <><td className="text-right">{row.kills}</td><td className="text-right">{row.deaths}</td></>}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

export function Respawn({ game }: { game: Game }) {
  const dead = useStore(game.hud, (s) => s.dead);
  const seconds = useStore(game.hud, (s) => s.respawnIn);
  const killer = useStore(game.hud, (s) => s.killedBy);
  const scores = useStore(game.hud, (s) => s.showScores);
  if (!dead || scores) return null;
  return (
    <div className="absolute inset-x-6 top-[30%] animate-fade text-center" role="status">
      <p className="poster mx-auto max-w-3xl text-[clamp(2.75rem,10vw,6rem)] [overflow-wrap:anywhere] [text-shadow:0_2px_0_rgb(23_18_15/0.45)]">{killer ? `${killer} got you` : "Stardust"}</p>
      <p className="plate numerals mt-4 inline-block rounded-full px-5 py-2 text-lg font-semibold">{seconds > 0 ? `Back in ${seconds}` : "Landing"}</p>
    </div>
  );
}

/** Before you've landed: connecting, waiting in orbit, or something went wrong. */
export function Arrival({ game, onRetry, onPractise, onLeave }: { game: Game; onRetry: () => void; onPractise: () => void; onLeave: () => void }) {
  const status = useStore(game.hud, (s) => s.status);
  const planet = useStore(game.hud, (s) => s.planet);
  if (!status || status.is === "playing") return null;
  if (status.is === "reconnecting" && status.attempt === 1) return null;
  const text = {
    connecting: { title: `Landing on ${planet.name}`, body: "" },
    reconnecting: { title: "Reconnecting", body: "Your place is held for a few seconds." },
    orbit: {
      title: status.is === "orbit" ? `${ordinal(status.place)} in line` : "",
      body: `${planet.name} is full. We’ll land you as soon as someone leaves.`,
    },
    ended: { title: "Lost contact", body: status.is === "ended" ? status.text : "" },
  }[status.is];
  return (
    <div className="pointer-events-auto absolute inset-0 flex flex-col justify-end p-6 pb-[max(2rem,env(safe-area-inset-bottom))] sm:justify-center sm:p-14">
      <h1 className="poster animate-rise text-[clamp(2.75rem,12vw,7rem)] sm:max-w-[10ch]">{text.title}</h1>
      <p role="status" className="mt-3 max-w-sm text-lg text-paper/80">{text.body}</p>
      <div className="mt-6 flex flex-wrap gap-3">
        {status.is === "ended" && <Button tone="paper" onClick={onRetry}>Try again</Button>}
        {(status.is === "ended" || status.is === "orbit") && <Button tone="quiet-dark" onClick={onPractise}>Practise with bots</Button>}
        {status.is !== "connecting" && <Button tone="quiet-dark" onClick={onLeave}>Other planets</Button>}
      </div>
    </div>
  );
}

function ordinal(n: number): string {
  const tens = n % 100;
  const suffix = tens > 10 && tens < 14 ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th";
  return `${n}${suffix}`;
}

const KEYS: [keys: string, does: string][] = [
  ["W A S D", "Move"], ["Shift", "Sprint"], ["Space", "Jump, hold to fly"], ["Click", "Fire"], ["Right-click", "Zoom"],
  ["R", "Reload"], ["Q", "Swap guns"], ["E", "Meet the person you’re looking at"], ["G", "Actions"], ["V", "Wave"], ["Enter", "Chat"], ["Tab", "Scores"],
];

export function Menu({ game, settings, onSettings, onLeave }: {
  game: Game; settings: GameSettings; onSettings: (settings: GameSettings) => void; onLeave: () => void;
}) {
  const open = useStore(game.hud, (s) => s.menuOpen);
  const ping = useStore(game.hud, (s) => s.ping);
  const fps = useStore(game.hud, (s) => s.fps);
  const practice = useStore(game.hud, (s) => s.practice);
  const exposed = useStore(game.hud, (s) => s.safety === "exposed" && !s.dead);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const box = dialog.current;
    if (open && !box?.open) box?.showModal();
    if (!open && box?.open) box.close();
  }, [open]);
  const change = (part: Partial<GameSettings>) => onSettings({ ...settings, ...part });
  return (
    <dialog
      ref={dialog} aria-label="Menu" onClose={() => game.openMenu(false)}
      className="pointer-events-auto m-auto max-h-[88dvh] w-[min(27rem,calc(100%-2rem))] overflow-y-auto overscroll-contain rounded-[1.75rem] scheme-light bg-paper p-6 text-ink backdrop:bg-ink/60 open:animate-rise"
    >
      <h2 className="poster text-[2.5rem]">Menu</h2>
      {exposed && <p className="mt-1 font-medium text-flare">You can still be hurt while this is open.</p>}
      <div className="mt-5 grid gap-5">
        <Slider label="Volume" value={settings.volume} min={0} max={1} onChange={(volume) => change({ volume })} />
        <Slider label="Look speed" value={settings.lookSpeed} min={0.3} max={2.5} onChange={(lookSpeed) => change({ lookSpeed })} />
        <label className="flex min-h-11 items-center justify-between font-semibold">
          Picture
          <select
            value={settings.quality} onChange={(event) => change({ quality: event.target.value as GameSettings["quality"] })}
            className="min-h-11 rounded-full bg-ink/9 px-4 text-base font-semibold"
          >
            <option value="auto">Automatic</option><option value="low">Fastest</option><option value="medium">Balanced</option><option value="high">Best looking</option>
          </select>
        </label>
        <Toggle label="Flip up and down when looking" on={settings.invertY} onChange={(invertY) => change({ invertY })} />
        <Toggle label="Fire by itself on touch screens" on={settings.autoFire} onChange={(autoFire) => change({ autoFire })} />
      </div>
      <dl className="mt-6 hidden grid-cols-[auto_1fr] gap-x-5 gap-y-1.5 text-[0.9688rem] pointer-fine:grid">
        {KEYS.map(([keys, does]) => <div key={keys} className="contents"><dt className="font-bold">{keys}</dt><dd className="text-ink-soft">{does}</dd></div>)}
      </dl>
      <p className="numerals mt-5 text-[0.9375rem] text-ink-soft">{fps} frames a second{practice ? "" : `, ${ping} ms to the planet`}</p>
      <div className="mt-4 flex gap-3">
        <Button className="flex-1" onClick={() => game.openMenu(false)}>Keep playing</Button>
        <Button tone="quiet" onClick={onLeave}>Leave planet</Button>
      </div>
    </dialog>
  );
}

function Slider({ label, value, min, max, onChange }: { label: string; value: number; min: number; max: number; onChange: (value: number) => void }) {
  return (
    <label className="grid gap-2 font-semibold">
      {label}
      <input type="range" min={min} max={max} step={0.05} value={value} onChange={(event) => onChange(Number(event.target.value))} className="h-8 w-full accent-flare" />
    </label>
  );
}

function Toggle({ label, on, onChange }: { label: string; on: boolean; onChange: (on: boolean) => void }) {
  return (
    <label className="flex min-h-11 items-center justify-between gap-4 font-semibold">
      {label}
      <input type="checkbox" checked={on} onChange={(event) => onChange(event.target.checked)} className="size-6 shrink-0 accent-flare" />
    </label>
  );
}
