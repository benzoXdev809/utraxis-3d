/**
 * =============================================================================
 * Presentation Film: the cut
 * =============================================================================
 *
 * What is seen and when, in seconds. The music has two beats per second, and
 * every shot starts on one: `score.ts` reads this list to place its accents.
 */

export interface Shot {
  id: string;
  from: number;
  to: number;
  /** How hard the music lands on it: 0 nothing, 1 a beat, 2 an impact */
  hit: 0 | 1 | 2;
}

const lengths: [string, number, Shot["hit"]][] = [
  ["open", 3, 0],
  ["idea", 4, 2],
  ["sketch", 2, 1],
  ["pixels", 2, 1],
  ["picture", 2, 1],
  ["logo", 2, 1],
  ["bigger", 2, 0],
  ["cathedral", 8, 2],
  ["apart", 4, 1],
  ["materials", 6, 2],
  ["mosaic", 4, 1],
  ["editor", 6, 2],
  ["print", 2, 1],
  ["film", 2, 1],
  ["ship", 2, 1],
  ["free", 2, 0],
  ["end", 6, 2],
];

let clock = 0;
export const SHOTS: Shot[] = lengths.map(([id, length, hit]) => ({ id, from: clock, to: (clock += length), hit }));
export const LENGTH = clock;
export const shotOf = (id: string) => SHOTS.find((shot) => shot.id === id)!;
