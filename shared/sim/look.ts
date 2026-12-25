/** How a character looks. Eight choices each, packed into 15 bits. */
export interface Look {
  skin: number;
  suit: number;
  hair: number;
  hairColour: number;
  /** Colour of the suit's lights. */
  glow: number;
}

export const LOOK_CHOICES = 8;
export const HAIR_NAMES = ["Shaved", "Short", "Bob", "Mohawk", "Afro", "Beanie", "Bun", "Helmet"] as const;

const FIELDS = ["skin", "suit", "hair", "hairColour", "glow"] as const;

export const packLook = (look: Look): number =>
  FIELDS.reduce((packed, field) => packed * LOOK_CHOICES + (look[field] & 7), 0);

export function unpackLook(packed: number): Look {
  const look = {} as Look;
  let rest = Math.max(0, Math.floor(packed)) % LOOK_CHOICES ** FIELDS.length;
  for (const field of [...FIELDS].reverse()) {
    look[field] = rest % LOOK_CHOICES;
    rest = Math.floor(rest / LOOK_CHOICES);
  }
  return look;
}

export const LOOK_LIMIT = LOOK_CHOICES ** FIELDS.length;

export function randomLook(random: () => number): Look {
  const pick = () => Math.floor(random() * LOOK_CHOICES);
  return { skin: pick(), suit: pick(), hair: pick(), hairColour: pick(), glow: pick() };
}
