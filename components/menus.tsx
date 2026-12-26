"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { Game } from "@/game/client/game";
import type { Dressing } from "@/game/client/hud";
import { CLOTHES, GLOWS, HAIRS, SKINS } from "@/game/render/palette-choices";
import { customPlanet, OFFICIAL_PLANETS, type PlanetSpec } from "@/shared/planet/catalog";
import { dialWord, LAWS, nextOption, type DialId, type Law } from "@/shared/planet/dials";
import { deriveEnvironment } from "@/shared/planet/environment";
import { randomRecipe, type Recipe } from "@/shared/planet/recipe";
import { BOTTOM_NAMES, FACE_NAMES, HEAD_NAMES, packLook, randomLook, TOP_NAMES, unpackLook, type Look } from "@/shared/sim/look";
import { ArrowIcon } from "./icons";
import { PREVIEW } from "./navigation";
import type { PlanetCount } from "./server";
import { Button, IconButton, Panel } from "./ui";
import { useStore } from "./use-store";

/** Bottom sheet on a phone, a slab in the corner on a wide screen. */
const SHEET = "absolute inset-x-0 bottom-0 max-h-[62dvh] rounded-t-[1.75rem] p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))]";

// --- Title ---

export function Title({ adult, onPlay }: { adult: boolean; onPlay: () => void }) {
  return (
    <Panel label="Start" className={`${SHEET} wide:inset-x-auto wide:bottom-10 wide:left-1/2 wide:flex wide:w-[46rem] wide:max-w-[calc(100%-3rem)] wide:-translate-x-1/2 wide:items-center wide:gap-8 wide:rounded-[1.75rem] wide:p-5 wide:pl-8`}>
      <div className="wide:flex-1">
        <p className="text-[1.375rem] leading-tight font-semibold text-balance wide:text-xl">
          Tiny planets, 50 people at most. Daylight is safe. The dark side isn’t.
        </p>
      </div>
      <div className="mt-5 wide:mt-0 wide:w-60">
        <Button wide className="min-h-14 text-lg" onClick={onPlay}>{adult ? "Play" : "I’m 18 or over. Play"}</Button>
      </div>
    </Panel>
  );
}

// --- Character ---

interface Swatches {
  trait: keyof Look;
  label: string;
  list: readonly { name: string; css: string }[];
}
const PARTS: { id: Dressing; label: string; names: readonly string[]; colours: Swatches[] }[] = [
  { id: "head", label: "Head", names: HEAD_NAMES, colours: [{ trait: "hairColour", label: "Hair", list: HAIRS }] },
  { id: "face", label: "Face", names: FACE_NAMES, colours: [{ trait: "skin", label: "Skin", list: SKINS }] },
  { id: "top", label: "Top", names: TOP_NAMES, colours: [{ trait: "topColour", label: "Colour", list: CLOTHES }, { trait: "glow", label: "Lights", list: GLOWS }] },
  { id: "bottom", label: "Bottom", names: BOTTOM_NAMES, colours: [{ trait: "bottomColour", label: "Colour", list: CLOTHES }] },
];
/** Pixels across one picture, enough for a sharp phone screen. */
const PICTURE = 176;

/**
 * Pictures of you in every version of one part, side by side in one image.
 *
 * Shown as plain backgrounds, on purpose. Canvases or fades inside a tile that
 * clips its corners, inside a panel that scrolls, made Chromium stop showing the
 * 3D picture behind it on small phones.
 */
function usePictures(game: Game, part: Dressing, look: number): string | null {
  const [pictures, setPictures] = useState<{ part: Dressing; url: string } | null>(null);
  useEffect(() => {
    let cancelled = false;
    let url = "";
    // After the tab has changed on screen, because the first pictures of a part take a moment.
    const frame = requestAnimationFrame(() => {
      game.pictures(part, look, PICTURE)?.toBlob((blob) => {
        if (cancelled || !blob) return;
        url = URL.createObjectURL(blob);
        const image = new Image();
        image.src = url;
        // Swap only once it's ready, so the tiles never blink.
        void image.decode().catch(() => {}).then(() => !cancelled && setPictures({ part, url }));
      });
    });
    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
      if (url) setTimeout(() => URL.revokeObjectURL(url), 1000);
    };
  }, [game, part, look]);
  return pictures?.part === part ? pictures.url : null;
}

/** Every head, face, top or bottom, pictured on you. */
function Choices({ game, part, names, look, onPick }: {
  game: Game; part: Dressing; names: readonly string[]; look: Look; onPick: (index: number) => void;
}) {
  const row = useRef<HTMLDivElement>(null);
  // The pictures only change when something else you're wearing does.
  const pictures = usePictures(game, part, packLook({ ...look, [part]: 0 }));
  useEffect(() => {
    // Only the strip may move. scrollIntoView would drag the whole page along with it.
    const strip = row.current;
    const chosen = strip?.querySelector<HTMLElement>("[aria-pressed=true]");
    if (strip && chosen) strip.scrollLeft = chosen.offsetLeft - strip.offsetLeft - (strip.clientWidth - chosen.offsetWidth) / 2;
  }, [part]);
  return (
    <div
      ref={row} role="group" aria-label={part}
      className="-mx-6 mt-1 flex snap-x scroll-px-6 gap-2 overflow-x-auto px-6 pb-1 [scrollbar-width:none] wide:mx-0 wide:grid wide:grid-cols-4 wide:overflow-visible wide:px-0 short:-mx-2 short:flex short:overflow-x-auto short:px-2"
    >
      {names.map((name, i) => {
        const chosen = look[part] === i;
        return (
          <button
            key={name} type="button" aria-pressed={chosen} aria-label={name} title={name} onClick={() => onPick(i)}
            className={`aspect-square w-[5.25rem] shrink-0 snap-start rounded-2xl transition-[background-color,transform] duration-200 ease-settle active:scale-95 wide:w-auto short:w-[4.5rem] ${chosen ? "bg-ink" : "bg-ink/8 hover:bg-ink/14"}`}
          >
            {pictures && (
              <span
                className="block size-full rounded-2xl bg-no-repeat" aria-hidden="true"
                style={{ backgroundImage: `url(${pictures})`, backgroundSize: `${names.length * 100}% 100%`, backgroundPosition: `${(i / (names.length - 1)) * 100}% 0` }}
              />
            )}
          </button>
        );
      })}
    </div>
  );
}

export function Character({ game, name, look, error, onName, onLook, onDone }: {
  game: Game; name: string; look: number; error: string | null;
  onName: (name: string) => void; onLook: (look: number, greet?: boolean) => void; onDone: () => void;
}) {
  const dressing = useStore(game.hud, (s) => s.dressing);
  const field = useRef<HTMLInputElement>(null);
  const ids = { name: useId(), error: useId() };
  const current = unpackLook(look);
  const part = PARTS.find((p) => p.id === dressing)!;
  const change = (trait: keyof Look, value: number) => onLook(packLook({ ...current, [trait]: value }));
  useEffect(() => {
    if (error) field.current?.focus();
  }, [error]);
  // Tell the camera how much of the picture this panel covers, so you're always in the part that's left.
  const content = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const panel = content.current?.parentElement;
    if (!panel) return;
    const measure = () => {
      const beside = panel.offsetHeight > innerHeight * 0.95;
      game.coverPicture(beside ? { right: panel.offsetWidth / innerWidth, bottom: 0 } : { right: 0, bottom: panel.offsetHeight / innerHeight });
    };
    const watch = new ResizeObserver(measure);
    watch.observe(panel);
    addEventListener("resize", measure);
    measure();
    return () => {
      watch.disconnect();
      removeEventListener("resize", measure);
    };
  }, [game]);

  return (
    <Panel label="Your character" className={`${SHEET} wide:inset-y-0 wide:right-0 wide:left-auto wide:flex wide:max-h-none wide:w-[27rem] wide:flex-col wide:justify-center wide:rounded-none wide:p-10 short:p-6`}>
      {/* Not a form: some embedded pages block submitting them. */}
      <div ref={content}>
        <label htmlFor={ids.name} className="font-semibold text-ink-soft short:sr-only">Your name</label>
        <input
          ref={field} id={ids.name} value={name} maxLength={16} autoComplete="nickname" spellCheck={false} enterKeyHint="done"
          aria-invalid={error ? true : undefined} aria-describedby={error ? ids.error : undefined}
          onChange={(event) => onName(event.target.value)}
          onKeyDown={(event) => event.key === "Enter" && !event.nativeEvent.isComposing && onDone()}
          className="poster mt-1 block w-full bg-transparent pt-1 pb-2 text-[clamp(1.875rem,min(9vw,5.4dvh),3rem)] caret-flare shadow-[inset_0_-3px_0_rgb(23_18_15/0.12)] outline-none transition-shadow placeholder:text-ink/25 focus-visible:shadow-[inset_0_-3px_0_var(--color-flare)]"
          placeholder="Name"
        />
        {error && <p id={ids.error} role="alert" className="mt-1 font-medium text-flare">{error}</p>}

        <div className="mt-3 flex items-center gap-3 short:mt-1">
          <div role="tablist" aria-label="What to change" className="-ml-[min(0.5rem,1.6vw)] flex">
            {PARTS.map(({ id, label }) => (
              <button
                key={id} type="button" role="tab" aria-selected={dressing === id} onClick={() => game.dressing(id)}
                className={`min-h-11 px-[min(0.5rem,1.6vw)] text-[clamp(0.9375rem,4.4vw,1.0625rem)] font-semibold transition-colors ${dressing === id ? "text-ink" : "text-ink-soft/75 hover:text-ink"}`}
              >
                {label}
              </button>
            ))}
          </div>
          <p className="ml-auto truncate text-[clamp(0.875rem,4vw,1rem)] text-ink-soft" role="status">{part.names[current[dressing]]}</p>
        </div>
        <Choices game={game} part={dressing} names={part.names} look={current} onPick={(i) => change(dressing, i)} />

        {part.colours.map(({ trait, label, list }) => (
          <div key={trait} className="mt-3 flex items-center gap-3 short:mt-2">
            <span className="w-13 shrink-0 text-[0.9375rem] font-semibold text-ink-soft">{label}</span>
            <div role="group" aria-label={label} className="grid max-w-[21rem] flex-1 grid-cols-8 gap-1.5">
              {list.map((colour, i) => (
                <button
                  key={colour.name} type="button" aria-pressed={current[trait] === i} aria-label={colour.name} title={colour.name}
                  onClick={() => change(trait, i)} style={{ background: colour.css }}
                  className={`aspect-square transition-[border-radius,transform] duration-200 ease-settle active:scale-95 ${current[trait] === i ? "scale-[0.86] rounded-full" : "rounded-[0.625rem]"}`}
                />
              ))}
            </div>
          </div>
        ))}
        <div className="mt-5 flex gap-3 tall:[&>button]:px-4 short:mt-3">
          <Button tone="quiet" onClick={() => onLook(packLook(randomLook(Math.random)), true)}>Shuffle</Button>
          <Button className="flex-1" onClick={onDone}>Choose a planet</Button>
        </div>
      </div>
    </Panel>
  );
}

// --- Choosing a planet ---

const LAW_WORDS: Record<Law, { name: string; text: string; colour: string }> = {
  haven: { name: "Haven", text: "No weapons. Talk, dance and explore.", colour: "text-safe" },
  wild: { name: "Wild", text: "Daylight protects you. On the dark side, anyone can kill you.", colour: "text-bulb" },
  warzone: { name: "Warzone", text: "Deathmatch for up to 16. First to 25 kills wins.", colour: "text-danger" },
};

export function Galaxy({ spec, counts, live, onPick, onLand, onPractise, onMix, onBack }: {
  spec: PlanetSpec; counts: PlanetCount[] | null; live: boolean;
  onPick: (spec: PlanetSpec) => void; onLand: () => void; onPractise: () => void; onMix: () => void; onBack: () => void;
}) {
  const official = OFFICIAL_PLANETS.findIndex((planet) => planet.id === spec.id);
  const law = LAW_WORDS[spec.recipe.law];
  const count = counts?.find((c) => c.id === spec.id);
  const step = (by: number) => onPick(OFFICIAL_PLANETS[(Math.max(0, official) + by + OFFICIAL_PLANETS.length) % OFFICIAL_PLANETS.length]);
  return (
    <main className="pointer-events-none absolute inset-0 flex flex-col justify-end p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] wide:justify-center wide:p-14 short:pl-24">
      <div className="pointer-events-auto absolute top-[max(1rem,env(safe-area-inset-top))] left-4 wide:top-8 wide:left-10">
        <IconButton label="Back to your character" onClick={onBack}><ArrowIcon back /></IconButton>
      </div>
      <div key={spec.id} className="animate-rise">
        <h1 className="poster text-[clamp(2.75rem,min(15vw,19dvh),8.5rem)] wide:max-w-[5ch] short:max-w-none">{spec.name}</h1>
        <p className="mt-3 max-w-sm text-lg leading-snug wide:mt-5 wide:text-xl short:mt-2 short:text-base">
          <b className={law.colour}>{law.name}.</b> {law.text}
        </p>
        <p className="numerals mt-2 min-h-6 text-paper/70 short:mt-1" role="status">
          {count ? headCount(count, spec.capacity) : live ? "" : PREVIEW ? "This preview is for one person and bots." : "Live planets can’t be reached right now. You can still practise with bots."}
        </p>
      </div>
      <div className="pointer-events-auto mt-5 flex items-center gap-3 tall:[&>button]:px-4 wide:mt-7 short:mt-3 short:[&>button]:min-h-12">
        {live && <Button tone="paper" className="min-h-14 px-8 text-lg tall:flex-1" onClick={onLand}>Land</Button>}
        <Button tone={live ? "quiet-dark" : "paper"} className={`min-h-14 ${live ? "" : "px-8 text-lg tall:flex-1"}`} onClick={onPractise}>Practise with bots</Button>
      </div>
      <nav aria-label="Planets" className="pointer-events-auto mt-5 flex items-center gap-1 wide:mt-10 short:mt-3">
        <IconButton label="Previous planet" onClick={() => step(-1)} className="-ml-1"><ArrowIcon back /></IconButton>
        <IconButton label="Next planet" onClick={() => step(1)}><ArrowIcon /></IconButton>
        <button type="button" onClick={onMix} className="min-h-11 px-3 text-lg font-semibold underline decoration-bulb decoration-2 underline-offset-[6px] hover:text-bulb">
          Make your own
        </button>
      </nav>
    </main>
  );
}

function headCount({ people, waiting }: PlanetCount, capacity: number): string {
  if (people === 0) return "Nobody’s here yet. Be the first.";
  if (waiting > 0) return `Full, with ${waiting} waiting in orbit`;
  return people === 1 ? "1 person here now" : `${people} of ${capacity} places taken`;
}

// --- The Mixer ---

const LAW_PHRASES: Record<Law, string> = { haven: "Nobody fights here.", wild: "People fight in the dark.", warzone: "Everyone fights." };
const DIAL_NAMES: Record<DialId, string> = {
  size: "Size", gravity: "Gravity", day: "Day length", sun: "Sun", air: "Air", heat: "Heat", land: "Land", liquid: "Sea",
  weather: "Weather", wind: "Wind", life: "Plants", sky: "Sky",
};

/** Twelve dials written as a sentence. Tap a word to change it, and the planet rebuilds behind the words. */
export function Mixer({ recipe, name, live, onChange, onLand, onBack }: {
  recipe: Recipe; name: string; live: boolean; onChange: (recipe: Recipe) => void; onLand: () => void; onBack: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const { dials } = recipe;
  const { traits } = deriveEnvironment(recipe);
  const word = (dial: DialId) => {
    const now = dialWord(dial, dials[dial]);
    const turn = (by: number) => onChange({ ...recipe, dials: { ...dials, [dial]: nextOption(dial, dials[dial], by) } });
    return (
      <Word label={`${DIAL_NAMES[dial]}: ${now}. Change`} onNext={() => turn(1)} onBefore={() => turn(-1)}>{now}</Word>
    );
  };
  const turnLaw = (by: number) => onChange({ ...recipe, law: LAWS[(LAWS.indexOf(recipe.law) + by + LAWS.length) % LAWS.length] });
  const copy = async () => {
    const link = `${location.origin}/p/${customPlanet(recipe).id}`;
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    } catch {
      prompt("Copy this link", link);
    }
  };

  return (
    <main className="pointer-events-none absolute inset-0 flex flex-col justify-end wide:justify-center">
      <div className="pointer-events-auto absolute top-[max(1rem,env(safe-area-inset-top))] left-4 wide:top-8 wide:left-10">
        <IconButton label="Back to planets" onClick={onBack}><ArrowIcon back /></IconButton>
      </div>
      <div className="pointer-events-auto max-h-[66dvh] overflow-y-auto overscroll-contain rounded-t-[1.75rem] scheme-light bg-paper p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] text-ink wide:ml-10 wide:max-h-[84dvh] wide:w-[34rem] wide:rounded-[1.75rem] wide:p-9 short:ml-20 short:max-h-[92dvh] short:w-[27rem] short:p-5">
        <div className="flex items-start justify-between gap-4">
          <h1 className="poster text-[clamp(1.75rem,min(8.5vw,8dvh),3.25rem)]">{name}</h1>
          {!PREVIEW && <button type="button" onClick={copy} className="-mt-1 min-h-11 shrink-0 font-semibold underline decoration-ink/25 decoration-2 underline-offset-[5px] hover:decoration-ink wide:mt-1">
            <span aria-live="polite">{copied ? "Link copied" : "Copy link"}</span>
          </button>}
        </div>
        <p className="mt-2 text-[1.1875rem] leading-[1.6] font-medium wide:mt-4 wide:text-[1.5rem] short:mt-1 short:text-[1.0938rem] short:leading-[1.5]">
          A {word("size")} world of {word("land")} and {word("liquid")}, covered in {word("life")}. It’s {word("heat")},
          with {word("gravity")} gravity and {word("air")} air. Expect {word("weather")} and {word("wind")},
          and {word("day")} under {word("sun")} and {word("sky")}.{" "}
          <Word label={`Law: ${LAW_PHRASES[recipe.law]} Change`} onNext={() => turnLaw(1)} onBefore={() => turnLaw(-1)}>{LAW_PHRASES[recipe.law]}</Word>
        </p>
        <ul className="mt-3 min-h-12 space-y-0.5 text-[0.9688rem] leading-snug text-ink-soft wide:mt-4" aria-live="polite">
          {traits.slice(0, 3).map((trait) => <li key={trait.id}>{trait.text}</li>)}
        </ul>
        <div className="mt-4 flex gap-3 wide:mt-5">
          <Button className="min-h-14 px-8 text-lg tall:flex-1" onClick={onLand}>{live ? "Land here" : "Practise here"}</Button>
          <Button tone="quiet" className="min-h-14" onClick={() => onChange(randomRecipe(Math.floor(Math.random() * 2 ** 31), recipe.law))}>Shuffle</Button>
        </div>
      </div>
    </main>
  );
}

function Word({ label, children, onNext, onBefore }: { label: string; children: string; onNext: () => void; onBefore: () => void }) {
  return (
    <button
      type="button" aria-label={label} onClick={(event) => (event.shiftKey ? onBefore() : onNext())}
      onKeyDown={(event) => {
        if (event.key === "ArrowRight" || event.key === "ArrowDown") onNext();
        else if (event.key === "ArrowLeft" || event.key === "ArrowUp") onBefore();
        else return;
        event.preventDefault();
      }}
      className="inline rounded-sm font-extrabold text-flare underline decoration-flare/35 decoration-[3px] underline-offset-[5px] transition-colors hover:decoration-flare active:text-ink"
    >
      {children}
    </button>
  );
}

