import type { PointerEvent, ReactNode } from "react";
import { ChatIcon, DanceIcon, FireIcon, FocusIcon, JumpIcon, SwapIcon } from "@/components/icons";
import { useStore } from "@/components/use-store";
import type { Game } from "@/game/client/game";
import { Button as Press } from "@/shared/sim/constants";

/** A button you hold. Sliding the thumb still turns the view, so you can aim while firing. */
function Hold({ game, press, label, className, look = false, children }: {
  game: Game; press: number; label: string; className: string; look?: boolean; children: ReactNode;
}) {
  const down = (event: PointerEvent<HTMLButtonElement>) => {
    event.preventDefault();
    // The controls notice when this finger lifts, even if the button has gone by then.
    game.controls.press(press, event.pointerId);
    if (look) game.controls.startLook(event);
  };
  return (
    <button
      type="button" aria-label={label} onPointerDown={down} onContextMenu={(event) => event.preventDefault()}
      className={`plate no-touch pointer-events-auto absolute grid place-items-center rounded-full transition-transform duration-100 active:scale-[0.92] active:bg-ink ${className}`}
    >
      {children}
    </button>
  );
}

export function Touch({ game }: { game: Game }) {
  const { hud } = game;
  const touch = useStore(hud, (s) => s.touch);
  const safety = useStore(hud, (s) => s.safety);
  const dead = useStore(hud, (s) => s.dead);
  const typing = useStore(hud, (s) => s.typing);
  const fuel = useStore(hud, (s) => s.fuel);
  const second = useStore(hud, (s) => s.gun?.second);
  const busy = useStore(hud, (s) => s.actionsOpen || s.menuOpen || s.person !== null);
  if (!touch || typing || busy) return null;
  const armed = safety === "exposed";
  return (
    <div className="absolute right-[max(1rem,env(safe-area-inset-right))] bottom-[max(1.25rem,env(safe-area-inset-bottom))] size-56">
      <Stick game={game} />
      {armed && !dead && (
        <>
          <Hold game={game} press={Press.Fire} label="Fire" look className="right-12 bottom-12 size-[5.25rem] bg-flare! text-3xl text-white!"><FireIcon /></Hold>
          <Hold game={game} press={Press.Focus} label="Zoom" look className="right-0 bottom-[8.75rem] size-14 text-xl"><FocusIcon /></Hold>
          {second && <Hold game={game} press={Press.Swap} label={`Swap to ${second}`} className="right-[5.25rem] bottom-[9.5rem] size-13 text-xl"><SwapIcon /></Hold>}
        </>
      )}
      {!dead && (
        <Hold game={game} press={Press.Jump} label="Jump. Hold to fly" className={armed ? "right-[9.25rem] bottom-2 size-16 text-2xl" : "right-0 bottom-0 size-[4.75rem] text-3xl"}>
          <JumpIcon />
          <FuelRing fuel={fuel} />
        </Hold>
      )}
      {!armed && (
        <button type="button" aria-label="Actions" onClick={() => game.openActions(true)} className="plate pointer-events-auto absolute right-[5.75rem] bottom-1 grid size-15 place-items-center rounded-full text-2xl active:scale-95">
          <DanceIcon />
        </button>
      )}
      <button
        type="button" aria-label="Chat" onClick={() => game.setTyping(true)}
        className={`plate pointer-events-auto absolute grid place-items-center rounded-full active:scale-95 ${armed ? "right-0 bottom-0 size-11 text-base" : "right-1 bottom-[5.75rem] size-15 text-2xl"}`}
      >
        <ChatIcon />
      </button>
    </div>
  );
}

function FuelRing({ fuel }: { fuel: number }) {
  if (fuel >= 1) return null;
  return (
    <svg viewBox="0 0 40 40" className="absolute inset-0 size-full -rotate-90" aria-hidden="true">
      <circle cx="20" cy="20" r="18.4" fill="none" stroke="var(--color-bulb)" strokeWidth="2.6" strokeLinecap="round" pathLength="1" strokeDasharray={`${fuel} 1`} />
    </svg>
  );
}

/** Drawn wherever the thumb lands on the left. */
function Stick({ game }: { game: Game }) {
  const stick = useStore(game.hud, (s) => s.stick);
  if (!stick) return null;
  return (
    <div className="pointer-events-none fixed size-28 -translate-1/2 rounded-full bg-ink/45" style={{ left: stick.x, top: stick.y }}>
      <div className="absolute top-1/2 left-1/2 size-12 rounded-full bg-paper" style={{ transform: `translate(-50%, -50%) translate(${stick.dx * 32}px, ${stick.dy * 32}px)` }} />
    </div>
  );
}
