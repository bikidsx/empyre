/** How a character looks. Head, face, top and bottom are chosen separately, each with its own colour. */
export interface Look {
  skin: number;
  /** Hair or headgear. */
  head: number;
  hairColour: number;
  face: number;
  top: number;
  topColour: number;
  bottom: number;
  bottomColour: number;
  /** Colour of the suit's lights. */
  glow: number;
}

export const HEAD_NAMES = ["Shaved", "Short", "Bob", "Mohawk", "Afro", "Beanie", "Bun", "Helmet", "Long", "Locs", "Cap", "Headphones"] as const;
export const FACE_NAMES = ["Calm", "Grin", "Freckles", "Beard", "Glasses", "Shades", "Lashes", "Paint"] as const;
export const TOP_NAMES = ["Flight suit", "Bomber", "Hoodie", "Puffer", "T-shirt", "Armour", "Poncho", "Racer"] as const;
export const BOTTOM_NAMES = ["Flight suit", "Jeans", "Cargo", "Shorts", "Joggers", "Armour", "Skirt", "Flares"] as const;

/** How many choices each part has. */
export const CHOICES: Record<keyof Look, number> = {
  skin: 8, head: HEAD_NAMES.length, hairColour: 8, face: FACE_NAMES.length, top: TOP_NAMES.length, topColour: 8,
  bottom: BOTTOM_NAMES.length, bottomColour: 8, glow: 8,
};

/**
 * Packed into one number of 28 bits. The lowest 15 are laid out as they were
 * before tops and bottoms could be chosen, so a character saved back then still
 * loads: everything newer reads as 0, which is the flight suit it had.
 */
export const LOOK_LIMIT = 2 ** 28;

export function packLook(look: Look): number {
  // Kept as the difference from the top's colour, so 0 means a matching pair.
  const contrast = (look.bottomColour - look.topColour + 8) % 8;
  return (look.glow & 7) + (look.hairColour & 7) * 2 ** 3 + (look.head & 7) * 2 ** 6 + (look.topColour & 7) * 2 ** 9 + (look.skin & 7) * 2 ** 12 +
    (look.top & 7) * 2 ** 15 + (look.bottom & 7) * 2 ** 18 + contrast * 2 ** 21 + (look.face & 7) * 2 ** 24 + (look.head >> 3 & 1) * 2 ** 27;
}

export function unpackLook(packed: number): Look {
  const whole = Math.max(0, Math.floor(packed)) % LOOK_LIMIT;
  const three = (at: number) => Math.floor(whole / 2 ** at) % 8;
  const topColour = three(9);
  return {
    glow: three(0), hairColour: three(3), topColour, skin: three(12), top: three(15), bottom: three(18), face: three(24),
    head: (three(6) + (whole >= 2 ** 27 ? 8 : 0)) % HEAD_NAMES.length,
    bottomColour: (topColour + three(21)) % 8,
  };
}

export function randomLook(random: () => number): Look {
  const look = {} as Look;
  for (const part of Object.keys(CHOICES) as (keyof Look)[]) look[part] = Math.floor(random() * CHOICES[part]);
  return look;
}
