import type { SurfaceId } from '../engine/constants.ts';
export interface Theme {
  en: string; es: string; venue: string; enNote: string; esNote: string;
  court: string; courtAlt: string; apron: string; dust: string;
  sky: [string, string, string]; sun: string; sunPos: [number, number, number]; sunPower: number; hemi: [string, string, number];
  stand: string; seat: string; wall: string; crowd: string[]; flood: number; exposure: number; scenery: 'city' | 'cypress' | 'garden';
}
export const THEMES: Record<SurfaceId, Theme> = {
  hard: {
    en: 'Hard court', es: 'Pista dura', venue: 'Skyline Arena', enNote: 'Even bounce, medium pace', esNote: 'Bote regular, ritmo medio',
    court: '#2f6fd0', courtAlt: '#2f6fd0', apron: '#1f8f86', dust: '#cfe3ff',
    sky: ['#2b3a7e', '#c77aa0', '#ffc48a'], sun: '#ffdcb0', sunPos: [-16, 21, 9], sunPower: 2.7, hemi: ['#b9c6ff', '#3f6f86', 1.35],
    stand: '#39457f', seat: '#4b5aa2', wall: '#1c2857', crowd: ['#f2553d', '#ffd166', '#f7f4ec', '#4cc9c0', '#8ea2ff', '#ff9fb2', '#35406f'], flood: 1, exposure: 1.02, scenery: 'city',
  },
  clay: {
    en: 'Clay', es: 'Arcilla', venue: 'Terra Rossa', enNote: 'High bounce, long rallies', esNote: 'Bote alto, peloteos largos',
    court: '#cf6a3c', courtAlt: '#cf6a3c', apron: '#b95a33', dust: '#f0a878',
    sky: ['#4f9fd6', '#a9d8ea', '#ffe9c4'], sun: '#fff0cf', sunPos: [14, 22, 10], sunPower: 3.1, hemi: ['#dff1ff', '#b5683f', 1.25],
    stand: '#e6dcc8', seat: '#2f7a5c', wall: '#1f5a46', crowd: ['#ffffff', '#f5a81c', '#d9412f', '#2d6aa8', '#f3d9b1', '#6fae8f', '#39424e'], flood: 0, exposure: 0.95, scenery: 'cypress',
  },
  grass: {
    en: 'Grass', es: 'Hierba', venue: 'Garden Club', enNote: 'Low skid, fast points', esNote: 'Bote bajo, puntos rápidos',
    court: '#5fae4d', courtAlt: '#54a044', apron: '#3f8a41', dust: '#d6efc0',
    sky: ['#3f8fd8', '#9fd2f2', '#eaf7ff'], sun: '#fffbe8', sunPos: [-13, 25, 12], sunPower: 3, hemi: ['#e3f3ff', '#5d9450', 1.3],
    stand: '#f1ece0', seat: '#5b3f8c', wall: '#22573a', crowd: ['#ffffff', '#f4f0e2', '#9ec5e8', '#e9a6b8', '#5b3f8c', '#c9d8a0', '#3f5f8c'], flood: 0, exposure: 0.92, scenery: 'garden',
  },
};
