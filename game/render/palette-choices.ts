/** The colours people can choose for their character. Kept apart from the 3D code, so menus load without it. */
export interface Choice {
  name: string;
  css: string;
}

const list = (...pairs: [string, string][]): readonly Choice[] => pairs.map(([name, css]) => ({ name, css }));

export const SKINS = list(
  ["Porcelain", "#ffd9b8"], ["Sand", "#f0b98d"], ["Honey", "#d99763"], ["Chestnut", "#b06f42"],
  ["Umber", "#7d4a2c"], ["Espresso", "#4f2f20"], ["Mint", "#8fc7a4"], ["Periwinkle", "#a9b6e8"],
);
export const CLOTHES = list(
  ["Vermilion", "#e2512e"], ["Marigold", "#f0a92b"], ["Pine", "#2f8f6b"], ["Cobalt", "#2c6fb0"],
  ["Rose", "#d95f86"], ["Cream", "#ece4d4"], ["Graphite", "#4a4f57"], ["Cocoa", "#7a4b34"],
);
export const HAIRS = list(
  ["Black", "#1d1715"], ["Brown", "#4a2c1b"], ["Copper", "#8a4b22"], ["Blond", "#e0ae55"],
  ["Silver", "#c5c2bd"], ["Red", "#d8432f"], ["Teal", "#2f9d92"], ["Pink", "#f07fa4"],
);
export const GLOWS = list(
  ["Warm", "#ffd9a0"], ["Red", "#ff5a4a"], ["Amber", "#ffb52e"], ["Green", "#5df08e"],
  ["Cyan", "#48e0e8"], ["Blue", "#5aa2ff"], ["Pink", "#ff6fae"], ["White", "#ffffff"],
);
