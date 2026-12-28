/**
 * =============================================================================
 * Workshop Plates: the page
 * =============================================================================
 *
 * Draws one sheet at a time for `atelier.mjs`, which photographs it. The
 * picture comes from the same component as the editor, and the views with
 * their dimensions from the same geometry as the 3D files.
 */

import { Fragment, useEffect, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { advance, useThree, type RootState } from "@react-three/fiber";
import * as THREE from "three";
import { assetPaths, studioOf, Utraxis3D, type Utraxis3DProps } from "../../packages/engine/src/index";
import { loadManifold, SolidComposer, type BuiltSolids } from "../../packages/engine/src/build";
import { MESH_NAME, SHAPE_NAME } from "../../packages/engine/src/names";
import type { SolidShape } from "../../packages/engine/src/types";
import { demoSolids, DEMOS, type DemoId } from "@/lib/demos";
import { CALLOUTS, PLATES, type Plate } from "./plates";
import { sources, type Source } from "./sources";

assetPaths.manifold = "/manifold/";

const number = (value: number, digits = 0) => value.toLocaleString("en-US", { maximumFractionDigits: digits });

// ---------------------------------------------------------------------------
// The picture
// ---------------------------------------------------------------------------

let state: RootState | null = null;
function Grab() {
  const get = useThree((s) => s.get);
  useEffect(() => { state = get(); return () => { state = null; }; }, [get]);
  return null;
}

const root = createRoot(document.getElementById("root")!);
const show = (content: ReactNode) => flushSync(() => root.render(content));
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function shapeMeshes(): THREE.Mesh[] {
  const found: THREE.Mesh[] = [];
  state?.scene.getObjectByName(SHAPE_NAME)?.traverse((object) => {
    if (object.name === MESH_NAME && (object as THREE.Mesh).geometry.attributes.position?.count) found.push(object as THREE.Mesh);
  });
  return found;
}
const shapeMesh = (): THREE.Mesh | undefined => shapeMeshes()[0];

/** Wait until the solids are colored and drawn: joined, unless they are shown apart. */
async function built(apart = false): Promise<THREE.Mesh> {
  for (let waited = 0; waited < 40_000; waited += 50) {
    const mesh = shapeMesh();
    if (mesh?.geometry.attributes.color && (apart || !mesh.userData.loose)) {
      await wait(200);
      return shapeMesh()!;
    }
    await wait(50);
  }
  throw new Error("The structure was never ready");
}

/** Wait until artwork is traced, extruded and stays the same. */
async function raised(): Promise<THREE.Mesh[]> {
  let last = "";
  let still = 0;
  for (let waited = 0; waited < 8_000; waited += 60) {
    const meshes = shapeMeshes();
    const key = meshes.map(({ geometry }) => geometry.id).join();
    still = key && key === last ? still + 1 : 0;
    if (still > 8) return meshes;
    last = key;
    await wait(60);
  }
  throw new Error(`The artwork was never ready: ${shapeMeshes().length} parts`);
}

/** Where the object is on the picture, from -1 to 1. */
function boxOnScreen(meshes: THREE.Mesh[], camera: THREE.Camera): THREE.Box2 {
  const box = new THREE.Box2();
  const point = new THREE.Vector3();
  camera.updateMatrixWorld();
  for (const mesh of meshes) {
    const position = mesh.geometry.attributes.position;
    mesh.updateWorldMatrix(true, false);
    for (let i = 0; i < position.count; i++) {
      point.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld).project(camera);
      box.expandByPoint(new THREE.Vector2(point.x, point.y));
    }
  }
  return box;
}

/** Bring the camera to where the object fills `share` of the picture, in its middle. */
function frame(meshes: THREE.Mesh[], share: number) {
  const camera = state!.camera as THREE.PerspectiveCamera;
  for (let i = 0; i < 6; i++) {
    const box = boxOnScreen(meshes, camera);
    const size = box.getSize(new THREE.Vector2());
    const middle = box.getCenter(new THREE.Vector2());
    const half = Math.tan((camera.fov * Math.PI) / 360) * camera.position.z;
    camera.position.x += middle.x * half * camera.aspect;
    camera.position.y += middle.y * half;
    camera.position.z *= Math.max(size.x, size.y) / 2 / share;
  }
}

type Look = Partial<Utraxis3DProps> & { share?: number };

/** A refined picture of a structure without anything behind it, and the camera that saw it. */
async function picture(solids: SolidShape[], [rotationX, rotationY]: [number, number], width: number, height: number, look: Look = {}) {
  const { share = 0.9, ...props } = look;
  const view = (frameloop: "demand" | "never") => show(
    <div style={{ width, height, position: "absolute", left: 0, top: 0 }}>
      <Utraxis3D solids={solids} rotationX={rotationX} rotationY={rotationY} studio intro="none" interactive={false} zoom={8} fov={28}
        toneMapping="filmic" frameloop={frameloop} dpr={window.devicePixelRatio} {...props}>
        <Grab />
      </Utraxis3D>
    </div>
  );
  state = null;
  view("demand");
  const mesh = await built(!!props.explode);
  // From here on, the camera is ours
  view("never");
  await wait(50);
  frame([mesh], share);
  await studioOf(state!.scene)!.still({ floor: true, patience: Infinity });
  const url = state!.gl.domElement.toDataURL("image/png");
  const camera = state!.camera.clone();
  mesh.updateWorldMatrix(true, false);
  return { url, camera, mesh };
}

/** The same for artwork: text, drawings, pictures. */
async function pictureOf({ id, props, angle: [rotationX, rotationY] }: Source, width: number, height: number, share: number) {
  const view = (frameloop: "demand" | "never") => show(
    // A canvas of its own for each: `Grab` only sees the one it is mounted in
    <div key={id} style={{ width, height, position: "absolute", left: 0, top: 0 }}>
      <Utraxis3D toneMapping="filmic" {...props} rotationX={rotationX} rotationY={rotationY} studio shadow={false} intro="none" interactive={false} zoom={8} fov={28}
        frameloop={frameloop} dpr={window.devicePixelRatio} onError={(error) => console.error(error.message)}>
        <Grab />
      </Utraxis3D>
    </div>
  );
  state = null;
  view("demand");
  const meshes = await raised();
  view("never");
  await wait(50);
  frame(meshes, share);
  await studioOf(state!.scene)!.still({ floor: false, patience: Infinity });
  return {
    url: state!.gl.domElement.toDataURL("image/png"),
    triangles: meshes.reduce((sum, { geometry }) => sum + geometry.index!.count / 3, 0),
  };
}

// ---------------------------------------------------------------------------
// The drawings
// ---------------------------------------------------------------------------

type View = "front" | "side" | "top";
const LINE = new THREE.Color("#d9d5ff");

/** Colors of the parts, faded into the paper */
function paperColors(built: BuiltSolids, solids: SolidShape[]): THREE.BufferAttribute {
  const own = new Map(solids.map(({ id, color }) => [id, new THREE.Color(color ?? "#ffffff").lerp(new THREE.Color("#1d1650"), 0.62)]));
  const values = new Float32Array(built.partOf.length * 3);
  built.partOf.forEach((id, v) => own.get(id)?.toArray(values, v * 3));
  return new THREE.BufferAttribute(values, 3);
}

/** The three views of a technical drawing, with hidden lines removed. */
function drawViews(built: BuiltSolids, solids: SolidShape[], perMm: number): Record<View, string> {
  const ratio = window.devicePixelRatio;
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  const scene = new THREE.Scene();
  const geometry = built.geometry!.clone().setAttribute("color", paperColors(built, solids));
  scene.add(new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 2 })));
  scene.add(new THREE.LineSegments(new THREE.EdgesGeometry(geometry, 24), new THREE.LineBasicMaterial({ color: LINE, transparent: true, opacity: 0.62 })));
  const { min, max } = built.box;
  const middle = built.box.getCenter(new THREE.Vector3());
  const size = built.box.getSize(new THREE.Vector3());
  const draw = (width: number, height: number, from: THREE.Vector3, up: THREE.Vector3) => {
    renderer.setSize(Math.ceil(width * perMm * ratio) + 4, Math.ceil(height * perMm * ratio) + 4, false);
    const camera = new THREE.OrthographicCamera(-width / 2, width / 2, height / 2, -height / 2, 1, 5000);
    camera.position.copy(middle).addScaledVector(from, 2000);
    camera.up.copy(up);
    camera.lookAt(middle);
    renderer.render(scene, camera);
    return renderer.domElement.toDataURL("image/png");
  };
  const z = new THREE.Vector3(0, 0, 1);
  const views = {
    front: draw(size.x, max.z - min.z, new THREE.Vector3(0, -1, 0), z),
    // First angle projection: what is seen from the left is drawn on the right
    side: draw(size.y, max.z - min.z, new THREE.Vector3(-1, 0, 0), z),
    top: draw(size.x, size.y, new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 1, 0)),
  };
  renderer.dispose();
  renderer.forceContextLoss();
  return views;
}

const triangles = (built: BuiltSolids) => built.geometry!.index!.count / 3;

/** In cubic centimetres, from the closed mesh */
function volume(built: BuiltSolids): number {
  const { position } = built.geometry!.attributes;
  const index = built.geometry!.index!;
  const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  let sum = 0;
  for (let i = 0; i < index.count; i += 3) {
    a.fromBufferAttribute(position, index.getX(i));
    b.fromBufferAttribute(position, index.getX(i + 1));
    c.fromBufferAttribute(position, index.getX(i + 2));
    sum += a.dot(b.cross(c)) / 6;
  }
  return sum / 1000;
}

/** How many of each part, the most frequent first */
function partsList(solids: SolidShape[]): { name: string; count: number; color: string }[] {
  const list = new Map<string, { name: string; count: number; color: string }>();
  for (const { name = "", color = "#ffffff" } of solids) {
    const row = list.get(name);
    if (row) row.count++;
    else list.set(name, { name, count: 1, color });
  }
  return [...list.values()].sort((a, b) => b.count - a.count);
}

const palette = (solids: SolidShape[]) => {
  const count = new Map<string, number>();
  for (const { color } of solids) if (color) count.set(color, (count.get(color) ?? 0) + 1);
  return [...count].sort((a, b) => b[1] - a[1]).map(([color]) => color).slice(0, 9);
};

// ---------------------------------------------------------------------------
// The sheet
// ---------------------------------------------------------------------------

const GOLD = "#ffc23d";
const SHEET = { width: 1600, height: 1060 };

/** Letters and numbers around the sheet, like on a real drawing */
function Border() {
  const { width, height } = SHEET;
  const marks: ReactNode[] = [];
  const columns = 8;
  const rows = 6;
  for (let i = 0; i < columns; i++) {
    const x = 34 + ((width - 68) * (i + 0.5)) / columns;
    marks.push(<text key={`t${i}`} x={x} y={26}>{i + 1}</text>, <text key={`b${i}`} x={x} y={height - 17}>{i + 1}</text>);
    if (i) for (const y of [18, height - 34]) marks.push(<path key={`c${i}-${y}`} d={`M${34 + ((width - 68) * i) / columns} ${y}v16`} />);
  }
  for (let i = 0; i < rows; i++) {
    const y = 34 + ((height - 68) * (i + 0.5)) / rows;
    const letter = String.fromCharCode(65 + i);
    marks.push(<text key={`l${i}`} x={26} y={y + 4}>{letter}</text>, <text key={`r${i}`} x={width - 26} y={y + 4}>{letter}</text>);
    if (i) for (const x of [18, width - 34]) marks.push(<path key={`d${i}-${x}`} d={`M${x} ${34 + ((height - 68) * i) / rows}h16`} />);
  }
  return (
    <svg className="border" width={width} height={height}>
      <rect x={18} y={18} width={width - 36} height={height - 36} strokeOpacity={0.35} />
      <rect x={34} y={34} width={width - 68} height={height - 68} strokeWidth={1.6} />
      {marks}
    </svg>
  );
}

/** A length between two arrows. Vertical ones are read from the right side, as on any drawing. */
function Dimension({ x1, y1, x2, y2, text }: { x1: number; y1: number; x2: number; y2: number; text: string }) {
  const upright = x1 === x2;
  const [mx, my] = [(x1 + x2) / 2, (y1 + y2) / 2];
  const arrow = (x: number, y: number, dx: number, dy: number) => `M${x} ${y}l${dx * 7 + dy * 2.4} ${dy * 7 + dx * 2.4}M${x} ${y}l${dx * 7 - dy * 2.4} ${dy * 7 - dx * 2.4}`;
  const [dx, dy] = upright ? [0, 1] : [1, 0];
  const room = text.length * 4.4 + 5;
  return (
    <g className="dimension">
      <path d={upright ? `M${x1} ${y1}V${my - room}M${x1} ${my + room}V${y2}` : `M${x1} ${y1}H${mx - room}M${mx + room} ${y1}H${x2}`} />
      <path d={arrow(x1, y1, dx, dy) + arrow(x2, y2, -dx, -dy)} />
      <text transform={`translate(${mx} ${my})${upright ? " rotate(-90)" : ""}`} dy={4.5}>{text}</text>
    </g>
  );
}

function Views({ views, size, perMm, left, top }: { views: Record<View, string>; size: THREE.Vector3; perMm: number; left: number; top: number }) {
  const [w, d, h] = [size.x * perMm, size.y * perMm, size.z * perMm];
  const gap = 46;
  const [side, under] = [left + w + gap, top + h + gap];
  const label = (x: number, y: number, text: string) => <text className="view" x={x} y={y}>{text}</text>;
  return (
    <>
      <img src={views.front} style={{ left, top, width: w, height: h }} alt="" />
      <img src={views.side} style={{ left: side, top, width: d, height: h }} alt="" />
      <img src={views.top} style={{ left, top: under, width: w, height: d }} alt="" />
      <svg width={SHEET.width} height={SHEET.height}>
        <g className="axis">
          <path d={`M${left + w / 2} ${top - 12}V${top + h + 10}M${left + w / 2} ${under - 10}V${under + d + 12}`} />
          <path d={`M${side + d / 2} ${top - 12}V${top + h + 10}`} />
        </g>
        <g className="extension">
          <path d={`M${left} ${top + h + 4}v${gap - 8}M${left + w} ${top + h + 4}v${gap - 8}`} />
          <path d={`M${left - 4} ${top}h-24M${left - 4} ${top + h}h-24`} />
          <path d={`M${side} ${top + h + 4}v26M${side + d} ${top + h + 4}v26`} />
        </g>
        <Dimension x1={left} y1={top + h + gap / 2} x2={left + w} y2={top + h + gap / 2} text={number(size.x, 1)} />
        <Dimension x1={left - 18} y1={top} x2={left - 18} y2={top + h} text={number(size.z, 1)} />
        <Dimension x1={side} y1={top + h + gap / 2} x2={side + d} y2={top + h + gap / 2} text={number(size.y, 1)} />
        {label(left, top - 16, "FRONT")}
        {label(side, top - 16, "LEFT")}
        {label(left + w + 12, under + d - 2, "TOP")}
      </svg>
    </>
  );
}

/** The sign of the first angle projection: a cone, and the same cone seen from its end */
const Projection = () => (
  <svg width={64} height={28} className="projection">
    <path d="M4 9L28 3V25L4 19ZM0 14H64" />
    <circle cx={48} cy={14} r={11} /><circle cx={48} cy={14} r={5} />
  </svg>
);

function TitleBlock({ plate, index, cells, colors, count }: { plate: Pick<Plate, "title" | "line">; index: string; cells: [string, string][]; colors: string[]; count: number }) {
  return (
    <div className="block">
      <div className="brand">
        <img src="/logo.png" alt="" />
        <div><b>UTRAXIS 3D</b><span>Workshop · benzoXdev</span></div>
      </div>
      <div className="title"><h1>{plate.title}</h1><p>{plate.line}</p></div>
      <div className="cells">
        {cells.map(([name, value]) => <div key={name}><span>{name}</span><b>{value}</b></div>)}
        <div><span>Colors</span><i className="swatches">{colors.map((color) => <i key={color} style={{ background: color }} />)}</i></div>
        <div><span>Projection</span><Projection /></div>
      </div>
      <div className="number"><span>Plate</span><b>{index}</b><span>of {count}</span></div>
    </div>
  );
}

const Paper = ({ glow, at = "33% 42%", children }: { glow: [string, string]; at?: string; children: ReactNode }) => (
  <div id="sheet" className="sheet" style={{ ...SHEET, background: `radial-gradient(ellipse 58% 66% at ${at}, ${glow[0]}b0, ${glow[1]}8c 46%, transparent 78%), #100b2b` }}>
    <div className="grid" />
    {children}
    <Border />
  </div>
);

async function geometryOf(solids: SolidShape[]): Promise<BuiltSolids> {
  const composer = new SolidComposer(await loadManifold());
  return composer.compose(solids);
}

const SHEETS = PLATES.length + 1;

/** One structure: its picture, its three views, its list of parts. */
async function drawPlate(id: DemoId) {
  const index = PLATES.findIndex((entry) => entry.id === id);
  const plate = PLATES[index];
  const solids = demoSolids(id, (text) => text);
  const shape = await geometryOf(solids);
  const size = shape.box.getSize(new THREE.Vector3());
  const room = { left: 1110, top: 92, width: 440, height: 500 };
  const perMm = Math.min((room.width - 46) / (size.x + size.y), (room.height - 46) / (size.z + size.y));
  const views = drawViews(shape, solids, perMm);
  const { url } = await picture(solids, plate.angle, 1010, 800, { share: 0.88 });
  const parts = partsList(solids);
  const rows = parts.slice(0, 12);
  const width = (size.x + size.y) * perMm + 46;
  const height = (size.z + size.y) * perMm + 46;
  show(
    <Paper glow={plate.glow}>
      <img className="picture" src={url} style={{ left: 42, top: 46, width: 1010, height: 800 }} alt="" />
      <Views views={views} size={size} perMm={perMm} left={room.left + (room.width - width) / 2} top={room.top + (room.height - height) / 2} />
      <div className="parts" style={{ left: 1086, top: 640, width: 470 }}>
        <h2>Parts list <span>{number(parts.length)} different parts</span></h2>
        <ol>
          {rows.map(({ name, count, color }) => <li key={name}><i style={{ background: color }} />{name}<b>× {number(count)}</b></li>)}
        </ol>
      </div>
      <TitleBlock
        plate={plate} index={String(index + 1).padStart(2, "0")} count={SHEETS} colors={palette(solids)}
        cells={[
          ["Parts", number(solids.length)],
          ["Triangles", number(triangles(shape))],
          ["Size", `${number(size.x)} × ${number(size.y)} × ${number(size.z)} mm`],
          ["Volume", `${number(volume(shape))} cm³`],
        ]}
      />
    </Paper>
  );
  await ready();
  return { id, parts: solids.length, kinds: parts.length, triangles: triangles(shape), size: size.toArray(), volume: volume(shape) };
}

/** The locomotive with its parts apart and their names around it. */
async function drawExploded() {
  const id: DemoId = "locomotive";
  const solids = demoSolids(id, (text) => text);
  const [width, height] = [1500, 800];
  const { url, camera, mesh } = await picture(solids, [0.34, -0.42], width, height, { share: 0.84, explode: 0.75, studio: true });
  const { position } = mesh.geometry.attributes;
  const partOf = mesh.userData.partOf as (vertex: number) => number;
  const boxes = new Map<number, THREE.Box3>();
  const point = new THREE.Vector3();
  for (let v = 0; v < position.count; v++) {
    const part = partOf(v);
    if (!boxes.has(part)) boxes.set(part, new THREE.Box3());
    boxes.get(part)!.expandByPoint(point.fromBufferAttribute(position, v));
  }
  const places = CALLOUTS.flatMap((name) => {
    // Of all the parts with that name, the one nearest to the viewer
    const seen = solids.filter((solid) => solid.name === name && boxes.has(solid.id))
      .map((solid) => boxes.get(solid.id)!.getCenter(new THREE.Vector3()).applyMatrix4(mesh.matrixWorld).project(camera))
      .sort((a, b) => a.z - b.z)[0];
    return seen ? [{ name, count: solids.filter((solid) => solid.name === name).length, x: 50 + ((seen.x + 1) / 2) * width, y: 46 + ((1 - seen.y) / 2) * height }] : [];
  });
  const middle = 50 + width / 2;
  const column = (left: boolean) => {
    const own = places.filter(({ x }) => (x < middle) === left).sort((a, b) => a.y - b.y);
    const step = Math.min(96, 640 / Math.max(1, own.length - 1));
    const start = 440 - ((own.length - 1) * step) / 2;
    return own.map((place, i) => ({ ...place, lx: left ? 268 : SHEET.width - 252, ly: start + i * step, left }));
  };
  const labels = [...column(true), ...column(false)];
  show(
    <Paper glow={["#ff8a66", "#5b2a78"]} at="50% 42%">
      <img className="picture" src={url} style={{ left: 50, top: 46, width, height }} alt="" />
      <svg width={SHEET.width} height={SHEET.height} className="callouts">
        {labels.map(({ name, count, x, y, lx, ly, left }, i) => (
          <Fragment key={name}>
            <path d={`M${lx} ${ly}H${left ? Math.min(lx + 60, x) : Math.max(lx - 60, x)}L${x} ${y}`} />
            <circle className="dot" cx={x} cy={y} r={3.5} />
            <circle className="balloon" cx={lx + (left ? -14 : 14)} cy={ly} r={14} />
            <text x={lx + (left ? -14 : 14)} y={ly + 4.5} textAnchor="middle" className="count">{i + 1}</text>
            <text x={lx + (left ? -36 : 36)} y={ly + 5} textAnchor={left ? "end" : "start"}>{name}{count > 1 ? <tspan> ×{count}</tspan> : null}</text>
          </Fragment>
        ))}
      </svg>
      <TitleBlock
        plate={{ title: "The locomotive, taken apart", line: "The exploded view of the editor: one slider spreads the parts, the exported file stays assembled" }}
        index={String(SHEETS).padStart(2, "0")} count={SHEETS} colors={palette(solids)}
        cells={[["Parts", number(solids.length)], ["Spread", "75%"], ["3D file", "assembled"], ["Callouts", String(labels.length)]]}
      />
    </Paper>
  );
  await ready();
  return { id: "exploded", callouts: labels.length };
}

/** What people bring, and beside it what it becomes. */
async function drawFromFlat() {
  const list = (await sources()).filter(({ id }) => id !== "shapes");
  const cells: { source: Source; url: string; triangles: number }[] = [];
  const [cellWidth, cellHeight] = [510, 418];
  for (const source of list) {
    const made = await pictureOf(source, 330, 330, 0.9).catch((error: Error) => { throw new Error(`${source.id}: ${error.message}`); });
    cells.push({ source, ...made });
  }
  const box = 132;
  show(
    <Paper glow={["#6f63ff", "#2a1f78"]} at="50% 40%">
      {cells.map(({ source, url, triangles }, i) => {
        const [left, top] = [34 + (i % 3) * cellWidth, 34 + Math.floor(i / 3) * cellHeight];
        const scale = box / Math.max(source.flat.width, source.flat.height);
        const [width, height] = [source.flat.width * scale, source.flat.height * scale];
        return (
          <div key={source.id} className="raise" style={{ left, top, width: cellWidth, height: cellHeight }}>
            <div className="flat" style={{ left: 24, top: 128, width: box + 20, height: box + 20 }}>
              <img src={source.flat.toDataURL("image/png")} style={{ left: (box + 18 - width) / 2, top: (box + 18 - height) / 2, width, height }} alt="" />
            </div>
            <img src={url} style={{ left: 178, top: 34, width: 330, height: 330 }} alt="" />
            <h2>{source.from}</h2>
            <p>{source.to}<b>{number(triangles)} triangles</b></p>
          </div>
        );
      })}
      <TitleBlock
        plate={{ title: "From flat to 3D", line: "On the left, what goes in. On the right, what the editor makes of it, without touching a single point" }}
        index="00" count={SHEETS} colors={["#ff5a6e", "#ffc23d", "#35c46f", "#5cc8ff", "#6f63ff"]}
        cells={[["Goes in", "PNG, SVG, words"], ["Comes out", "3MF, GLB, MP4"], ["Server", "none"], ["Offline", "desktop app"]]}
      />
    </Paper>
  );
  await ready();
  return { id: "from-flat", cells: cells.map(({ source, triangles }) => `${source.id}: ${triangles}`) };
}

/** A small picture for the gallery of the editor. */
async function drawThumb(id: DemoId) {
  const plate = PLATES.find((entry) => entry.id === id)!;
  const [inner, outer] = DEMOS[id].background;
  const [width, height] = [480, 300];
  const { url } = await picture(demoSolids(id, (text) => text), plate.angle, width, height, { share: 0.9 });
  show(
    <div id="sheet" style={{ width, height, background: `radial-gradient(circle at 50% 45%, ${inner}, ${outer} 85%)` }}>
      <img src={url} style={{ width, height }} alt="" />
    </div>
  );
  await ready();
  return { id };
}

/** The picture shown when the project is shared: 1280 × 640. */
async function drawSocial() {
  const [width, height] = [1280, 640];
  const { url } = await picture(demoSolids("cathedral", (text) => text), [0.4, -0.72], 760, 620, { share: 0.94 });
  show(
    <div id="sheet" className="social" style={{ width, height }}>
      <div className="grid" />
      <img className="picture" src={url} style={{ left: 510, top: 6, width: 760, height: 620 }} alt="" />
      <div className="words">
        <img src="/logo.png" alt="" />
        <h1>Utraxis 3D</h1>
        <p>Draw something flat.<br />Raise it into 3D.<br />Print it, film it, ship it.</p>
        <span>Free 3D workshop · Web, Windows, Linux</span>
      </div>
    </div>
  );
  await ready();
  return { id: "social" };
}

/** Pictures are decoded and fonts are there. */
async function ready() {
  await Promise.all([...document.images].map((image) => image.decode()));
  await document.fonts.ready;
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
}

// ---------------------------------------------------------------------------
// The film
// ---------------------------------------------------------------------------

/** A structure that builds itself, one image at a time: no computer is too slow for it. */
const film = {
  time: 0,
  async start(id: DemoId, width: number, height: number, zoom: number, up: number) {
    const plate = PLATES.find((entry) => entry.id === id)!;
    const solids = demoSolids(id, (text) => text);
    const view = (animate: "none" | "assemble", frameloop: "demand" | "never") => show(
      <div id="sheet" className="film" style={{ width, height, background: `radial-gradient(ellipse 70% 80% at 50% 52%, ${plate.glow[0]}b0, ${plate.glow[1]}80 55%, transparent 90%), #100b2b` }}>
        <div className="grid" />
        <div style={{ width, height, position: "absolute", left: 0, top: 0 }}>
          <Utraxis3D solids={solids} rotationX={plate.angle[0]} rotationY={plate.angle[1]} studio intro="none" interactive={false} zoom={zoom} fov={28}
            animate={animate} frameloop={frameloop} dpr={window.devicePixelRatio}>
            <Grab />
          </Utraxis3D>
        </div>
      </div>
    );
    state = null;
    view("none", "demand");
    await built();
    view("assemble", "never");
    await wait(1500);
    state!.camera.position.y = up;
    this.time = performance.now();
    advance(this.time);
  },
  /** Go forward by `seconds`, in steps short enough for the animation */
  step(seconds: number) {
    const steps = Math.max(1, Math.ceil(seconds / 0.045));
    for (let i = 0; i < steps; i++) {
      this.time += seconds / steps;
      advance(this.time);
    }
  },
};

/** Seconds of the animation that raises something flat */
const CYCLE = 8;

/** The same things, one after the other: flat on the table, then raised. */
const raise = {
  time: 0,
  list: [] as Source[],
  async count() {
    this.list = await sources();
    return this.list.length;
  },
  async start(index: number, width: number, height: number) {
    const { id, from, to, flat, props, angle, glow } = this.list[index];
    let zoom = 8;
    const view = (animate: "none" | "rise", frameloop: "demand" | "never", place?: THREE.Box2) => show(
      <div key={id} id="sheet" className="film" style={{ width, height, background: `radial-gradient(ellipse 70% 80% at 50% 50%, ${glow[0]}b0, ${glow[1]}90 55%, transparent 92%), #100b2b` }}>
        <div className="grid" />
        <div style={{ width, height, position: "absolute", left: 0, top: 0 }}>
          <Utraxis3D {...props} rotationX={angle[0]} rotationY={angle[1]} studio shadow={false} intro="none" interactive={false} zoom={zoom} fov={28}
            animate={animate} frameloop={frameloop} dpr={window.devicePixelRatio}>
            <Grab />
          </Utraxis3D>
        </div>
        {place && (
          <img id="flat" src={flat.toDataURL("image/png")} alt="" style={{
            position: "absolute",
            left: ((place.min.x + 1) / 2) * width, top: ((1 - place.max.y) / 2) * height,
            width: ((place.max.x - place.min.x) / 2) * width, height: ((place.max.y - place.min.y) / 2) * height,
          }} />
        )}
        <div className="caption"><span>{from}</span><i /><b>{to}</b></div>
      </div>
    );
    state = null;
    view("none", "demand");
    const meshes = await raised();
    view("rise", "never");
    await wait(200);
    this.time = performance.now();
    // As far as it must be to see all of it, at its flattest and at its thickest
    const { position } = state!.camera;
    let furthest = 0;
    for (const seconds of [CYCLE, CYCLE * 0.4, CYCLE * 0.2, CYCLE * 0.4]) {
      this.step(seconds);
      position.set(0, 0, zoom);
      frame(meshes, 0.68);
      furthest = Math.max(furthest, position.z);
    }
    zoom = furthest;
    // Two turns later it is flat again: the source lies exactly on it
    view("rise", "never");
    await wait(50);
    position.set(0, 0, zoom);
    this.step(0);
    view("rise", "never", boxOnScreen(meshes, state!.camera));
    await ready();
    this.at = 0;
    this.shade();
  },
  at: 0,
  shade() {
    const image = document.getElementById("flat")!;
    image.style.opacity = String(Math.min(1, Math.max(0, (0.95 - this.at) / 0.35)));
    document.getElementById("sheet")!.style.setProperty("--done", String(Math.min(1, Math.max(0, (this.at - 0.8) / 1.6))));
  },
  step(seconds: number) {
    const steps = Math.max(1, Math.ceil(seconds / 0.045));
    for (let i = 0; i < steps; i++) {
      this.time += seconds / steps;
      advance(this.time);
    }
    this.at += seconds;
    if (document.getElementById("flat")) this.shade();
  },
};

// ---------------------------------------------------------------------------
// Before and after
// ---------------------------------------------------------------------------

/** Front light: the colors stay close to those of the flat side */
const COMPARE_LIGHT: Partial<Utraxis3DProps> = { lightPosition: [-3, 3, 7], lightIntensity: 2, ambientIntensity: 0.6, toneMapping: "neutral" };

/** What is brought and what it becomes, one over the other, with a bar between them. */
const compare = {
  async ids() {
    return (await sources()).map(({ id }) => id);
  },
  async start(id: string, width: number, height: number) {
    const source = (await sources()).find((entry) => entry.id === id)!;
    const { url } = await pictureOf({ ...source, props: { ...source.props, ...COMPARE_LIGHT } }, width, height, 0.8);
    const { flat, from, to, glow } = source;
    const scale = Math.min((width * 0.74) / flat.width, (height * 0.74) / flat.height);
    const full = { left: 0, top: 0, width, height };
    show(
      <div id="sheet" className="compare" style={{ width, height }}>
        <div className={`side paper ${id === "sketch" ? "dark" : ""}`} style={full}>
          <img src={flat.toDataURL("image/png")} alt="" style={{
            left: (width - flat.width * scale) / 2, top: (height - flat.height * scale) / 2, width: flat.width * scale, height: flat.height * scale,
          }} />
        </div>
        <div className="side solid" style={{ ...full, background: `radial-gradient(ellipse 70% 80% at 50% 50%, ${glow[0]}, ${glow[1]} 60%, #100b2b 100%)` }}>
          <div className="grid" />
          <img src={url} style={full} alt="" />
        </div>
        <span className="tag before">{from}</span>
        <span className="tag after">{to}</span>
        <div className="bar"><i /></div>
      </div>
    );
    await ready();
    return { id, from, to };
  },
  /** Put the bar at `share` of the width; without the bar and the words when `bare` */
  at(share: number, bare = false) {
    const sheet = document.getElementById("sheet")!;
    sheet.style.setProperty("--at", `${share * 100}%`);
    sheet.classList.toggle("bare", bare);
    sheet.querySelector<HTMLElement>(".before")!.style.opacity = String(Math.min(1, Math.max(0, (share - 0.2) * 8)));
    sheet.querySelector<HTMLElement>(".after")!.style.opacity = String(Math.min(1, Math.max(0, (0.72 - share) * 8)));
  },
};

declare global {
  interface Window { atelier: unknown }
}
window.atelier = { plate: drawPlate, exploded: drawExploded, thumb: drawThumb, fromFlat: drawFromFlat, social: drawSocial, film, raise, compare, ids: PLATES.map(({ id }) => id) };
