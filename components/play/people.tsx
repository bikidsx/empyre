import { useCallback, useEffect, useRef, useState } from "react";
import { CloseIcon } from "@/components/icons";
import { Button, IconButton } from "@/components/ui";
import { useStore } from "@/components/use-store";
import type { Game } from "@/game/client/game";
import type { ReportReason } from "@/shared/net/messages";
import { PAIR_ACTIONS, SOLO_ACTIONS } from "@/shared/sim/actions";

const CARD = "pointer-events-auto absolute inset-x-0 bottom-0 max-h-[80dvh] animate-rise overflow-y-auto overscroll-contain rounded-t-[1.75rem] scheme-light bg-paper p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] text-ink wide:inset-x-auto wide:top-1/2 wide:right-8 wide:bottom-auto wide:w-96 wide:-translate-y-1/2 wide:rounded-[1.75rem]";

const REASONS: Record<ReportReason, string> = {
  harassment: "Harassing or threatening me", sexual: "Unwanted sexual messages", minor: "They seem to be under 18",
  hate: "Hate or slurs", scam: "Scam or spam", cheating: "Cheating",
};

/** Closes a panel with Esc, or with the key that opened it. While you're steering, the keys belong to the game. */
function useCloseKeys(game: Game, open: boolean, key: string, close: () => void) {
  useEffect(() => {
    if (!open) return;
    const pressed = (event: KeyboardEvent) => {
      if (game.controls.enabled || event.repeat || (event.code !== "Escape" && event.code !== key)) return;
      event.preventDefault();
      close();
    };
    addEventListener("keydown", pressed);
    return () => removeEventListener("keydown", pressed);
  }, [game, open, key, close]);
}

export function PersonPanel({ game }: { game: Game }) {
  const person = useStore(game.hud, (s) => s.person);
  if (!person) return null;
  return <Card key={person.id} game={game} person={person} />;
}

function Card({ game, person }: { game: Game; person: NonNullable<ReturnType<Game["hud"]["get"]>["person"]> }) {
  const [reporting, setReporting] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), [reporting]);
  const { id, name, bot, close, blocked, canFly, gone } = person;
  useCloseKeys(game, true, "KeyE", useCallback(() => game.closePerson(), [game]));
  const then = (run: () => void) => () => {
    run();
    game.closePerson();
  };
  return (
    <section aria-label={name} className={CARD}>
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 ref={heading} tabIndex={-1} className="poster text-[2.5rem] outline-none [overflow-wrap:anywhere]">{reporting ? `Report ${name}` : name}</h2>
          {!reporting && bot && <p className="mt-1 text-ink-soft">A bot. It leaves when more people land.</p>}
          {!reporting && gone && <p className="mt-1 text-ink-soft">They’ve left. You can still block or report them.</p>}
        </div>
        <IconButton label="Close" tone="quiet" onClick={() => game.closePerson()}><CloseIcon /></IconButton>
      </div>

      {reporting ? (
        <>
          <p className="mt-2 text-ink-soft">We’ll see what was said just before this. You won’t see their messages any more.</p>
          <div className="mt-4 grid gap-2">
            {(Object.keys(REASONS) as ReportReason[]).map((reason) => (
              <Button key={reason} tone="quiet" className="rounded-2xl text-left" onClick={then(() => game.report(id, reason))}>{REASONS[reason]}</Button>
            ))}
            <Button tone="quiet" className="mt-1 bg-transparent" onClick={() => setReporting(false)}>Go back</Button>
          </div>
        </>
      ) : (
        <>
          {!blocked && !gone && (
            <>
              <div className="mt-5 grid grid-cols-2 gap-2">
                {PAIR_ACTIONS.map((action) => (
                  <Button key={action.id} tone="quiet" className="rounded-2xl" disabled={!close} onClick={then(() => game.act(action.id, id))}>{action.label}</Button>
                ))}
              </div>
              <p className="mt-2 text-[0.9375rem] text-ink-soft">
                {close ? "They’ll be asked before a high five, hug or kiss." : canFly ? "You’re too far apart for these. Teleport over first." : "Walk up to them first."}
              </p>
              {canFly && !close && <Button wide className="mt-3" onClick={then(() => game.flyTo(id))}>Teleport to {name}</Button>}
            </>
          )}
          {!bot && (
            <div className="mt-5 flex gap-2">
              <Button tone="quiet" className="flex-1" onClick={() => game.block(id, !blocked)}>{blocked ? "Unblock" : "Block"}</Button>
              <Button tone="quiet" className="flex-1" onClick={() => setReporting(true)}>Report</Button>
            </div>
          )}
        </>
      )}
    </section>
  );
}

export function ActionsPanel({ game }: { game: Game }) {
  const open = useStore(game.hud, (s) => s.actionsOpen);
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (open) first.current?.focus({ preventScroll: true });
  }, [open]);
  useCloseKeys(game, open, "KeyG", useCallback(() => game.openActions(false), [game]));
  if (!open) return null;
  return (
    <section aria-label="Actions" className={CARD}>
      <div className="flex items-center justify-between">
        <h2 className="poster text-[2rem]">Do something</h2>
        <IconButton label="Close" tone="quiet" onClick={() => game.openActions(false)}><CloseIcon /></IconButton>
      </div>
      <div className="mt-4 grid grid-cols-2 gap-2">
        {SOLO_ACTIONS.map((action, i) => (
          <Button
            key={action.id} ref={i === 0 ? first : undefined} tone="quiet" className="rounded-2xl"
            onClick={() => { game.act(action.id); game.openActions(false); }}
          >
            {action.label}
          </Button>
        ))}
      </div>
      <p className="mt-3 text-[0.9375rem] text-ink-soft">Tap a person to hug, high-five or slap them.</p>
    </section>
  );
}

/** Someone wants to hug, kiss or high-five you. Nothing happens unless you say yes. */
export function Ask({ game }: { game: Game }) {
  const ask = useStore(game.hud, (s) => s.ask);
  useEffect(() => {
    if (!ask) return;
    const timer = setTimeout(() => game.hud.get().ask === ask && game.hud.set({ ask: null }), 9_800);
    const key = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLInputElement) return;
      if (event.code === "KeyY") game.answer(true);
      if (event.code === "KeyN") game.answer(false);
    };
    addEventListener("keydown", key);
    return () => {
      clearTimeout(timer);
      removeEventListener("keydown", key);
    };
  }, [ask, game]);
  if (!ask) return null;
  return (
    <div role="alertdialog" aria-label={`${ask.name} ${ask.question}`} className="pointer-events-auto absolute top-[22%] left-1/2 w-[min(22rem,calc(100%-2rem))] -translate-x-1/2">
      <div className="animate-rise rounded-[1.5rem] scheme-light bg-paper p-4 text-ink">
        <p className="px-1 text-xl leading-tight font-bold">{ask.name} {ask.question}</p>
        <div className="mt-3 flex gap-2">
          <Button className="flex-1" onClick={() => game.answer(true)}>Yes<Key>Y</Key></Button>
          <Button tone="quiet" className="flex-1" onClick={() => game.answer(false)}>No thanks<Key>N</Key></Button>
        </div>
      </div>
    </div>
  );
}

const Key = ({ children }: { children: string }) => <kbd className="ml-2 hidden font-sans text-[0.8em] opacity-55 pointer-fine:inline">{children}</kbd>;
