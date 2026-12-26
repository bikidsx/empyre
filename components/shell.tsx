"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Game, GameSettings } from "@/game/client/game";
import type { Screen } from "@/game/client/hud";
import { customPlanet, OFFICIAL_PLANETS, resolvePlanet, type PlanetSpec } from "@/shared/planet/catalog";
import { randomRecipe } from "@/shared/planet/recipe";
import { checkName } from "@/shared/room/names";
import { Character, Galaxy, Mixer, Title } from "./menus";
import { showPath } from "./navigation";
import { Play } from "./play/play";
import { DEFAULT_SETTINGS, loadSaved, store, type Saved } from "./profile";
import { fetchCounts, serverUrl, type PlanetCount } from "./server";
import { useStore } from "./use-store";
import { createHud } from "@/game/client/hud";

/** The screen you choose a planet like this one from. */
const homeOf = (id: string): Screen => (OFFICIAL_PLANETS.some((planet) => planet.id === id) ? "galaxy" : "mixer");

/** Stands in until the 3D code has loaded, so the hooks always have something to read. */
const waitingHud = createHud();
const COUNT_EVERY_MS = 8_000;

/**
 * The page. The game draws the whole picture on one canvas, and this puts the
 * right screen over it. `start` is a planet from a shared link.
 */
export function Shell({ start }: { start: string | null }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const labels = useRef<HTMLDivElement>(null);
  const surface = useRef<HTMLDivElement>(null);
  const [game, setGame] = useState<Game | null>(null);
  const [failed, setFailed] = useState(false);
  const [saved, setSaved] = useState<Saved | null>(null);
  const [spec, setSpec] = useState<PlanetSpec>(() => (start ? resolvePlanet(start) : null) ?? OFFICIAL_PLANETS[0]);
  const [counts, setCounts] = useState<PlanetCount[] | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);
  const screen = useStore(game?.hud ?? waitingHud, (s) => s.screen);

  // Load the 3D code after the page is showing.
  useEffect(() => {
    let made: Game | null = null;
    let cancelled = false;
    const mine = loadSaved();
    void import("@/game/client/game").then(({ Game: Loaded }) => {
      if (cancelled || !canvas.current || !labels.current || !surface.current) return;
      made = new Loaded({ canvas: canvas.current, labels: labels.current, surface: surface.current }, mine.settings);
      made.setLook(mine.look);
      made.start();
      // Lets the browser tests reach the game. Never set for a real site.
      if (process.env.NEXT_PUBLIC_TEST_HOOKS === "1") Object.assign(window, { empyre: made });
      setSaved(mine);
      setGame(made);
    }).catch((error: unknown) => {
      console.error(error);
      if (!cancelled) setFailed(true);
    });
    return () => {
      cancelled = true;
      made?.dispose();
    };
  }, []);

  const update = useCallback((part: Partial<Saved>) => {
    setSaved((old) => {
      if (!old) return old;
      const next = { ...old, ...part };
      store(next);
      return next;
    });
  }, []);

  const choosing = screen === "galaxy" || screen === "mixer";
  useEffect(() => {
    if (!choosing) return;
    const stop = new AbortController();
    const check = () => void fetchCounts(stop.signal).then((found) => !stop.signal.aborted && setCounts(found));
    check();
    const timer = setInterval(check, COUNT_EVERY_MS);
    return () => {
      stop.abort();
      clearInterval(timer);
    };
  }, [choosing]);

  // Back opens the menu, and Back again leaves the planet. Phones go back with a swipe
  // from the edge, right where the stick is, so the first one may be an accident.
  useEffect(() => {
    if (!game) return;
    const back = () => {
      const { screen: at, status, menuOpen, planet } = game.hud.get();
      if (at !== "play") return;
      if (status?.is === "playing" && !menuOpen) {
        showPath(`/p/${planet.id}`);
        game.openMenu(true);
      } else {
        game.leave(homeOf(planet.id));
        showPath("/", true);
      }
    };
    addEventListener("popstate", back);
    return () => removeEventListener("popstate", back);
  }, [game]);

  if (failed) return <NoGraphics />;

  const go = (to: Screen) => {
    game?.tick();
    game?.show(to);
  };
  const choose = (next: PlanetSpec) => {
    setSpec(next);
    game?.tick();
    game?.preview(next);
  };
  const live = counts !== null;
  const land = (practise: boolean) => {
    if (!game || !saved) return;
    game.wakeSound();
    showPath(`/p/${spec.id}`, screen === "play");
    game.land(spec, { name: saved.name.trim(), look: saved.look, token: saved.token }, practise ? null : serverUrl());
  };
  const leave = () => {
    game?.leave(homeOf(spec.id));
    showPath("/", true);
  };
  const changeSettings = (settings: GameSettings) => {
    update({ settings });
    game?.applySettings(settings);
  };

  return (
    <div className="absolute inset-0 overflow-hidden bg-ink">
      <canvas ref={canvas} className={`absolute inset-0 size-full transition-opacity duration-700 ${game ? "opacity-100" : "opacity-0"}`} aria-hidden="true" />
      <div ref={labels} className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true" />
      <div ref={surface} className="no-touch absolute inset-0" aria-hidden="true" />

      {(!game || !saved) && (
        <main className="absolute inset-0 grid place-items-center p-6">
          <h1 className="poster text-[clamp(3.5rem,19vw,15rem)] text-paper">Empyre</h1>
          <p className="sr-only" role="status">Loading</p>
        </main>
      )}
      {game && saved && screen === "title" && (
        <main>
          <h1 className="sr-only">Empyre</h1>
          <Title adult={saved.adult} onPlay={() => {
            game.wakeSound();
            update({ adult: true });
            go("look");
          }} />
        </main>
      )}
      {game && saved && screen === "look" && (
        <main>
          <Character
            game={game} name={saved.name} look={saved.look} error={nameError}
            onName={(name) => { update({ name }); setNameError(null); }}
            onLook={(look, greet) => { update({ look }); game.tick(); game.setLook(look, greet); }}
            onDone={() => {
              if (!checkName(saved.name)) {
                setNameError(saved.name.trim() ? "Please choose a different name." : "What should people call you?");
                return;
              }
              game.preview(spec);
              go("galaxy");
            }}
          />
        </main>
      )}
      {game && screen === "galaxy" && (
        <Galaxy
          spec={spec} counts={counts} live={live} onPick={choose} onLand={() => land(false)} onPractise={() => land(true)}
          onBack={() => {
            // Your character waits on First Light.
            game.preview(OFFICIAL_PLANETS[0], true);
            go("look");
          }}
          onMix={() => {
            const recipe = randomRecipe(Math.floor(Math.random() * 2 ** 31));
            choose(customPlanet(recipe));
            go("mixer");
          }}
        />
      )}
      {game && screen === "mixer" && (
        <Mixer
          recipe={spec.recipe} name={spec.name} live={live} onLand={() => land(!live)}
          onChange={(recipe) => choose(customPlanet(recipe))}
          onBack={() => { choose(OFFICIAL_PLANETS[0]); go("galaxy"); }}
        />
      )}
      {game && saved && screen === "play" && (
        <Play game={game} settings={saved.settings ?? DEFAULT_SETTINGS} onSettings={changeSettings} onRetry={() => land(game.hud.get().practice)} onPractise={() => land(true)} onLeave={leave} />
      )}
    </div>
  );
}

function NoGraphics() {
  return (
    <main className="absolute inset-0 flex flex-col items-start justify-end gap-5 bg-paper p-6 text-ink sm:p-12">
      <h1 className="poster text-[clamp(2.75rem,11vw,7rem)]">This browser can’t draw planets</h1>
      <p className="max-w-lg text-lg text-ink-soft">Empyre needs WebGL 2. Try a current version of Chrome, Safari, Firefox or Edge, or turn on hardware acceleration in your browser’s settings.</p>
    </main>
  );
}
