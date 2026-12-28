/**
 * =============================================================================
 * Lines to Follow
 * =============================================================================
 *
 * The lines that a shape can be laid along: ready-made ones, and the cleaning
 * of a line drawn by hand. A line is x and y in turn, from -1 to 1, y upwards,
 * and is read from its first point to its last.
 */

/** Points kept for a line: enough for a spiral, few enough to stay a small file */
export const LINE_POINTS = 48;

const round = (value: number) => Math.round(Math.min(1, Math.max(-1, value)) * 1000) / 1000;

const trace = (at: (t: number) => [number, number]) =>
  Array.from({ length: LINE_POINTS }, (_, i) => at(i / (LINE_POINTS - 1)).map(round)).flat();

const TURN = Math.PI * 2;

/**
 * Closed lines start at the bottom and run clockwise, so that text reads upright
 * on top. `size` is the length of the line that suits each, relative to the
 * width of the shape: a line that turns a lot needs more room.
 */
export const LINE_PRESETS: { name: string; points: number[]; size: number }[] = [
  { name: "S", size: 1.1, points: trace((t) => [t * 1.9 - 0.95, Math.sin((t * 2 - 1) * Math.PI) * 0.45]) },
  { name: "Arc", size: 1.05, points: trace((t) => [-Math.cos(t * Math.PI) * 0.95, Math.sin(t * Math.PI) * 0.75 - 0.35]) },
  {
    name: "Circle",
    size: 1.1,
    points: trace((t) => [Math.cos(-Math.PI / 2 - t * TURN) * 0.85, Math.sin(-Math.PI / 2 - t * TURN) * 0.85]),
  },
  {
    name: "Heart",
    size: 1.25,
    points: trace((t) => {
      const a = Math.PI + t * TURN;
      return [
        Math.sin(a) ** 3 * 0.9,
        (13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a)) / 18,
      ];
    }),
  },
  {
    name: "Spiral",
    size: 1.6,
    points: trace((t) => {
      const a = Math.PI - t * TURN * 2;
      const radius = 0.95 - t * 0.65;
      return [Math.cos(a) * radius, Math.sin(a) * radius];
    }),
  },
  {
    name: "Loop",
    size: 1.4,
    points: trace((t) => {
      const a = Math.PI + t * TURN;
      const flat = 1 + Math.sin(a) ** 2;
      return [(Math.cos(a) * 0.95) / flat, (Math.sin(a) * Math.cos(a) * 1.3) / flat];
    }),
  },
  {
    name: "Zigzag",
    size: 1.2,
    points: trace((t) => {
      const at = t * 4;
      const step = Math.abs((at % 2) - 1);
      return [t * 1.9 - 0.95, (0.5 - step) * 0.7];
    }),
  },
];

/**
 * A line drawn by hand, as evenly spaced points. Empty when it is too short to
 * be followed.
 */
export function evenLine(drawn: number[], count = LINE_POINTS): number[] {
  const lengths = [0];
  for (let i = 2; i + 1 < drawn.length; i += 2) {
    lengths.push(lengths[lengths.length - 1] + Math.hypot(drawn[i] - drawn[i - 2], drawn[i + 1] - drawn[i - 1]));
  }
  const total = lengths[lengths.length - 1];
  if (!(total > 0.1)) return [];

  const line: number[] = [];
  let segment = 1;
  for (let i = 0; i < count; i++) {
    const wanted = (total * i) / (count - 1);
    while (segment < lengths.length - 1 && lengths[segment] < wanted) segment++;
    const span = lengths[segment] - lengths[segment - 1];
    const share = span > 0 ? Math.min(1, Math.max(0, (wanted - lengths[segment - 1]) / span)) : 0;
    for (let axis = 0; axis < 2; axis++) {
      const from = drawn[(segment - 1) * 2 + axis];
      line.push(round(from + (drawn[segment * 2 + axis] - from) * share));
    }
  }
  return line;
}
