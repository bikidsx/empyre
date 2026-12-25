import { useStore } from "@/components/use-store";
import type { Game } from "@/game/client/game";

export function Crosshair({ game }: { game: Game }) {
  const safety = useStore(game.hud, (s) => s.safety);
  const spread = useStore(game.hud, (s) => s.spread);
  const onTarget = useStore(game.hud, (s) => s.onTarget);
  const zoomed = useStore(game.hud, (s) => s.zoomed);
  const touch = useStore(game.hud, (s) => s.touch);
  const dead = useStore(game.hud, (s) => s.dead);
  const gun = useStore(game.hud, (s) => s.gun?.id);
  if (dead) return null;
  if (safety !== "exposed") {
    // Just enough to point at someone with the mouse.
    return touch ? null : <div className="absolute top-1/2 left-1/2 size-1.5 -translate-1/2 rounded-full bg-paper shadow-[0_0_0_1.5px_rgb(23_18_15/0.45)]" />;
  }
  const gap = 5 + spread * 420;
  const colour = onTarget ? "#ff6a4d" : "#fff8ea";
  return (
    <>
      <svg viewBox="-60 -60 120 120" className="absolute top-1/2 left-1/2 size-[120px] -translate-1/2" aria-hidden="true">
        <g stroke="#17120f" strokeOpacity="0.55" strokeWidth="5" strokeLinecap="round">{ticks(gap)}</g>
        <g stroke={colour} strokeWidth="2.5" strokeLinecap="round">{ticks(gap)}</g>
        <circle r="1.8" fill={colour} />
      </svg>
      {zoomed && gun === "longshot" && (
        // The scope: everything outside the lens goes dark.
        <div className="absolute inset-0" style={{ background: "radial-gradient(circle at 50% 50%, transparent min(36vh, 40vw), rgb(23 18 15 / 0.94) min(36.4vh, 40.4vw))" }} />
      )}
    </>
  );
}

const ticks = (gap: number) => [0, 90, 180, 270].map((turn) => <line key={turn} x1={gap} x2={gap + 7} y1="0" y2="0" transform={`rotate(${turn})`} />);

export function HitMarker({ game }: { game: Game }) {
  const hits = useStore(game.hud, (s) => s.hits);
  const kind = useStore(game.hud, (s) => s.lastHit);
  if (hits === 0) return null;
  const colour = kind === "kill" ? "#ff5b3a" : kind === "head" ? "#ffcf87" : "#fff8ea";
  return (
    <svg key={hits} viewBox="-20 -20 40 40" className={`absolute top-1/2 left-1/2 -translate-1/2 ${kind === "kill" ? "size-14" : "size-10"}`} aria-hidden="true">
      <g className="origin-center animate-hit" stroke={colour} strokeWidth={kind === "body" ? 2.6 : 3.8} strokeLinecap="round">
        {[45, 135, 225, 315].map((turn) => <line key={turn} x1="7" x2="15" y1="0" y2="0" transform={`rotate(${turn})`} />)}
      </g>
    </svg>
  );
}

/** Red at the edge the damage came from. */
export function HurtEdge({ game }: { game: Game }) {
  const hurts = useStore(game.hud, (s) => s.hurts);
  const angle = useStore(game.hud, (s) => s.hurtAngle);
  if (hurts === 0) return null;
  return (
    <div key={hurts} className="absolute inset-0 animate-hurt" aria-hidden="true">
      <div className="absolute inset-0" style={{ background: "radial-gradient(ellipse at center, transparent 58%, rgb(190 38 16 / 0.42) 100%)" }} />
      {angle !== null && (
        <svg viewBox="-100 -100 200 200" className="absolute top-1/2 left-1/2 size-64 -translate-1/2">
          <path d="M-26 -84A88 88 0 0 1 26 -84L20 -72A75 75 0 0 0 -20 -72Z" fill="#ff5b3a" transform={`rotate(${(angle * 180) / Math.PI})`} />
        </svg>
      )}
    </div>
  );
}

/** Health as one big number. It stays away while nothing can hurt you. */
export function Vitals({ game }: { game: Game }) {
  const health = useStore(game.hud, (s) => s.health);
  const shield = useStore(game.hud, (s) => s.shield);
  const safety = useStore(game.hud, (s) => s.safety);
  const dead = useStore(game.hud, (s) => s.dead);
  if (dead || (safety !== "exposed" && health >= 100)) return null;
  const low = health <= 35;
  return (
    <div className="plate animate-fade rounded-2xl px-4 pt-2 pb-3" role="img" aria-label={`Health ${health}, shield ${shield}`}>
      <p className={`numerals text-[2.5rem] leading-none font-extrabold ${low ? "text-danger" : ""}`}>{health}</p>
      <div className="mt-2 flex h-1.5 w-36 gap-1">
        <div className="relative flex-[2] overflow-hidden rounded-full bg-paper/20">
          <div className={`absolute inset-0 origin-left transition-transform duration-150 ${low ? "bg-danger" : "bg-paper"}`} style={{ transform: `scaleX(${health / 100})` }} />
        </div>
        <div className="relative flex-1 overflow-hidden rounded-full bg-paper/20">
          <div className="absolute inset-0 origin-left bg-shield transition-transform duration-150" style={{ transform: `scaleX(${shield / 50})` }} />
        </div>
      </div>
    </div>
  );
}

export function Ammo({ game }: { game: Game }) {
  const gun = useStore(game.hud, (s) => s.gun);
  const safety = useStore(game.hud, (s) => s.safety);
  const dead = useStore(game.hud, (s) => s.dead);
  if (!gun || dead || safety !== "exposed") return null;
  return (
    <div className="plate numerals animate-fade rounded-2xl px-4 pt-2 pb-2.5 text-right">
      <p className="flex items-baseline justify-end gap-2">
        <span className={`text-[2.5rem] leading-none font-extrabold ${gun.rounds === 0 ? "text-danger" : ""}`}>{gun.rounds}</span>
        <span className="text-lg text-paper/65">{Number.isFinite(gun.spare) ? gun.spare : "∞"}</span>
      </p>
      <p className="mt-1 text-[0.9375rem] font-semibold">{gun.reloading ? "Reloading" : gun.name}</p>
    </div>
  );
}
