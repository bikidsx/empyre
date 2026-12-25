import { useStore } from "@/components/use-store";
import { MenuIcon } from "@/components/icons";
import { IconButton } from "@/components/ui";
import type { Game } from "@/game/client/game";
import type { Hud, Safety } from "@/game/client/hud";

/**
 * The planet as a tiny dial. You're the dot at the top. The dark half turns with
 * the real one, so you can see night coming.
 */
function Dial({ hour, blood }: { hour: number; blood: boolean }) {
  const turn = ((hour - 12) / 24) * 360;
  return (
    <svg viewBox="0 0 40 40" className="size-10 shrink-0" aria-hidden="true">
      <circle cx="20" cy="22" r="14" fill="var(--color-bulb)" />
      <path d="M6 22a14 14 0 0 0 28 0Z" fill={blood ? "#7d1f16" : "#33415a"} transform={`rotate(${turn} 20 22)`} className="transition-transform duration-500 ease-linear" />
      <circle cx="20" cy="6" r="3.4" fill="var(--color-paper)" />
    </svg>
  );
}

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

function safetyWords(safety: Safety, hud: Pick<Hud, "round" | "roundLeft" | "bloodMoon" | "lightIn" | "lightTo">): { word: string; colour: string; rest: string } {
  const { round, roundLeft, bloodMoon, lightIn, lightTo } = hud;
  if (round.phase === "playing") return { word: `First to ${round.target}`, colour: "text-paper", rest: `${clock(roundLeft)} left` };
  if (round.phase === "break") return { word: "Round over", colour: "text-paper", rest: `next in ${roundLeft}` };
  const change = lightIn === null ? "" : lightTo === "dark" ? `dark in ${clock(lightIn)}` : `light in ${clock(lightIn)}`;
  switch (safety) {
    case "haven": return { word: "No weapons here", colour: "text-safe", rest: change };
    case "town": return { word: "Safe in town", colour: "text-safe", rest: change };
    case "light": return { word: "Safe in the light", colour: "text-safe", rest: change };
    case "exposed": return { word: bloodMoon ? "Blood Moon" : "Anyone can kill you", colour: "text-danger", rest: bloodMoon ? "light won’t save you" : change };
  }
}

export function Status({ game }: { game: Game }) {
  const { hud } = game;
  const planet = useStore(hud, (s) => s.planet);
  const hour = useStore(hud, (s) => s.hour);
  const safety = useStore(hud, (s) => s.safety);
  const round = useStore(hud, (s) => s.round);
  const roundLeft = useStore(hud, (s) => s.roundLeft);
  const bloodMoon = useStore(hud, (s) => s.bloodMoon);
  const lightIn = useStore(hud, (s) => s.lightIn);
  const lightTo = useStore(hud, (s) => s.lightTo);
  const { word, colour, rest } = safetyWords(safety, { round, roundLeft, bloodMoon, lightIn, lightTo });
  return (
    <div className="plate flex items-center gap-2.5 rounded-2xl py-2 pr-4 pl-2">
      <Dial hour={hour} blood={bloodMoon} />
      <div className="leading-tight">
        <h1 className="text-[1.0625rem] font-bold">{planet.name}</h1>
        <p className="numerals text-[0.9375rem] whitespace-nowrap">
          <span className={`font-semibold ${colour}`} role="status">{word}</span>
          {rest && <span className="text-paper/70"> · {rest}</span>}
        </p>
      </div>
    </div>
  );
}

export function Corner({ game }: { game: Game }) {
  const people = useStore(game.hud, (s) => s.people);
  const bots = useStore(game.hud, (s) => s.bots);
  const practice = useStore(game.hud, (s) => s.practice);
  const text = practice ? "Practice" : `${people} ${people === 1 ? "person" : "people"}${bots ? `, ${bots} bots` : ""}`;
  return (
    <div className="flex items-center gap-2">
      <button
        type="button" onClick={() => game.hud.set({ showScores: !game.hud.get().showScores })} aria-label={`${text}. Show everyone here`}
        className="plate numerals min-h-11 rounded-full px-4 text-[0.9375rem] font-semibold max-sm:hidden"
      >
        {text}
      </button>
      <IconButton label="Menu" onClick={() => game.openMenu(true)} className="plate"><MenuIcon /></IconButton>
    </div>
  );
}

const HOW: Record<string, string> = { lava: "lava", acid: "acid", lightning: "lightning", meteor: "a meteor", fall: "a long fall" };
const GUNS: Record<string, string> = { sidearm: "Sidearm", buzzer: "Buzzer", scattergun: "Scattergun", ranger: "Ranger", longshot: "Longshot", comet: "Comet" };

export function Feed({ game }: { game: Game }) {
  const feed = useStore(game.hud, (s) => s.feed);
  const dead = useStore(game.hud, (s) => s.dead);
  const touch = useStore(game.hud, (s) => s.touch);
  if (dead) return null; // The big message already says what happened.
  return (
    <ul className="flex flex-col items-end gap-1" aria-label="Recent kills">
      {feed.slice(touch ? -3 : -5).map((line) => (
        <li key={line.key} className={`animate-fade rounded-lg px-2.5 py-1 text-[0.875rem] leading-snug font-medium ${line.mine ? "bg-paper text-ink" : "plate"}`}>
          {line.killer ? <><b>{line.killer}</b> killed <b>{line.victim}</b></> : <><b>{line.victim}</b> died</>}
          <span className="opacity-70"> · {GUNS[line.how] ?? HOW[line.how] ?? line.how}{line.head ? ", headshot" : ""}</span>
        </li>
      ))}
    </ul>
  );
}
