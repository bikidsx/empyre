import { useEffect, useRef, useState } from "react";
import { ChatIcon } from "@/components/icons";
import { Button, IconButton } from "@/components/ui";
import { useStore } from "@/components/use-store";
import type { Game } from "@/game/client/game";
import type { ChatLine } from "@/game/client/hud";
import { MAX_CHAT_LENGTH } from "@/shared/net/messages";

const SHOWN = 6;
/** Lines fade from the quiet view after this long. All of them return when you open the chat. */
const LINGER_MS = 14_000;

function Line({ game, line }: { game: Game; line: ChatLine }) {
  if (line.kind !== "say") {
    return <p className={`leading-snug ${line.kind === "notice" ? "font-semibold text-bulb" : "text-paper/75"}`}>{line.text}</p>;
  }
  const { from } = line;
  const name = (
    <>
      <i className="inline-block h-[0.62em] w-[0.62em] rounded-[3px]" style={{ background: line.color }} aria-hidden="true" />
      {line.name}
    </>
  );
  const look = "mr-1.5 inline-flex items-baseline gap-1.5 font-bold";
  return (
    <p className="leading-snug [overflow-wrap:anywhere]">
      {from === null || line.mine ? <b className={look}>{name}</b> : (
        <button type="button" onClick={() => game.openPerson(from)} className={`pointer-events-auto -my-1 py-1 ${look}`}>{name}</button>
      )}
      {line.text}
    </p>
  );
}

export function Chat({ game }: { game: Game }) {
  const chat = useStore(game.hud, (s) => s.chat);
  const typing = useStore(game.hud, (s) => s.typing);
  const touch = useStore(game.hud, (s) => s.touch);
  const [quietFrom, setQuietFrom] = useState(0);
  const log = useRef<HTMLDivElement>(null);
  const last = chat.at(-1)?.key ?? 0;

  useEffect(() => {
    const timer = setTimeout(() => setQuietFrom(last), LINGER_MS);
    return () => clearTimeout(timer);
  }, [last]);
  useEffect(() => {
    if (typing) log.current?.scrollTo({ top: log.current.scrollHeight });
  }, [typing, last]);

  const lines = typing ? chat : chat.filter((line) => line.key > quietFrom).slice(touch ? -4 : -SHOWN);
  return (
    <div className="flex w-full max-w-[25rem] flex-col gap-2">
      <div
        ref={log} role="log" aria-label="Chat" aria-live="polite" tabIndex={typing ? 0 : -1}
        className={`flex flex-col gap-1 rounded-2xl text-[0.9688rem] ${lines.length ? "plate px-3.5 py-2.5" : ""} ${typing ? "pointer-events-auto max-h-[38dvh] min-h-24 overflow-y-auto overscroll-contain" : ""}`}
      >
        {typing && chat.length === 0 && <p className="text-paper/75">Everyone on the planet sees what you say.</p>}
        {lines.map((line) => <Line key={line.key} game={game} line={line} />)}
      </div>
      {typing ? <Composer game={game} /> : (
        <div className={`pointer-events-auto ${touch ? "hidden" : ""}`}>
          <IconButton label="Chat" onClick={() => game.setTyping(true)} className="plate"><ChatIcon /></IconButton>
        </div>
      )}
    </div>
  );
}

function Composer({ game }: { game: Game }) {
  const [text, setText] = useState("");
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => field.current?.focus(), []);
  const send = () => {
    game.say(text);
    setText("");
    // On a keyboard, one line sends you back to the game. On a phone the chat stays open to talk.
    if (!text.trim() || !game.hud.get().touch) game.setTyping(false);
    else field.current?.focus();
  };
  // Not a form: some embedded pages block submitting them.
  return (
    <div className="pointer-events-auto flex gap-2">
      <label htmlFor="say" className="sr-only">Message</label>
      <input
        id="say" ref={field} value={text} maxLength={MAX_CHAT_LENGTH} autoComplete="off" enterKeyHint="send" placeholder="Say something"
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape") game.setTyping(false);
          // While choosing a word in Chinese or Japanese, Enter belongs to the keyboard.
          if (event.key === "Enter" && !event.nativeEvent.isComposing) send();
        }}
        className="min-h-12 min-w-0 flex-1 rounded-full bg-paper px-5 text-base text-ink caret-flare placeholder:text-ink-soft"
      />
      <Button tone="flare" onClick={send}>{text.trim() ? "Send" : "Close"}</Button>
    </div>
  );
}
