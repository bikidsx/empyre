import { useStore } from "@/components/use-store";
import type { Game, GameSettings } from "@/game/client/game";
import { Chat } from "./chat";
import { Ammo, Crosshair, HitMarker, HurtEdge, Vitals } from "./combat";
import { Arrival, Hint, Menu, Respawn, Scores } from "./overlays";
import { ActionsPanel, Ask, PersonPanel } from "./people";
import { Corner, Feed, Status } from "./status";
import { Touch } from "./touch";

/** Clear of both thumbs: top middle on a wide phone, bottom left on a tall one. */
const TOUCH_PLACE = "origin-top scale-[0.82] landscape:top-[max(0.5rem,env(safe-area-inset-top))] landscape:left-1/2 landscape:-translate-x-1/2 " +
  "portrait:bottom-[max(0.75rem,env(safe-area-inset-bottom))] portrait:left-3 portrait:origin-bottom-left portrait:flex-col portrait:items-start";

/** Everything over the picture while you're on a planet. */
export function Play({ game, settings, onSettings, onRetry, onPractise, onLeave }: {
  game: Game; settings: GameSettings; onSettings: (settings: GameSettings) => void;
  onRetry: () => void; onPractise: () => void; onLeave: () => void;
}) {
  const playing = useStore(game.hud, (s) => s.status?.is === "playing" || (s.status?.is === "reconnecting" && s.status.attempt === 1));
  const touch = useStore(game.hud, (s) => s.touch);
  return (
    <main className="pointer-events-none absolute inset-0 overflow-hidden">
      {playing && (
        <>
          <HurtEdge game={game} />
          <Crosshair game={game} />
          <HitMarker game={game} />
          <div className="absolute inset-x-[max(0.75rem,env(safe-area-inset-left))] top-[max(0.75rem,env(safe-area-inset-top))] flex items-start justify-between gap-3">
            <div className="flex min-w-0 flex-col items-start gap-2">
              <Status game={game} />
              {touch && <Chat game={game} />}
            </div>
            <div className="pointer-events-auto flex shrink-0 flex-col items-end gap-2">
              <Corner game={game} />
              <Feed game={game} />
            </div>
          </div>
          <div className="absolute inset-x-5 bottom-5 flex items-end justify-between max-sm:hidden">
            {touch ? <span /> : <Chat game={game} />}
          </div>
          <div className={`absolute flex items-end gap-2 ${touch ? TOUCH_PLACE : "right-5 bottom-5"}`}>
            <Vitals game={game} />
            <Ammo game={game} />
          </div>
          <Touch game={game} />
          <Hint game={game} />
          <Respawn game={game} />
          <Scores game={game} />
          <Ask game={game} />
          <ActionsPanel game={game} />
          <PersonPanel game={game} />
        </>
      )}
      <Arrival game={game} onRetry={onRetry} onPractise={onPractise} onLeave={onLeave} />
      <Menu game={game} settings={settings} onSettings={onSettings} onLeave={onLeave} />
    </main>
  );
}
