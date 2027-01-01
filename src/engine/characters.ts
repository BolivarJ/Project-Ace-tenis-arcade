/** Gameplay stats only; looks live in render/looks.ts. 1 = average. */
export interface Stats { power: number; speed: number; control: number; spin: number; reach: number }
export interface CharacterDef { id: string; name: string; stats: Stats; en: string; es: string }

export const CHARACTERS: CharacterDef[] = [
  { id: 'mara', name: 'Mara', en: 'All-rounder', es: 'Equilibrio', stats: { power: 1, speed: 1, control: 1, spin: 1, reach: 1 } },
  { id: 'bruno', name: 'Bruno', en: 'Big hitter', es: 'Pegada', stats: { power: 1.14, speed: 0.9, control: 0.9, spin: 0.9, reach: 1.06 } },
  { id: 'yuki', name: 'Yuki', en: 'Court sprinter', es: 'Velocidad', stats: { power: 0.92, speed: 1.15, control: 1, spin: 1, reach: 0.96 } },
  { id: 'kofi', name: 'Kofi', en: 'Net reach', es: 'Alcance', stats: { power: 1.03, speed: 0.97, control: 0.97, spin: 0.9, reach: 1.15 } },
  { id: 'ines', name: 'Inés', en: 'Line painter', es: 'Precisión', stats: { power: 0.95, speed: 1, control: 1.18, spin: 1, reach: 0.98 } },
  { id: 'theo', name: 'Theo', en: 'Heavy topspin', es: 'Efecto', stats: { power: 1, speed: 1.02, control: 0.96, spin: 1.35, reach: 1 } },
];
export const characterById = (id: string) => CHARACTERS.find((c) => c.id === id) ?? CHARACTERS[0]!;
