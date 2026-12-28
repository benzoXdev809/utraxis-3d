import { describe, expect, it } from "vitest";
import { recognizeShape, type ShapeKind } from "@/lib/shape-recognition";

type Point = [number, number];

/** The same "shaky hand" every time */
function random(seed: number) {
  let state = seed * 7919 + 1;
  return () => {
    state = (state * 16807) % 2147483647;
    return state / 2147483647 - 0.5;
  };
}

/** A line through `corners` as a hand would draw it: uneven, shaky, not quite closed */
function hand(corners: Point[], closed: boolean, seed: number, shake = 7): number[] {
  const next = random(seed);
  const points: number[] = [];
  const path = closed ? [...corners, corners[0]] : corners;
  for (let i = 1; i < path.length; i++) {
    const [ax, ay] = path[i - 1];
    const [bx, by] = path[i];
    const steps = Math.max(3, Math.round(Math.hypot(bx - ax, by - ay) / (14 + 8 * (next() + 0.5))));
    // A side bows a little
    const bow = next() * shake * 1.5;
    const length = Math.hypot(bx - ax, by - ay) || 1;
    for (let k = 0; k < steps; k++) {
      const t = k / steps;
      const out = Math.sin(t * Math.PI) * bow;
      points.push(
        ax + (bx - ax) * t - ((by - ay) / length) * out + next() * shake,
        ay + (by - ay) * t + ((bx - ax) / length) * out + next() * shake
      );
    }
  }
  const [x, y] = path[path.length - 1];
  points.push(x + next() * shake * 2, y + next() * shake * 2);
  return points;
}

const around = (count: number, radius: (i: number) => number, turn = -Math.PI / 2, rx = 1, ry = 1, tilt = 0): Point[] =>
  Array.from({ length: count }, (_, i) => {
    const angle = turn + (i * 2 * Math.PI) / count;
    const [x, y] = [radius(i) * rx * Math.cos(angle), radius(i) * ry * Math.sin(angle)];
    return [500 + x * Math.cos(tilt) - y * Math.sin(tilt), 500 + x * Math.sin(tilt) + y * Math.cos(tilt)];
  });

const box = (w: number, h: number, tilt = 0): Point[] =>
  ([[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]] as Point[])
    .map(([x, y]) => [500 + x * Math.cos(tilt) - y * Math.sin(tilt), 500 + x * Math.sin(tilt) + y * Math.cos(tilt)]);

const SEEDS = Array.from({ length: 25 }, (_, i) => i + 1);

/** The share of 25 drawings of a shape that are recognized as it */
function rate(kind: ShapeKind, draw: (seed: number) => number[]) {
  const found = SEEDS.map((seed) => recognizeShape(draw(seed))?.kind ?? "none");
  const wrong = found.filter((value) => value !== kind);
  return { rate: 1 - wrong.length / SEEDS.length, wrong };
}

describe("shapes drawn by hand", () => {
  const cases: [string, ShapeKind, (seed: number) => number[]][] = [
    ["a line", "line", (s) => hand([[120, 300], [800, 520]], false, s)],
    ["a circle", "circle", (s) => hand(around(48, () => 250, s), true, s)],
    ["a small circle", "circle", (s) => hand(around(32, () => 70, s), true, s, 4)],
    ["a flat ellipse", "ellipse", (s) => hand(around(48, () => 1, s, 330, 150), true, s)],
    ["a tilted ellipse", "ellipse", (s) => hand(around(48, () => 1, s, 300, 160, 0.6), true, s)],
    ["a square", "square", (s) => hand(box(420, 420), true, s)],
    ["a rectangle", "rectangle", (s) => hand(box(560, 300), true, s)],
    ["a tilted rectangle", "rectangle", (s) => hand(box(500, 260, 0.45), true, s)],
    ["a triangle", "triangle", (s) => hand([[500, 180], [810, 720], [190, 720]], true, s)],
    ["a lopsided triangle", "triangle", (s) => hand([[200, 250], [820, 420], [330, 780]], true, s)],
    ["a pentagon", "polygon", (s) => hand(around(5, () => 300), true, s)],
    ["a hexagon", "polygon", (s) => hand(around(6, () => 310), true, s)],
    ["a star", "star", (s) => hand(around(10, (i) => (i % 2 ? 140 : 340)), true, s)],
  ];

  it.each(cases)("recognizes %s", (_name, kind, draw) => {
    const result = rate(kind, draw);
    expect(result.rate, `taken for ${result.wrong.join(", ")}`).toBeGreaterThanOrEqual(0.92);
  });
});

describe("drawings that are not shapes", () => {
  const curve = (at: (t: number) => Point, count = 80) =>
    Array.from({ length: count + 1 }, (_, i) => at(i / count)).flat();

  const cases: [string, number[]][] = [
    ["an S", curve((t) => [500 + 200 * Math.sin(t * Math.PI * 2), 150 + 700 * t])],
    ["a spiral", curve((t) => [500 + (60 + 300 * t) * Math.cos(t * 12), 500 + (60 + 300 * t) * Math.sin(t * 12)], 160)],
    ["a zigzag", hand([[100, 400], [250, 600], [400, 400], [550, 600], [700, 400]], false, 3)],
    ["a corner", hand([[200, 200], [200, 700], [700, 700]], false, 3)],
    ["a blob", curve((t) => {
      const radius = 260 * (1 + 0.3 * Math.sin(t * Math.PI * 6));
      return [500 + radius * Math.cos(t * Math.PI * 2), 500 + radius * Math.sin(t * Math.PI * 2)];
    })],
    ["a heart", curve((t) => {
      const a = t * Math.PI * 2;
      return [
        500 + 16 * Math.sin(a) ** 3 * 18,
        500 - (13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a)) * 18,
      ];
    })],
    ["a tiny mark", [500, 500, 505, 508, 512, 503]],
    ["a click", [500, 500]],
  ];

  it.each(cases)("leaves %s as drawn", (_name, points) => {
    expect(recognizeShape(points)).toBeNull();
  });
});

describe("what comes out", () => {
  it("levels a nearly level line and keeps its length", () => {
    const { points } = recognizeShape(hand([[100, 500], [800, 520]], false, 1, 2))!;
    expect(points[1]).toBeCloseTo(points[3], 0);
    expect(points[2] - points[0]).toBeGreaterThan(690);
  });

  it("gives a square equal sides, level when it nearly was", () => {
    const { tool, points } = recognizeShape(hand(box(400, 400, 0.04), true, 2))!;
    expect(tool).toBe("rect");
    expect(points[2] - points[0]).toBeCloseTo(points[3] - points[1], 0);
    expect(points[2] - points[0]).toBeGreaterThan(375);
    expect(points[2] - points[0]).toBeLessThan(425);
  });

  it("keeps the turn of a tilted rectangle", () => {
    const { tool, points } = recognizeShape(hand(box(500, 260, 0.45), true, 4))!;
    expect(tool).toBe("poly");
    expect(points).toHaveLength(8);
    const slopes = [0, 2, 4, 6].map((i) => Math.atan2(points[(i + 3) % 8] - points[i + 1], points[(i + 2) % 8] - points[i]));
    const tilts = slopes.map((slope) => slope - Math.round(slope / (Math.PI / 2)) * (Math.PI / 2));
    for (const tilt of tilts) expect(tilt).toBeCloseTo(0.45, 1);
  });

  it("closes a shape that runs past its start", () => {
    const circle = hand(around(48, () => 250), true, 5);
    expect(recognizeShape([...circle, ...circle.slice(0, 16)])?.kind).toBe("circle");
  });

  it("reads a free shape as closed even with its ends apart", () => {
    const open = hand([[200, 200], [700, 200], [700, 700], [200, 700], [200, 420]], false, 6);
    expect(recognizeShape(open)).toBeNull();
    expect(recognizeShape(open, true)?.kind).toBe("square");
  });
});
