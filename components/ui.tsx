import type { ComponentProps, ReactNode } from "react";

type Tone = "ink" | "paper" | "quiet" | "quiet-dark" | "flare";

const TONES: Record<Tone, string> = {
  ink: "bg-ink text-paper hover:bg-[#2d2520]",
  paper: "scheme-light bg-paper text-ink hover:bg-white",
  quiet: "bg-ink/9 text-ink hover:bg-ink/15",
  "quiet-dark": "bg-paper/14 text-paper hover:bg-paper/22",
  flare: "bg-flare text-white hover:bg-[#b93414]",
};

export function Button({ tone = "ink", wide, className = "", ...rest }: ComponentProps<"button"> & { tone?: Tone; wide?: boolean }) {
  return (
    <button
      type="button"
      {...rest}
      className={`min-h-12 rounded-full px-6 py-3 text-[1.0625rem] leading-tight font-semibold transition-[background-color,transform,opacity] duration-150 active:scale-[0.97] disabled:opacity-40 ${TONES[tone]} ${wide ? "w-full" : ""} ${className}`}
    />
  );
}

export function IconButton({ label, children, className = "", tone = "quiet-dark", ...rest }: ComponentProps<"button"> & { label: string; tone?: Tone }) {
  return (
    <button
      type="button"
      aria-label={label}
      {...rest}
      className={`grid size-11 shrink-0 place-items-center rounded-full transition-[background-color,transform] duration-150 active:scale-[0.94] ${TONES[tone]} ${className}`}
    >
      {children}
    </button>
  );
}

/** The cream panel every menu sits on: along the bottom of a phone, beside the picture on a wide screen. */
export function Panel({ children, className = "", label }: { children: ReactNode; className?: string; label?: string }) {
  return (
    <section
      aria-label={label}
      className={`pointer-events-auto animate-rise overflow-y-auto overscroll-contain scheme-light bg-paper text-ink ${className}`}
    >
      {children}
    </section>
  );
}
