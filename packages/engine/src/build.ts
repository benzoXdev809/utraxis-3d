/**
 * =============================================================================
 * Solid Modeling
 * =============================================================================
 *
 * Basic solids that are added together, hollowed, or used to dig into each
 * other, without React. Boolean operations are done by Manifold, so the result
 * is one closed solid that can be 3D printed.
 *
 * Lengths are in millimetres: X to the right, Y away from the viewer, Z up.
 *
 * @packageDocumentation
 */

import * as THREE from "three";
import type { Manifold, ManifoldToplevel } from "manifold-3d";
import type { ArtMesh } from "./art-mesh";
import { assetPaths } from "./asset-paths";
import { MAX_SOLIDS, OPENINGS, SIDES, thickestWall } from "./solids";
import type { SolidKind, SolidShape } from "./types";

export * from "./solids";

/** Edges sharper than this stay sharp when the shape is lit */
const CREASE = (35 * Math.PI) / 180;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const radians = (degrees: number) => (degrees * Math.PI) / 180;

// ---------------------------------------------------------------------------
// Manifold
// ---------------------------------------------------------------------------

let loading: Promise<ManifoldToplevel> | null = null;

/** The geometry kernel, loaded on first use. */
export function loadManifold(): Promise<ManifoldToplevel> {
  return (loading ??= (async () => {
    const { default: create } = await import("manifold-3d");
    const base = assetPaths.manifold;
    const wasm = await create(base ? { locateFile: () => new URL("manifold.wasm", new URL(base, globalThis.location.href)).href } : undefined);
    wasm.setup();
    return wasm;
  })().catch((error) => {
    loading = null;
    throw error;
  }));
}

// ---------------------------------------------------------------------------
// Bodies
// ---------------------------------------------------------------------------

/** Every object made by Manifold holds memory that has to be given back */
type Keep = <T extends { delete: () => void }>(object: T) => T;

/** Up to this many solids, every one is as smooth as if it were alone */
const FEW_SOLIDS = 200;
/** In a large scene, how far a curve may stray from a true circle, in millimetres. Finer than a printer can do */
const STRAY = 0.02;

/** How many sides stand for a circle */
type Smoothness = (diameter: number) => number;
const smoothAlone: Smoothness = (diameter) => clamp(Math.round((diameter * 1.6) / 4) * 4, 32, 128);
/** Small details of a large scene take what the eye and the printer can see, no more */
const smoothInScene: Smoothness = (diameter) => {
  const needed = Math.PI / Math.acos(1 - Math.min(0.5, (STRAY * 2) / diameter));
  return Math.min(smoothAlone(diameter), Math.max(12, Math.ceil(needed / 4) * 4));
};

/** Stretch and move a solid so that its box has exactly this size, around the middle. */
function fit(keep: Keep, solid: Manifold, [x, y, z]: number[]): Manifold {
  const { min, max } = solid.boundingBox();
  const centered = keep(solid.translate([-(min[0] + max[0]) / 2, -(min[1] + max[1]) / 2, -(min[2] + max[2]) / 2]));
  return keep(centered.scale([x / (max[0] - min[0]), y / (max[1] - min[1]), z / (max[2] - min[2])]));
}

const PRESSURE = radians(20);
const involute = (angle: number) => Math.tan(angle) - angle;
/** Share of a tooth left out, so that printed gears turn freely */
const PLAY = 0.04;

/** The outline of a spur gear, with the usual curved flanks and a pressure angle of 20 degrees. */
function gearOutline(teeth: number, module: number): [number, number][] {
  const pitch = (module * teeth) / 2;
  const [tip, root, base] = [pitch + module, pitch - 1.25 * module, pitch * Math.cos(PRESSURE)];
  const middle = (Math.PI / (2 * teeth)) * (1 - PLAY) + involute(PRESSURE);
  const halfAngle = (radius: number) => Math.max(0.12 / teeth, middle - involute(Math.acos(Math.min(1, base / radius))));
  const from = Math.max(root, base);
  const flank = Array.from({ length: 6 }, (_, i) => from + ((tip - from) * i) / 5);
  const outline: [number, number][] = [];
  const add = (radius: number, angle: number) => outline.push([radius * Math.cos(angle), radius * Math.sin(angle)]);
  for (let tooth = 0; tooth < teeth; tooth++) {
    const center = (tooth / teeth) * Math.PI * 2;
    if (root < base) add(root, center - halfAngle(base));
    for (const radius of flank) add(radius, center - halfAngle(radius));
    for (const radius of [...flank].reverse()) add(radius, center + halfAngle(radius));
    if (root < base) add(root, center + halfAngle(base));
  }
  return outline;
}

/** The outline of an arch standing on the floor, around the middle: pointed at 0, round at 1. */
function archOutline(width: number, height: number, round: number): [number, number][] {
  const radius = width * (1 - round / 2);
  const rise = Math.sqrt(radius ** 2 - (radius - width / 2) ** 2);
  // An arch lower than its curve is flattened
  const flatten = Math.min(1, (height * 0.98) / rise);
  const spring = height / 2 - rise * flatten;
  const top = Math.acos(1 - width / 2 / radius);
  const right = Array.from({ length: 13 }, (_, i): [number, number] => {
    const angle = (i / 12) * top;
    return [width / 2 - radius + radius * Math.cos(angle), spring + radius * Math.sin(angle) * flatten];
  });
  right[12][0] = 0;
  const left = right.slice(0, 12).reverse().map(([px, py]): [number, number] => [-px, py]);
  return [[-width / 2, -height / 2], [width / 2, -height / 2], ...right, ...left];
}

/** A solid of one kind, centered, with exactly the size asked for. */
function body(wasm: ManifoldToplevel, keep: Keep, kind: SolidKind, size: number[], round: number, sides: number, smooth: Smoothness): Manifold {
  const { Manifold, CrossSection } = wasm;
  const [x, y, z] = size;
  const segments = smooth(Math.max(x, y));

  if (kind === "box") {
    const r = (round * Math.min(x, y, z)) / 2;
    if (r < 0.05) return keep(Manifold.cube([x, y, z], true));
    const balls: Manifold[] = [];
    const ball = keep(Manifold.sphere(r, Math.min(32, smooth(r * 2))));
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
      balls.push(keep(ball.translate([sx * (x / 2 - r), sy * (y / 2 - r), sz * (z / 2 - r)])));
    }
    return keep(Manifold.hull(balls));
  }
  if (kind === "cylinder") {
    const radius = x / 2;
    const r = (round * Math.min(x, z)) / 2;
    if (r < 0.05) {
      const straight = keep(Manifold.cylinder(z, radius, radius, segments, true));
      return keep(straight.scale([1, y / x, 1]));
    }
    const steps = Math.min(8, Math.ceil(smooth(r * 2) / 4));
    // Half of the outline, from the middle of the bottom to the middle of the top
    const corner = (cx: number, cy: number, from: number): [number, number][] =>
      Array.from({ length: steps + 1 }, (_, i) => {
        const angle = from + (i / steps) * (Math.PI / 2);
        return [cx + r * Math.cos(angle), cy + r * Math.sin(angle)];
      });
    const outline: [number, number][] = [
      [0, -z / 2],
      ...corner(radius - r, -z / 2 + r, -Math.PI / 2),
      ...corner(radius - r, z / 2 - r, 0),
      [0, z / 2],
    ];
    const turned = keep(Manifold.revolve([outline], segments));
    return keep(turned.scale([1, y / x, 1]));
  }
  if (kind === "sphere") return fit(keep, keep(Manifold.sphere(1, segments)), size);
  if (kind === "cone") return fit(keep, keep(Manifold.cylinder(1, 0.5, 0, segments, true)), size);
  if (kind === "pyramid" || kind === "prism") {
    // Turned so that a side, not a corner, faces the viewer
    const flat = keep(Manifold.cylinder(1, 1, kind === "pyramid" ? 0 : 1, sides, true));
    return fit(keep, keep(flat.rotate([0, 0, 180 / sides])), size);
  }
  if (kind === "torus") {
    const tube = Math.min(z, x / 2) / 2;
    const ring = keep(CrossSection.circle(tube, Math.min(32, smooth(tube * 2))));
    const out = keep(ring.translate([x / 2 - tube, 0]));
    return fit(keep, keep(Manifold.revolve(out, segments)), size);
  }
  if (kind === "gear") {
    // The size is the outer diameter: the outline is not fitted, or its teeth would not match another gear's
    const flat = keep(Manifold.extrude([gearOutline(sides, x / (sides + 2))], z, 0, 0, [1, 1], true));
    return keep(flat.scale([1, y / x, 1]));
  }
  if (kind === "arch") {
    const upright = keep(Manifold.extrude([archOutline(x, z, round)], y, 0, 0, [1, 1], true));
    return keep(upright.rotate([90, 0, 0]));
  }
  if (kind === "dome") {
    return fit(keep, keep(keep(Manifold.sphere(1, segments)).trimByPlane([0, 0, 1], 0)), size);
  }
  if (kind === "screw") {
    // A cross-section that turns as it goes up draws one thread
    const depth = Math.min((z / sides) * 0.6, x * 0.16);
    const steps = Math.min(48, segments);
    const outline = Array.from({ length: steps }, (_, i): [number, number] => {
      const angle = (i / steps) * Math.PI * 2;
      const radius = x / 2 - depth * Math.abs((i / steps) * 2 - 1);
      return [radius * Math.cos(angle), radius * Math.sin(angle)];
    });
    return fit(keep, keep(Manifold.extrude([outline], z, sides * Math.min(24, segments / 2), sides * 360, [1, 1], true)), size);
  }
  // Wedge: a ramp seen from the front
  const profile: [number, number][] = [[-x / 2, -z / 2], [x / 2, -z / 2], [-x / 2, z / 2]];
  const slab = keep(Manifold.extrude([profile], y, 0, 0, [1, 1], true));
  return keep(slab.rotate([90, 0, 0]));
}

/** A solid with its hollow, turned, around the origin: the same one serves everywhere it is repeated. */
function shaped(wasm: ManifoldToplevel, keep: Keep, solid: SolidShape, smooth: Smoothness): Manifold {
  const { kind, size, round = 0, sides = SIDES[kind]?.usual ?? 6, turn } = solid;
  const [x, y, z] = size;
  let result = body(wasm, keep, kind, size, round, sides, smooth);
  const open = solid.open && OPENINGS[kind]?.includes(solid.open) ? solid.open : "closed";
  const wall = solid.wall ? Math.min(solid.wall, thickestWall({ kind, size, open, sides }) - 0.05) : 0;
  if (wall > 0.05) {
    const across = [x - wall * 2, y - wall * 2];
    let inside: Manifold | null = null;
    if (kind === "gear") {
      // The wall is what is left under the teeth
      const bore = x - (x / (sides + 2)) * 4.5 - wall * 2;
      const height = open === "through" ? z + 4 : z - wall * 2;
      if (bore > 0 && height > 0) inside = body(wasm, keep, "cylinder", [bore, (bore * y) / x, height], 0, sides, smooth);
    } else if (kind === "arch" && open === "through") {
      // A doorway: open at the front, at the back and at the foot
      inside = keep(body(wasm, keep, kind, [across[0], y + 4, z - wall + 2], round, sides, smooth).translate([0, 0, -(wall + 2) / 2]));
    } else if (kind === "dome") {
      const raised = open === "through" ? 0 : wall;
      inside = keep(body(wasm, keep, kind, [...across, z - wall - raised], round, sides, smooth).translate([0, 0, (raised - wall) / 2]));
      if (open === "through") {
        const mouth = keep(body(wasm, keep, "cylinder", [...across, 2], 0, sides, smooth).translate([0, 0, -z / 2 - 0.99]));
        inside = keep(inside.add(mouth));
      }
    } else if (open === "closed") {
      if (across[0] > 0 && across[1] > 0 && z - wall * 2 > 0) inside = body(wasm, keep, kind, [...across, z - wall * 2], round, sides, smooth);
    } else if (across[0] > 0 && across[1] > 0) {
      // Taller than the solid, to come out cleanly on the open ends
      const height = open === "through" ? z + 4 : z - wall + 2;
      const raised = open === "through" ? 0 : (wall + 2) / 2;
      inside = keep(body(wasm, keep, kind, [...across, height], 0, sides, smooth).translate([0, 0, raised]));
    }
    if (inside) result = keep(result.subtract(inside));
  }
  return turn ? keep(result.rotate(turn)) : result;
}

// ---------------------------------------------------------------------------
// Artwork as a solid
// ---------------------------------------------------------------------------

/** The artwork lying flat around the origin, stretched to the size of its solid. Pieces that are not closed are left out. */
function artBody(wasm: ManifoldToplevel, keep: Keep, solid: SolidShape, art: ArtMesh): { body: Manifold | null; lost: boolean } {
  const bounds = new THREE.Box3();
  const point = new THREE.Vector3();
  for (const { positions } of art.parts) {
    for (let i = 0; i < positions.length; i += 3) bounds.expandByPoint(point.fromArray(positions, i));
  }
  if (bounds.isEmpty()) return { body: null, lost: false };
  const middle = bounds.getCenter(new THREE.Vector3());
  const extent = bounds.getSize(new THREE.Vector3());
  const [sx, sy, sz] = [0, 1, 2].map((k) => solid.size[k] / (extent.getComponent(k) || 1));
  const pieces: Manifold[] = [];
  let lost = false;
  for (const { positions, triangles } of art.parts) {
    const placed = new Float32Array(positions.length);
    for (let i = 0; i < positions.length; i += 3) {
      placed[i] = (positions[i] - middle.x) * sx;
      // SVG coordinates point down
      placed[i + 1] = -(positions[i + 1] - middle.y) * sy;
      placed[i + 2] = (positions[i + 2] - middle.z) * sz;
    }
    // Mirroring turned every face inside out
    const faces = new Uint32Array(triangles);
    for (let i = 0; i < faces.length; i += 3) [faces[i + 1], faces[i + 2]] = [faces[i + 2], faces[i + 1]];
    try {
      const mesh = new wasm.Mesh({ numProp: 3, vertProperties: placed, triVerts: faces });
      mesh.merge();
      pieces.push(keep(wasm.Manifold.ofMesh(mesh)));
    } catch {
      lost = true;
    }
  }
  if (pieces.length === 0) return { body: null, lost };
  const result = keep(wasm.Manifold.union(pieces));
  return { body: solid.turn ? keep(result.rotate(solid.turn)) : result, lost };
}

// ---------------------------------------------------------------------------
// The whole model
// ---------------------------------------------------------------------------

export interface BuiltSolids {
  /** One closed, indexed mesh, or null when nothing is left */
  geometry: THREE.BufferGeometry | null;
  /** The solid that each vertex of the mesh belongs to */
  partOf: Int32Array;
  /** Solids that are seen in the result */
  ids: number[];
  /** The box of every solid and hole, as it was before holes were dug */
  bounds: Map<number, THREE.Box3>;
  /** The holes themselves, to show and grab them while editing */
  holes: { id: number; geometry: THREE.BufferGeometry }[];
  /** Box of the result, or of everything when nothing is left */
  box: THREE.Box3;
  /** Solids that could not be made */
  failed: number[];
  /** Whether the solids were left side by side, for speed: not fit for an export */
  loose: boolean;
}

/** A mesh ready to be drawn: every corner with its own normal where the surface is sharp */
interface LitMesh {
  position: Float32Array;
  normal: Float32Array;
  /** The two axes each vertex takes its texture from: 1 when across is Y, 2 when up is Y */
  side: Uint8Array;
  index: Uint32Array;
  /** The solid of each vertex, by its number in Manifold. Null for a mesh that is all one solid */
  owner: Uint32Array | null;
}

const CREASE_COS = Math.cos(CREASE);

/**
 * Sharp where faces meet at an angle, smooth elsewhere. `joined` also tells
 * which solid every face comes from. Works on the triangles as Manifold gives them: finding shared
 * corners again by their position takes most of the time in a large scene.
 */
function lightMesh(solid: Manifold, joined = false): LitMesh {
  const { numProp, vertProperties, triVerts, mergeFromVert, mergeToVert, runIndex, runOriginalID } = solid.getMesh();
  const vertices = vertProperties.length / numProp;
  const corners = triVerts.length;
  // Vertices at the same place, which only differ by their solid
  const place = Uint32Array.from({ length: vertices }, (_, v) => v);
  if (mergeFromVert && mergeToVert) for (let i = 0; i < mergeFromVert.length; i++) place[mergeFromVert[i]] = mergeToVert[i];

  const facing = new Float32Array(corners);
  for (let f = 0; f < corners; f += 3) {
    const [a, b, c] = [triVerts[f] * numProp, triVerts[f + 1] * numProp, triVerts[f + 2] * numProp];
    const ux = vertProperties[b] - vertProperties[a], uy = vertProperties[b + 1] - vertProperties[a + 1], uz = vertProperties[b + 2] - vertProperties[a + 2];
    const vx = vertProperties[c] - vertProperties[a], vy = vertProperties[c + 1] - vertProperties[a + 1], vz = vertProperties[c + 2] - vertProperties[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const length = Math.hypot(nx, ny, nz) || 1;
    facing[f] = nx / length;
    facing[f + 1] = ny / length;
    facing[f + 2] = nz / length;
  }

  // The faces around each place, one after the other
  const first = new Uint32Array(vertices + 1);
  for (let i = 0; i < corners; i++) first[place[triVerts[i]] + 1]++;
  for (let v = 0; v < vertices; v++) first[v + 1] += first[v];
  const around = new Uint32Array(corners);
  const filled = first.slice();
  for (let i = 0; i < corners; i++) around[filled[place[triVerts[i]]]++] = i - (i % 3);

  const position = new Float32Array(corners * 3);
  const normal = new Float32Array(corners * 3);
  const owner = joined ? new Uint32Array(corners) : null;
  const index = new Uint32Array(corners);
  // Corners already written for a vertex, as a chain: they are shared when they look the same
  const latest = new Int32Array(vertices).fill(-1);
  const before = new Int32Array(corners);
  const side = new Uint8Array(corners);
  let count = 0;
  let run = 0;
  for (let i = 0; i < corners; i++) {
    // The faces of a solid follow each other
    while (joined && i >= runIndex[run + 1]) run++;
    const solidOf = joined ? runOriginalID[run] : 0;
    const f = i - (i % 3);
    const fx = facing[f], fy = facing[f + 1], fz = facing[f + 2];
    const v = triVerts[i];
    let nx = 0, ny = 0, nz = 0;
    for (let k = first[place[v]]; k < first[place[v] + 1]; k++) {
      const g = around[k];
      if (fx * facing[g] + fy * facing[g + 1] + fz * facing[g + 2] < CREASE_COS && g !== f) continue;
      nx += facing[g];
      ny += facing[g + 1];
      nz += facing[g + 2];
    }
    const length = Math.hypot(nx, ny, nz) || 1;
    nx /= length;
    ny /= length;
    nz /= length;
    // A picture is laid on each face from the direction it faces most
    const ax = Math.abs(fx), ay = Math.abs(fy), az = Math.abs(fz);
    const from = (ax >= ay && ax >= az ? 1 : 0) | (az >= ax && az >= ay ? 2 : 0);

    let same = latest[v];
    while (same >= 0 && !(side[same] === from && (!owner || owner[same] === solidOf) &&
      nx * normal[same * 3] + ny * normal[same * 3 + 1] + nz * normal[same * 3 + 2] > 0.99999)) same = before[same];
    if (same < 0) {
      same = count++;
      for (let k = 0; k < 3; k++) position[same * 3 + k] = vertProperties[v * numProp + k];
      normal[same * 3] = nx;
      normal[same * 3 + 1] = ny;
      normal[same * 3 + 2] = nz;
      if (owner) owner[same] = solidOf;
      side[same] = from;
      before[same] = latest[v];
      latest[v] = same;
    }
    index[i] = same;
  }
  return {
    position: position.slice(0, count * 3),
    normal: normal.slice(0, count * 3),
    side: side.slice(0, count),
    index,
    owner: owner && owner.slice(0, count),
  };
}

/** One geometry out of several meshes, each at its place, laid one after the other. */
function joinMeshes(meshes: { mesh: LitMesh; at?: readonly number[] }[], span: number): THREE.BufferGeometry {
  const vertices = meshes.reduce((sum, { mesh }) => sum + mesh.side.length, 0);
  const position = new Float32Array(vertices * 3);
  const normal = new Float32Array(vertices * 3);
  const uv = new Float32Array(vertices * 2);
  const index = new Uint32Array(meshes.reduce((sum, { mesh }) => sum + mesh.index.length, 0));
  let start = 0, corner = 0;
  for (const { mesh, at: [ax, ay, az] = [0, 0, 0] } of meshes) {
    const { side, index: faces, position: points } = mesh;
    normal.set(mesh.normal, start * 3);
    for (let i = 0, v = start; i < side.length; i++, v++) {
      const x = points[i * 3] + ax, y = points[i * 3 + 1] + ay, z = points[i * 3 + 2] + az;
      position[v * 3] = x;
      position[v * 3 + 1] = y;
      position[v * 3 + 2] = z;
      // A picture is laid over the whole scene, from the direction the face looks at
      uv[v * 2] = (side[i] & 1 ? y : x) / span + 0.5;
      uv[v * 2 + 1] = (side[i] & 2 ? y : z) / span + 0.5;
    }
    for (let i = 0; i < faces.length; i++) index[corner + i] = faces[i] + start;
    start += side.length;
    corner += faces.length;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(position, 3));
  geometry.setAttribute("normal", new THREE.BufferAttribute(normal, 3));
  geometry.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  geometry.setIndex(new THREE.BufferAttribute(index, 1));
  return geometry;
}

const boxOf = (solid: Manifold) => {
  const { min, max } = solid.boundingBox();
  return new THREE.Box3(new THREE.Vector3(...min), new THREE.Vector3(...max));
};

/** Something made earlier, kept as long as the scene uses it. Around the origin, like all that follows */
interface Kept {
  body: Manifold;
  box: THREE.Box3;
  mesh?: LitMesh;
  /** Part of it could not be made */
  lost?: boolean;
  used: number;
}
interface Placed {
  id: number;
  key: string;
  made: Kept;
  at: SolidShape["at"];
  /** Where it is in the scene */
  box: THREE.Box3;
}

/**
 * Adds solids together and digs their holes, and remembers what it made: a
 * solid that moves, or that comes back a hundred times, is only made once.
 */
export class SolidComposer {
  private bodies = new Map<string, Kept>();
  /** Solids with their holes dug */
  private cuts = new Map<string, Kept>();
  private drawings = new Map<ArtMesh, number>();
  /** What a solid looks like, whatever its place. Editing one replaces it by another object */
  private looks = new WeakMap<SolidShape, string>();
  private round = 0;

  constructor(private wasm: ManifoldToplevel) {}

  private look(solid: SolidShape): string {
    let look = this.looks.get(solid);
    if (look === undefined) {
      const { kind, size, turn, wall, open, round, sides } = solid;
      this.looks.set(solid, (look = JSON.stringify([kind, size, turn, wall, open, round, sides])));
    }
    return look;
  }

  /**
   * `art` holds the artwork of "art" solids, by their SVG. `loose` leaves the
   * solids side by side instead of joining them: they look the same and take a
   * fraction of the time, which is what dragging needs. A loose result is not
   * for exports.
   */
  compose(solids: SolidShape[], art: Map<string, ArtMesh> = new Map(), loose = false): BuiltSolids {
    const { wasm } = this;
    this.round++;
    const trash = new Set<{ delete: () => void }>();
    const keep: Keep = (object) => {
      trash.add(object);
      return object;
    };
    /** Take it from earlier, or make it. The result outlives this call */
    const recall = (store: Map<string, Kept>, key: string, make: () => Manifold | null): Kept | null => {
      let kept = store.get(key);
      if (!kept) {
        const body = make();
        // Reading the shape makes it for real: until then it is only a recipe
        if (!body || body.isEmpty()) return null;
        trash.delete(body);
        store.set(key, (kept = { body, box: boxOf(body), used: 0 }));
      }
      kept.used = this.round;
      return kept;
    };

    try {
      const bounds = new Map<number, THREE.Box3>();
      const failed: number[] = [];
      const added: Placed[] = [];
      const dug: Placed[] = [];
      const everything = new THREE.Box3();
      const smooth = solids.length > FEW_SOLIDS ? smoothInScene : smoothAlone;
      for (const solid of solids.slice(0, MAX_SOLIDS)) {
        if (solid.hidden) continue;
        const { id, kind, at, svg } = solid;
        const drawing = kind === "art" ? art.get(svg ?? "") : undefined;
        if (drawing && !this.drawings.has(drawing)) this.drawings.set(drawing, this.drawings.size);
        const key = `${smooth === smoothAlone ? "alone" : "scene"} ${drawing ? this.drawings.get(drawing) : ""} ${this.look(solid)}`;
        let made: Kept | null = null;
        let lost = false;
        try {
          made = recall(this.bodies, key, () => {
            if (kind !== "art") return shaped(wasm, keep, solid, smooth);
            if (!drawing) return null;
            const result = artBody(wasm, keep, solid, drawing);
            lost = result.lost || !result.body;
            return result.body;
          });
        } catch {
          lost = true;
        }
        if (made && lost) made.lost = true;
        if (lost || made?.lost) failed.push(id);
        if (!made) continue;
        const box = made.box.clone().translate(new THREE.Vector3(...at));
        bounds.set(id, box);
        everything.union(box);
        (solid.hole ? dug : added).push({ id, key, made, at, box });
      }

      const span = Math.max(1, ...everything.getSize(new THREE.Vector3()).toArray().filter(Number.isFinite));
      const meshOf = (kept: Kept) => (kept.mesh ??= lightMesh(kept.body));
      const holes = dug.map(({ id, made, at }) => ({ id, geometry: joinMeshes([{ mesh: meshOf(made), at }], span) }));

      const marked: { id: number; made: Kept; at: SolidShape["at"] }[] = [];
      for (const { id, key, made, at, box } of added) {
        // Holes that are elsewhere cost nothing
        const touching = dug.filter((hole) => hole.box.intersectsBox(box)).map((hole) => ({
          ...hole,
          // A solid that moves with its hole stays the same: rounded, since moving leaves tiny differences
          from: hole.at.map((value, axis) => Math.round((value - at[axis]) * 1e6) / 1e6) as SolidShape["at"],
        }));
        const cut = touching.length === 0 ? made : recall(this.cuts, JSON.stringify([key, touching.map((hole) => [hole.key, hole.from])]), () =>
          keep(wasm.Manifold.difference([made.body, ...touching.map((hole) => keep(hole.made.body.translate(hole.from)))])));
        if (cut) marked.push({ id, made: cut, at });
      }

      if (marked.length === 0) {
        return { geometry: null, partOf: new Int32Array(0), ids: [], bounds, holes, box: everything, failed, loose };
      }
      let geometry: THREE.BufferGeometry;
      let partOf: Int32Array;
      if (loose) {
        const meshes = marked.map(({ made, at }) => ({ mesh: meshOf(made), at }));
        geometry = joinMeshes(meshes, span);
        partOf = new Int32Array(geometry.attributes.position.count);
        let start = 0;
        meshes.forEach(({ mesh: { side } }, i) => partOf.fill(marked[i].id, start, (start += side.length)));
      } else {
        // Each solid gets a number that its faces keep, the walls of its holes included
        const ids = new Map<number, number>();
        const mesh = lightMesh(keep(wasm.Manifold.union(marked.map(({ id, made, at }) => {
          const numbered = keep(keep(made.body.translate(at)).asOriginal());
          ids.set(numbered.originalID(), id);
          return numbered;
        }))), true);
        geometry = joinMeshes([{ mesh }], span);
        partOf = Int32Array.from(mesh.owner!, (number) => ids.get(number) ?? 0);
      }
      geometry.computeBoundingBox();
      geometry.computeBoundingSphere();
      return {
        geometry,
        partOf,
        ids: added.map(({ id }) => id),
        bounds,
        holes,
        box: geometry.boundingBox!.clone(),
        failed,
        loose,
      };
    } finally {
      for (const object of trash) object.delete();
      for (const store of [this.bodies, this.cuts]) {
        for (const [key, kept] of store) {
          if (kept.used === this.round) continue;
          kept.body.delete();
          store.delete(key);
        }
      }
    }
  }

  /** Give back the memory of the geometry kernel. */
  dispose() {
    for (const store of [this.bodies, this.cuts]) {
      for (const { body: solid } of store.values()) solid.delete();
      store.clear();
    }
  }
}

/** Add solids together and dig the holes, once. */
export function composeSolids(wasm: ManifoldToplevel, solids: SolidShape[], art?: Map<string, ArtMesh>): BuiltSolids {
  const composer = new SolidComposer(wasm);
  try {
    return composer.compose(solids, art);
  } finally {
    composer.dispose();
  }
}

/** The rotation of a solid as three.js writes it: around X, then Y, then Z. */
export const solidRotation = (turn: [number, number, number] = [0, 0, 0]) =>
  new THREE.Euler(radians(turn[0]), radians(turn[1]), radians(turn[2]), "ZYX");
