/**
 * =============================================================================
 * Shapes Tool
 * =============================================================================
 *
 * What the Shapes tool does to its list of solids: adding, copying, digging
 * and removing. No React, so that it can be tested on its own.
 */

import { Box3, Euler, Matrix4, Quaternion, Vector3, MathUtils } from "three";
import { defaultSolid, MAX_SOLIDS, nextSolidId, SOLID_SIZE } from "utraxis3d/solids";
import { PART_STRIDE } from "utraxis3d/arrange";
import type { PaintOp, PartStyles, SolidKind, SolidShape } from "utraxis3d/types";

/** A tube is a cylinder that was hollowed and opened at both ends */
export type AddKind = SolidKind | "tube";

/** Numbers per point of a painted stroke */
const POINT_SIZE = 7;
/** Space left between a new solid and the ones already there, in millimetres */
const GAP = 5;

/** Half the widths of a solid on the floor, once it is turned about the vertical. */
function halfWidth({ size, turn }: SolidShape): number {
  const angle = ((turn?.[2] ?? 0) * Math.PI) / 180;
  return (Math.abs(Math.cos(angle)) * size[0] + Math.abs(Math.sin(angle)) * size[1]) / 2;
}

/** A tube ready to be seen through: what "hollowing" looks like */
export function tube(id: number): SolidShape {
  return { ...defaultSolid("cylinder", id), wall: 4, open: "through", name: "Tube" };
}

/** Put a new solid beside the others, so it does not hide inside one. */
export function addSolid(solids: SolidShape[], kind: AddKind, art?: { svg: string; name: string }): { solids: SolidShape[]; id: number } | null {
  if (solids.length >= MAX_SOLIDS || (kind === "art" && !art?.svg)) return null;
  const id = nextSolidId(solids);
  const solid: SolidShape = kind === "tube"
    ? tube(id)
    : { ...defaultSolid(kind, id), ...(kind === "art" ? { svg: art!.svg, name: art!.name } : {}) };
  const shown = solids.filter((entry) => !entry.hidden && !entry.hole);
  if (shown.length > 0) {
    const right = Math.max(...shown.map((entry) => entry.at[0] + halfWidth(entry)));
    solid.at = [Math.round(right + GAP + halfWidth(solid)), 0, solid.at[2]];
  }
  return { solids: [...solids, solid], id };
}

/** A copy of one solid, just to the right of it. */
export function copySolid(solids: SolidShape[], id: number): { solids: SolidShape[]; id: number } | null {
  const source = solids.find((entry) => entry.id === id);
  if (!source || solids.length >= MAX_SOLIDS) return null;
  const next = nextSolidId(solids);
  const at: [number, number, number] = [Math.round((source.at[0] + halfWidth(source) * 2 + GAP) * 100) / 100, source.at[1], source.at[2]];
  return { solids: [...solids, { ...source, id: next, at, assembly: undefined }], id: next };
}

/** How a part, or the group it is linked to, is repeated */
export type Repeat =
  | { layout: "line"; count: number; step: [number, number, number] }
  /** Around the vertical through a point */
  | { layout: "circle"; count: number; center: [number, number] };

/** Whole parts that `repeatSolid` would add */
export const repeatedParts = (solids: SolidShape[], id: number, count: number) => {
  const source = solids.find((entry) => entry.id === id);
  if (!source) return 0;
  return (source.assembly === undefined ? 1 : solids.filter((entry) => entry.assembly === source.assembly).length) * (count - 1);
};

/**
 * Repeat a part along a line or around a point, with everything linked to it.
 * `count` includes the original. All the copies are linked, so that they move
 * as one. Null when there would be too many parts.
 */
export function repeatSolid(solids: SolidShape[], id: number, repeat: Repeat): { solids: SolidShape[]; id: number } | null {
  const source = solids.find((entry) => entry.id === id);
  const count = Math.round(repeat.count);
  if (!source || count < 2 || solids.length + repeatedParts(solids, id, count) > MAX_SOLIDS) return null;
  const members = solids.filter((entry) => entry.id === id || (source.assembly !== undefined && entry.assembly === source.assembly));
  const assembly = source.assembly ?? solids.reduce((highest, entry) => Math.max(highest, entry.assembly ?? -1), -1) + 1;
  const tidy = (value: number) => MathUtils.clamp(Math.round(value * 1000) / 1000 || 0, -SOLID_SIZE.max, SOLID_SIZE.max);
  let next = nextSolidId(solids);
  const copies = Array.from({ length: count - 1 }, (_, k) => members.map((entry): SolidShape => {
    if (repeat.layout === "line") {
      return { ...entry, id: next++, assembly, at: entry.at.map((value, axis) => tidy(value + repeat.step[axis] * (k + 1))) as SolidShape["at"] };
    }
    const degrees = (360 * (k + 1)) / count;
    const [cos, sin] = [Math.cos(MathUtils.degToRad(degrees)), Math.sin(MathUtils.degToRad(degrees))];
    const [x, y] = [entry.at[0] - repeat.center[0], entry.at[1] - repeat.center[1]];
    const [tx, ty, tz] = entry.turn ?? [0, 0, 0];
    return {
      ...entry,
      id: next++,
      assembly,
      at: [tidy(repeat.center[0] + x * cos - y * sin), tidy(repeat.center[1] + x * sin + y * cos), entry.at[2]],
      // The turn about the vertical comes last, so that it only adds up
      turn: [tx, ty, Math.round(((tz + degrees) % 360) * 1000) / 1000],
    };
  })).flat();
  return { solids: [...solids.map((entry) => (members.includes(entry) ? { ...entry, assembly } : entry)), ...copies], id };
}

/** A round hole right through the middle of a solid, ready to be moved or resized. */
export function digHole(solids: SolidShape[], id: number): { solids: SolidShape[]; id: number } | null {
  const source = solids.find((entry) => entry.id === id);
  if (!source || solids.length >= MAX_SOLIDS) return null;
  const next = nextSolidId(solids);
  const across = Math.max(1, Math.round(Math.min(source.size[0], source.size[1]) * 0.4));
  const hole: SolidShape = {
    ...defaultSolid("cylinder", next),
    hole: true,
    at: [...source.at],
    // Longer than the solid, so both ends come out
    size: [across, across, Math.round(source.size[2] + 6)],
    ...(source.turn ? { turn: [...source.turn] } : {}),
    // The hole of a linked part goes where the part goes
    ...(source.assembly !== undefined ? { assembly: source.assembly } : {}),
  };
  return { solids: [...solids, hole], id: next };
}

const orientation = (turn: SolidShape["turn"] = [0, 0, 0]) =>
  new Quaternion().setFromEuler(new Euler(...(turn.map(MathUtils.degToRad) as [number, number, number]), "ZYX"));

/** Turn a part, and everything linked to it around the middle of that part. */
function turnGroup(solids: SolidShape[], source: SolidShape, change: Partial<SolidShape>): SolidShape[] {
  const by = orientation(change.turn).multiply(orientation(source.turn).invert());
  const middle = new Vector3(...source.at);
  const tidy = (value: number) => Math.round(value * 1e4) / 1e4 || 0;
  const turned = new Map(solids.filter((entry) => entry !== source && entry.assembly === source.assembly).map((entry) => {
    const at = new Vector3(...entry.at).sub(middle).applyQuaternion(by).add(middle).toArray().map(tidy) as SolidShape["at"];
    const { x, y, z } = new Euler().setFromQuaternion(by.clone().multiply(orientation(entry.turn)), "ZYX");
    return [entry, { ...entry, at, turn: [x, y, z].map((angle) => tidy(MathUtils.radToDeg(angle))) as SolidShape["at"] }];
  }));
  // A group that would leave the workspace stays as it is
  if ([...turned.values()].some(({ at }) => at.some((value) => Math.abs(value) > SOLID_SIZE.max))) return solids;
  return solids.map((entry) => (entry === source ? { ...entry, ...change } : turned.get(entry) ?? entry));
}

/** Change one solid. What is linked to it moves and turns with it, but keeps its size and its look. */
export function changeSolid(solids: SolidShape[], id: number, change: Partial<SolidShape>): SolidShape[] {
  const source = solids.find((entry) => entry.id === id);
  if (!source) return solids;
  if (change.turn && !change.at && source.assembly !== undefined) return turnGroup(solids, source, change);
  const position = change.at;
  if (!position) return solids.map((entry) => entry.id === id ? { ...entry, ...change } : entry);
  const members = solids.filter((entry) => entry.id === id ||
    (!change.size && source.assembly !== undefined && entry.assembly === source.assembly));
  const delta = source.at.map((value, axis) => {
    const min = Math.max(...members.map(({ at }) => -SOLID_SIZE.max - at[axis]));
    const max = Math.min(...members.map(({ at }) => SOLID_SIZE.max - at[axis]));
    return MathUtils.clamp(position[axis] - value, min, max);
  });
  return solids.map((entry) => {
    if (!members.includes(entry)) return entry;
    // Adding up decimals leaves traces like 12.299999999999999
    const at = entry.at.map((value, axis) => Math.round((value + delta[axis]) * 1e6) / 1e6) as SolidShape["at"];
    return entry.id === id ? { ...entry, ...change, at } : { ...entry, at };
  });
}

/** Join two groups without changing the position or identity of any part. */
export function linkSolids(solids: SolidShape[], id: number, targetId: number): SolidShape[] {
  const source = solids.find((entry) => entry.id === id);
  const target = solids.find((entry) => entry.id === targetId);
  if (!source || !target || source.id === target.id) return solids;
  const used = new Set(solids.map((entry) => entry.assembly));
  let free = 0;
  while (used.has(free)) free++;
  const assembly = target.assembly ?? source.assembly ?? free;
  return solids.map((entry) => (
    entry.id === id || entry.id === targetId ||
    (source.assembly !== undefined && entry.assembly === source.assembly) ||
    (target.assembly !== undefined && entry.assembly === target.assembly)
  ) ? { ...entry, assembly } : entry);
}

export function unlinkSolid(solids: SolidShape[], id: number): SolidShape[] {
  const source = solids.find((entry) => entry.id === id);
  if (source?.assembly === undefined) return solids;
  const members = solids.filter((entry) => entry.assembly === source.assembly);
  return solids.map((entry) => entry.id === id || (members.length === 2 && entry.assembly === source.assembly)
    ? { ...entry, assembly: undefined } : entry);
}

function envelope({ at, size, turn = [0, 0, 0] }: SolidShape): Box3 {
  const half = new Vector3(...size).multiplyScalar(0.5);
  const rotation = new Euler(...(turn.map(MathUtils.degToRad) as SolidShape["at"]), "ZYX");
  const matrix = new Matrix4().makeRotationFromEuler(rotation).setPosition(...at);
  return new Box3(half.clone().negate(), half).applyMatrix4(matrix);
}

/** What a part can be linked to or placed on, the nearest first: a list of a thousand is of no use. */
export function nearestSolids(solids: SolidShape[], id: number, limit = 100): SolidShape[] {
  const source = solids.find((entry) => entry.id === id);
  if (!source) return [];
  const own = envelope(source);
  const middle = new Vector3(...source.at);
  return solids
    .filter((entry) => entry.id !== id && !entry.hidden && !entry.hole && (source.assembly === undefined || entry.assembly !== source.assembly))
    .map((entry) => {
      const box = envelope(entry);
      const gap = new Vector3().subVectors(box.min, own.max).max(new Vector3().subVectors(own.min, box.max)).max(new Vector3());
      return { entry, gap: gap.length(), middle: middle.distanceTo(new Vector3(...entry.at)) };
    })
    .sort((a, b) => a.gap - b.gap || a.middle - b.middle)
    .slice(0, limit)
    .map(({ entry }) => entry);
}

/** Center on the reference in X/Y. Stacking also moves the lower envelope face to the reference top. */
export function alignSolid(solids: SolidShape[], id: number, targetId: number, stack: boolean): SolidShape[] {
  const source = solids.find((entry) => entry.id === id);
  const target = solids.find((entry) => entry.id === targetId);
  if (!source || !target || id === targetId ||
    (source.assembly !== undefined && source.assembly === target.assembly)) return solids;
  const z = stack ? source.at[2] + envelope(target).max.z - envelope(source).min.z : source.at[2];
  return changeSolid(solids, id, { at: [target.at[0], target.at[1], z] });
}

/**
 * Take a solid away with its color and the paint on it: a solid added later
 * can get the same number, and must start clean.
 */
export function removeSolid(solids: SolidShape[], id: number, styles: PartStyles, paint: PaintOp[]) {
  const { [id]: _gone, ...rest } = styles;
  const follow = (points: number[]) => {
    const kept: number[] = [];
    for (let i = 0; i + POINT_SIZE <= points.length; i += POINT_SIZE) {
      if (points[i] % PART_STRIDE !== id) kept.push(...points.slice(i, i + POINT_SIZE));
    }
    return kept;
  };
  return {
    solids: unlinkSolid(solids, id).filter((entry) => entry.id !== id),
    styles: rest as PartStyles,
    paint: paint.flatMap((op): PaintOp[] => {
      const points = follow(op.points);
      if (op.tool !== "sculpt" || !op.mirrored) return points.length > 0 ? [{ ...op, points }] : [];
      // A mirrored stroke lives on while one of its sides is still there
      const { mirrored: old, ...one } = op;
      const mirrored = follow(old);
      if (points.length === 0) return mirrored.length > 0 ? [{ ...one, points: mirrored }] : [];
      return [{ ...one, points, ...(mirrored.length > 0 ? { mirrored } : {}) }];
    }),
  };
}

/** What a solid is called in lists and buttons. */
export function solidName(solid: SolidShape, index: number, t: (text: string) => string = (text) => text): string {
  const kind = solid.kind === "art" ? "Drawing" : solid.kind[0].toUpperCase() + solid.kind.slice(1);
  return `${solid.name || t(kind)} ${index + 1}`;
}
