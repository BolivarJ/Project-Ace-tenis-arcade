export type Hair = 'short' | 'bun' | 'afro' | 'pony' | 'visor' | 'cap' | 'bald';
export interface Look { skin: string; hair: Hair; hairColor: string; height: number; bulk: number; beard?: boolean }
export const LOOKS: Record<string, Look> = {
  mara: { skin: '#c98d66', hair: 'pony', hairColor: '#3b2219', height: 1, bulk: 1 },
  bruno: { skin: '#e8b896', hair: 'short', hairColor: '#7a4a25', height: 1.05, bulk: 1.18, beard: true },
  yuki: { skin: '#f0c9a8', hair: 'bun', hairColor: '#1d1b22', height: 0.94, bulk: 0.92 },
  kofi: { skin: '#6b4230', hair: 'afro', hairColor: '#17110f', height: 1.09, bulk: 1 },
  ines: { skin: '#a8714d', hair: 'visor', hairColor: '#54301c', height: 0.99, bulk: 0.95 },
  theo: { skin: '#d9a47e', hair: 'cap', hairColor: '#c9a24a', height: 1.01, bulk: 1.05 },
};
export interface Outfit { en: string; es: string; shirt: string; trim: string; shorts: string; shoes: string; racket: string }
export const OUTFITS: Outfit[] = [
  { en: 'Coral', es: 'Coral', shirt: '#f2553d', trim: '#fff6ea', shorts: '#23324f', shoes: '#fff6ea', racket: '#f2553d' },
  { en: 'Lagoon', es: 'Laguna', shirt: '#12a5a0', trim: '#fff6ea', shorts: '#fff6ea', shoes: '#0c5f6b', racket: '#12a5a0' },
  { en: 'Club white', es: 'Blanco club', shirt: '#f7f4ec', trim: '#2f7a4d', shorts: '#f7f4ec', shoes: '#f7f4ec', racket: '#2f7a4d' },
  { en: 'Marigold', es: 'Caléndula', shirt: '#f5a81c', trim: '#5b2a6e', shorts: '#5b2a6e', shoes: '#fff6ea', racket: '#5b2a6e' },
  { en: 'Ink', es: 'Tinta', shirt: '#273257', trim: '#ff8fa8', shorts: '#171d36', shoes: '#ff8fa8', racket: '#ff8fa8' },
];
