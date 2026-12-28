/**
 * =============================================================================
 * Presentation Film: the page
 * =============================================================================
 *
 * Shows any instant of the film, one shot at a time, for `trailer.mjs` to
 * photograph. Every shape is made live by the engine: nothing is drawn by hand.
 */

import { useEffect, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { advance, useThree, type RootState } from "@react-three/fiber";
import * as THREE from "three";
import { assetPaths, Utraxis3D, type Utraxis3DProps } from "../../packages/engine/src/index";
import { MESH_NAME, SHAPE_NAME } from "../../packages/engine/src/names";
import { demoSolids, type DemoId } from "@/lib/demos";
import { sources } from "../atelier/sources";
import { score } from "./score";
import { shotOf } from "./shots";

assetPaths.manifold = "/manifold/";

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const clamp = (value: number, from = 0, to = 1) => Math.min(to, Math.max(from, value));
/** How far `t` is between two instants, from 0 to 1 */
const between = (t: number, from: number, to: number) => clamp((t - from) / (to - from));
const out = (u: number) => 1 - (1 - u) ** 4;
const both = (u: number) => (u < 0.5 ? 4 * u ** 3 : 1 - (2 - 2 * u) ** 3 / 2);
const mix = (a: number, b: number, u: number) => a + (b - a) * u;

// ---------------------------------------------------------------------------
// The layers: light behind, shape, words, flash
// ---------------------------------------------------------------------------

document.getElementById("root")!.innerHTML = `<div id="screen"><div id="glow"></div><div id="stage"></div><div id="vignette"></div><canvas id="grain" width="1920" height="1080"></canvas><div id="words"></div><div id="flash" style="opacity:0"></div></div>`;
const layer = (id: string) => document.getElementById(id)!;
// A little grain, always the same: without it, large soft lights show steps once compressed
{
  const draw = (layer("grain") as HTMLCanvasElement).getContext("2d")!;
  const image = draw.createImageData(1920, 1080);
  let seed = 11;
  for (let i = 0; i < image.data.length; i += 4) {
    seed = (seed * 16807) % 2147483647;
    image.data.fill(seed & 255, i, i + 3);
    image.data[i + 3] = 7;
  }
  draw.putImageData(image, 0, 0);
}
const words = createRoot(layer("words"));
let stage: Root | null = null;

let state: RootState | null = null;
function Grab() {
  const get = useThree((s) => s.get);
  useEffect(() => { state = get(); return () => { state = null; }; }, [get]);
  return null;
}

function glow([inner, outer]: [string, string], strength = 1, x = 50, y = 48) {
  layer("glow").style.background = `radial-gradient(ellipse 62% 74% at ${x}% ${y}%, ${inner}, ${outer} 48%, #000 100%)`;
  layer("glow").style.opacity = String(strength);
}

/** Words that arrive one after the other, out of focus, and leave together */
function Words({ children, t, at = 0, leave = Infinity, gap = 0.09, size, color }: { children: string; t: number; at?: number; leave?: number; gap?: number; size?: number; color?: string }) {
  const gone = both(between(t, leave, leave + 0.35));
  return (
    <div className="words" style={{ fontSize: size, color, opacity: 1 - gone, filter: gone ? `blur(${gone * 16}px)` : undefined, transform: `scale(${1 + gone * 0.06})` }}>
      {children.split(/(?<= )/).map((word, i) => {
        const u = out(between(t, at + i * gap, at + i * gap + 0.75));
        return <span key={i} style={{ opacity: u, filter: u < 1 ? `blur(${(1 - u) * 18}px)` : undefined, transform: `translateY(${(1 - u) * 46}px)` }}>{word}</span>;
      })}
    </div>
  );
}
const say = (content: ReactNode) => flushSync(() => words.render(content));
const Caption = ({ t, text, small, at = 0.15, leave }: { t: number; text: string; small?: string; at?: number; leave?: number }) => (
  <div className="caption">
    <Words t={t} at={at} leave={leave}>{text}</Words>
    {small && <span className="small" style={{ opacity: out(between(t, at + 0.35, at + 1)) * (leave ? 1 - between(t, leave, leave + 0.3) : 1) }}>{small}</span>}
  </div>
);

// ---------------------------------------------------------------------------
// The shape
// ---------------------------------------------------------------------------

type Props = Partial<Utraxis3DProps>;
const LIGHT: Props = { lightPosition: [-3, 5, 7], lightIntensity: 1.6, ambientIntensity: 0.45 };

function meshes(): THREE.Mesh[] {
  const found: THREE.Mesh[] = [];
  state?.scene.getObjectByName(SHAPE_NAME)?.traverse((object) => {
    if (object.name === MESH_NAME && (object as THREE.Mesh).geometry.attributes.position?.count) found.push(object as THREE.Mesh);
  });
  return found;
}

/** One shape in front of the camera, whose time only goes when it is told to */
class Actor {
  private time = 0;
  /** Where the camera stands to see all of it */
  home = new THREE.Vector3(0, 0, 8);
  constructor(private props: Props) {}

  draw(change: Props = {}, frameloop: "demand" | "never" = "never") {
    this.props = { ...this.props, ...change };
    flushSync(() => stage!.render(
      <Utraxis3D studio shadow={false} intro="none" interactive={false} zoom={8} fov={28} dpr={1.5} {...LIGHT} {...this.props} frameloop={frameloop}
        onError={(error) => console.error(error.message)}>
        <Grab />
      </Utraxis3D>
    ));
  }

  /** Wait until it is made, then find where to see it from. `share` is how much of the picture it fills. */
  async ready(share: number, poses: number[] = [0]) {
    const { animate } = this.props;
    this.draw({ animate: "none" }, "demand");
    let last = "";
    for (let same = 0, turns = 0; same < 10; turns++) {
      if (turns > 700) throw new Error("The shape was never ready");
      await wait(50);
      const key = meshes().map(({ geometry }) => `${geometry.id}:${!!geometry.attributes.color}`).join();
      same = key && key === last && (!this.props.solids || key.endsWith("true")) ? same + 1 : 0;
      last = key;
    }
    this.draw({ animate });
    await wait(150);
    this.time = performance.now();
    let far = 0;
    for (const pose of poses) {
      this.go(pose);
      this.fit(share);
      if (state!.camera.position.z > far) { far = state!.camera.position.z; this.home.copy(state!.camera.position); }
    }
    this.look();
  }

  private fit(share: number) {
    const camera = state!.camera as THREE.PerspectiveCamera;
    camera.position.set(0, 0, 8);
    camera.rotation.set(0, 0, 0);
    const point = new THREE.Vector3();
    for (let i = 0; i < 6; i++) {
      const box = new THREE.Box2();
      camera.updateMatrixWorld();
      for (const mesh of meshes()) {
        const { position } = mesh.geometry.attributes;
        mesh.updateWorldMatrix(true, false);
        for (let v = 0; v < position.count; v += 3) {
          point.fromBufferAttribute(position, v).applyMatrix4(mesh.matrixWorld).project(camera);
          box.expandByPoint(new THREE.Vector2(point.x, point.y));
        }
      }
      const size = box.getSize(new THREE.Vector2());
      const middle = box.getCenter(new THREE.Vector2());
      const half = Math.tan((camera.fov * Math.PI) / 360) * camera.position.z;
      camera.position.x += middle.x * half * camera.aspect;
      camera.position.y += middle.y * half;
      camera.position.z *= Math.max(size.x, size.y) / 2 / share;
    }
  }

  /** Let `seconds` go by */
  go(seconds: number) {
    const steps = Math.max(1, Math.ceil(seconds / 0.034));
    for (let i = 0; i < steps; i++) {
      this.time += seconds / steps;
      advance(this.time);
    }
  }

  /** Turn around it (radians), `near` 1 is home and smaller is closer; `up` and `side` shift the picture */
  look({ turn = 0, tilt = 0, near = 1, up = 0, side = 0, roll = 0 } = {}) {
    const { camera } = state!;
    const distance = this.home.z * near;
    const target = new THREE.Vector3(this.home.x + side * distance * 0.25, this.home.y + up * distance * 0.25, 0);
    camera.position.set(Math.sin(turn) * Math.cos(tilt), Math.sin(tilt), Math.cos(turn) * Math.cos(tilt)).multiplyScalar(distance).add(target);
    camera.up.set(Math.sin(roll), Math.cos(roll), 0);
    camera.lookAt(target);
    camera.updateMatrixWorld();
  }
}

// ---------------------------------------------------------------------------
// The shots
// ---------------------------------------------------------------------------

/** Prepares a shot, and gives what draws it at `t` seconds, `dt` after the image before */
type Scene = (length: number) => Promise<(t: number, dt: number) => void | Promise<void>>;

const title = (lines: (t: number, length: number) => ReactNode): Scene => async (length) => (t) => {
  glow(["#1a1442", "#07050f"], 0.55 + 0.25 * Math.sin(t));
  say(<div className="title full">{lines(t, length)}</div>);
};

/** Something flat, seen from the front, that rises */
const RISE = 8;
function rising(id: string, text: string, { share = 0.62, speed = 2.1, start = 0.5, small = undefined as string | undefined } = {}): Scene {
  return async (length) => {
    const source = id === "idea" ? null : (await sources()).find((entry) => entry.id === id)!;
    const light = source?.glow ?? ["#7467ff", "#241a66"] as [string, string];
    const [rotationX, rotationY] = source?.angle ?? [0.26, -0.5];
    const actor = new Actor({
      ...(source?.props ?? { text: "IDEA", font: "Bungee", depth: 2.6, smoothness: 0.5, material: "plastic", color: "#8f86ff" }),
      toneMapping: "neutral", rotationX, rotationY, animate: "rise", animateSpeed: speed,
    });
    // Seen at its flattest and at its thickest, then one whole turn of the loop later
    const cycle = RISE / speed;
    await actor.ready(share, [0, cycle * 0.4]);
    actor.go(cycle * 0.6 + start / speed);
    return (t, dt) => {
      if (dt) actor.go(dt);
      const u = t / length;
      actor.look({ turn: mix(-0.04, 0.12, u), near: mix(1.06, 0.9, out(u)), up: -0.14 });
      glow(light, out(between(t, 0, 0.5)));
      actor.go(0);
      say(<Caption t={t} text={text} small={small} at={0.1} />);
    };
  };
}

function structure(id: DemoId, angle: [number, number], colors: [string, string], props: Props, share: number, poses: number[], draw: (actor: Actor, t: number, dt: number, length: number) => ReactNode, rest = 0): Scene {
  return async (length) => {
    const actor = new Actor({ solids: demoSolids(id, (text) => text), rotationX: angle[0], rotationY: angle[1], shadow: true, toneMapping: "filmic", ...props });
    await actor.ready(share, poses);
    // The loop starts again: what was used to frame it is over
    if (rest) actor.go(rest);
    if (props.explode) { actor.draw({ explode: 0.001 }); await wait(600); }
    return (t, dt) => {
      glow(colors, 0.9);
      const content = draw(actor, t, dt, length);
      actor.go(0);
      say(content);
    };
  };
}

const MATERIALS: [string, Props][] = [
  ["Gold", { material: "gold", color: "#ffc23d" }],
  ["Glass", { material: "glass", color: "#9fd8ff" }],
  ["Marble", { material: "default", finish: "marble", finishStrength: 1, color: "#f4f0ea" }],
  ["Carbon", { material: "default", finish: "carbon", finishStrength: 1, color: "#3a3f4a" }],
  ["Chrome", { material: "chrome", color: "#ffffff" }],
  ["Wood", { material: "default", finish: "wood", finishStrength: 1, color: "#c98b52" }],
  ["Clay", { material: "clay", color: "#ff7a6e" }],
  ["Leather", { material: "default", finish: "leather", finishStrength: 1, color: "#9a4a2c" }],
];
/** Seconds that a structure takes to build itself, look around and go away */
const BUILD_SPEED = 1.12;
const BUILD = 12 / BUILD_SPEED;

/** Without an end, as a round rod: every material has something to reflect */
const INFINITY = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 200"><path d="M200 100C160 40 130 30 100 30C60 30 30 60 30 100S60 170 100 170C130 170 160 160 200 100S270 30 300 30C340 30 370 60 370 100S340 170 300 170C270 170 240 160 200 100Z" fill="none" stroke="#fff" stroke-width="40" stroke-linejoin="round" data-edge="rod"/></svg>`;
const PLAIN: Props = { finish: "none", finishStrength: 0.6 };

const SCENES: Record<string, Scene> = {
  open: title((t) => (
    <div style={{ transform: `scale(${1 + t * 0.018})` }}><Words t={t} at={0.35} leave={2.45} size={132}>Every idea starts flat.</Words></div>
  )),
  idea: rising("idea", "Until you raise it.", { share: 0.6, speed: 1.4, start: 0 }),
  sketch: rising("sketch", "A sketch."),
  pixels: rising("pixels", "A few pixels."),
  picture: rising("picture", "A picture."),
  logo: rising("logo", "Your logo."),
  bigger: title((t) => <div style={{ transform: `scale(${1 + t * 0.03})` }}><Words t={t} at={0.05} leave={1.6} size={190}>Now, go bigger.</Words></div>),
  cathedral: structure("cathedral", [0.34, 1.5], ["#6f63ff", "#1b1355"], { animate: "assemble", animateSpeed: BUILD_SPEED, lightIntensity: 1.35 }, 0.74, [0.72 * BUILD], (actor, t, dt, length) => {
    if (dt) actor.go(dt);
    const u = t / length;
    actor.look({ turn: mix(-0.25, 0.1, both(u)), tilt: mix(0.12, -0.04, both(u)), near: mix(0.6, 1, both(between(t, 0, 7))), up: mix(-0.4, -0.1, both(between(t, 0, 7))) });
    return <Caption t={t} at={4.4} text="1,106 parts. All yours." small="Every one can be moved, painted and printed." />;
  }, 0.28 * BUILD),
  apart: structure("locomotive", [0.36, -0.5], ["#ff8a66", "#43204f"], { explode: 1 }, 0.92, [0], (actor, t, dt, length) => {
    const amount = both(between(t, 0.3, 1.7)) - both(between(t, 2.7, 3.6));
    actor.draw({ explode: amount * 1.05 });
    if (dt) actor.go(dt);
    actor.look({ turn: mix(-0.22, 0.3, t / length), near: mix(0.62, 0.98, amount), up: -0.08 });
    return <Caption t={t} text="Take it apart." at={0.3} />;
  }),
  materials: async (length) => {
    const actor = new Actor({ svg: INFINITY, smoothness: 1, rotationX: 0.3, rotationY: -0.35, ...MATERIALS[0][1], lightIntensity: 2 });
    await actor.ready(0.66);
    let shown = 0;
    return async (t, dt) => {
      const index = Math.min(MATERIALS.length - 1, Math.floor(t / (length / MATERIALS.length)));
      if (index !== shown) {
        shown = index;
        actor.draw({ ...PLAIN, ...MATERIALS[index][1] });
        // Its surface is prepared by the graphics card
        for (let i = 0; i < 4; i++) { await wait(60); actor.go(0); }
      }
      if (dt) actor.go(dt);
      const own = t - (index * length) / MATERIALS.length;
      actor.look({ turn: mix(-0.55, 0.75, t / length), tilt: 0.05, near: 1 + 0.07 * (1 - out(between(own, 0, 0.5))), up: -0.12 });
      glow([["#8a5a12", "#1b1206"], ["#2b6f9e", "#08182a"], ["#6a6470", "#151318"], ["#2f3a55", "#07090f"], ["#5a4bd8", "#110c33"], ["#7a4a22", "#170d06"], ["#a8324a", "#220a18"], ["#7a3a1c", "#160904"]][index] as [string, string], 0.95);
      actor.go(0);
      say(<div className="caption">{MATERIALS[index][0]}</div>);
    };
  },
  mosaic: async (length) => {
    const actor = new Actor({
      text: "PLAY", font: "Bungee", depth: 2, color: "#ff5a6e", rotationX: 0.2, rotationY: -0.35, material: "plastic", toneMapping: "neutral",
      mosaic: { piece: "cube", count: 74, gap: 0.08, elasticity: 0.35, strength: 1, assemble: false }, burstKey: 0,
    });
    await actor.ready(0.7);
    let burst = 0;
    return (t, dt) => {
      const now = t >= 0.5 ? (t >= 2.5 ? 2 : 1) : 0;
      if (now !== burst) { burst = now; actor.draw({ burstKey: now }); }
      if (dt) actor.go(dt);
      actor.look({ turn: mix(-0.3, 0.35, t / length), near: mix(1.08, 0.94, both(t / length)), up: -0.14 });
      glow(["#ff6f8a", "#3b1554"], 0.85);
      actor.go(0);
      say(<Caption t={t} text="Break it. Rebuild it." at={0.4} />);
    };
  },
  editor: async (length) => {
    const { screens } = await fetch("/screens.json").then((response) => response.json()) as { screens: string[] };
    await Promise.all(screens.map(async (url) => { const image = new Image(); image.src = url; await image.decode(); }));
    return async (t) => {
      const u = t / length;
      const arrive = out(between(t, 0, 1.1));
      const index = Math.min(screens.length - 1, Math.floor((t / length) * screens.length));
      glow(["#5a4bd8", "#120c38"], 0.9);
      say(
        <>
          <div className="full" style={{ perspective: 2200 }}>
            <div className="window" style={{ opacity: arrive, transform: `translateY(${(1 - arrive) * 260}px) rotateX(${mix(26, 5, arrive) - u * 4}deg) rotateY(${mix(-16, 13, both(u))}deg) scale(${mix(0.9, 1.05, u)})` }}>
              {screens.map((url, i) => <img key={url} src={url} alt="" style={{ visibility: i === index ? "visible" : "hidden" }} />)}
            </div>
          </div>
          <div className="caption" style={{ bottom: 40, textShadow: "0 4px 40px #000, 0 0 90px #000" }}><Words t={t} at={0.5}>One workshop. In your browser.</Words></div>
        </>
      );
      await Promise.all([...document.images].map((image) => image.decode().catch(() => {})));
    };
  },
  print: structure("clock", [0.2, -0.5], ["#33b3a6", "#0d2440"], {}, 0.86, [0], (actor, t, dt, length) => {
    if (dt) actor.go(dt);
    actor.look({ turn: mix(-0.35, 0.3, t / length), near: mix(0.94, 0.86, t / length), side: -0.6 });
    return <><Side t={t}>Print it.</Side><Formats t={t} names={["STL", "3MF", "OBJ", "PLY"]} /></>;
  }),
  film: structure("city", [0.4, -0.5], ["#a99bff", "#2a1d74"], {}, 0.92, [0], (actor, t, dt, length) => {
    if (dt) actor.go(dt);
    actor.look({ turn: mix(0.45, -0.25, t / length), near: mix(1.04, 0.92, t / length), side: -0.6 });
    return <><Side t={t}>Film it.</Side><Formats t={t} names={["MP4", "WebM", "GIF", "4K PNG"]} /></>;
  }),
  ship: async (length) => {
    const actor = new Actor({ text: "Hello", font: "Bungee", depth: 2.2, smoothness: 0.6, material: "plastic", color: "#ffc23d", toneMapping: "neutral", rotationX: 0.2, rotationY: -0.4 });
    await actor.ready(0.38);
    return (t, dt) => {
      if (dt) actor.go(dt);
      actor.look({ turn: mix(-0.3, 0.45, t / length), side: -0.84, up: -0.02 });
      glow(["#8a5a12", "#1a0f2e"], 0.8);
      actor.go(0);
      const u = out(between(t, 0.1, 0.8));
      say(
        <>
          <div className="code" style={{ top: 420, opacity: u, transform: `translateX(${(u - 1) * 80}px)` }}>{"<"}<i>Utraxis3D</i>{"\n  text="}<b>"Hello"</b>{"\n  font="}<b>"Bungee"</b>{"\n  color="}<b>"#ffc23d"</b>{"\n/>"}</div>
          <div style={{ position: "absolute", left: 150, top: 230, fontSize: 130, fontWeight: 600, letterSpacing: "-0.035em" }}><Words t={t}>Ship it.</Words></div>
        </>
      );
    };
  },
  free: title((t) => (
    <div style={{ transform: `scale(${1 + t * 0.03})` }}><Words t={t} at={0.05} leave={1.6} gap={0.2} size={124}>{"No account. No install. Free."}</Words></div>
  )),
  end: async () => {
    const source = (await sources()).find(({ id }) => id === "logo")!;
    const speed = 1.9;
    const actor = new Actor({ ...source.props, toneMapping: "neutral", rotationX: 0.22, rotationY: -0.6, animate: "rise", animateSpeed: speed });
    await actor.ready(0.5, [0, (RISE / speed) * 0.4]);
    actor.go((RISE / speed) * 0.6 + 0.6 / speed);
    let passed = 0;
    return (t, dt) => {
      // It rises, looks around once and stays there
      const more = Math.min(dt, Math.max(0, 2.3 - passed));
      passed += more;
      if (more) actor.go(more);
      actor.look({ turn: 0.1 * Math.sin(Math.max(0, t - 2.3) * 0.7), near: mix(1.1, 1, out(t / 3)), up: -0.36 });
      glow(["#7467ff", "#1a1250"], out(between(t, 0, 0.8)) * (1 - between(t, 5.3, 6)));
      actor.go(0);
      layer("stage").style.opacity = String(1 - between(t, 5.3, 6));
      say(
        <div className="title full" style={{ justifyContent: "flex-end", paddingBottom: 96, opacity: 1 - between(t, 5.3, 6) }}>
          <Words t={t} at={0.9} size={150}>Utraxis 3D</Words>
          <div style={{ height: 14 }} /><Words t={t} at={1.5} size={46} color="#ffffffc8">What will you raise?</Words>
          <div style={{ marginTop: 34 }}><Words t={t} at={2.3} size={40} color="#ffc23d">utraxis-3d.vercel.app</Words></div>
          <div style={{ marginTop: 14 }}><Words t={t} at={2.7} size={26} color="#ffffff90">Web · Windows · Linux · by benzoXdev</Words></div>
        </div>
      );
    };
  },
};

function Side({ t, children }: { t: number; children: string }) {
  return <div style={{ position: "absolute", left: 150, top: 440, fontSize: 170, fontWeight: 600, letterSpacing: "-0.035em" }}><Words t={t} at={0}>{children}</Words></div>;
}
function Formats({ t, names }: { t: number; names: string[] }) {
  return (
    <div className="formats" style={{ left: 158, right: "auto", bottom: 380 }}>
      {names.map((name, i) => { const u = out(between(t, 0.3 + i * 0.09, 0.9 + i * 0.09)); return <span key={name} style={{ opacity: u, transform: `translateY(${(1 - u) * 24}px)` }}>{name}</span>; })}
    </div>
  );
}

// ---------------------------------------------------------------------------
// For the camera
// ---------------------------------------------------------------------------

let current: Awaited<ReturnType<Scene>> | null = null;
let hit = 0;
let before = 0;

declare global { interface Window { trailer: unknown } }
window.trailer = {
  /** The music, as a WAV file */
  async score() {
    const bytes = new Uint8Array(await score());
    let text = "";
    for (let i = 0; i < bytes.length; i += 32768) text += String.fromCharCode(...bytes.subarray(i, i + 32768));
    return btoa(text);
  },
  async start(id: string) {
    const shot = shotOf(id);
    stage?.unmount();
    layer("stage").innerHTML = "";
    layer("stage").style.opacity = "1";
    stage = createRoot(layer("stage"));
    state = null;
    before = 0;
    hit = shot.hit;
    current = await SCENES[id](shot.to - shot.from);
    await document.fonts.ready;
  },
  /** Draw the shot `t` seconds after its start. Time only goes forward. */
  async at(t: number) {
    await current!(t, t - before);
    before = t;
    layer("flash").style.opacity = String(hit === 2 ? 0.55 * (1 - out(between(t, 0, 0.45))) : hit === 1 ? 0.16 * (1 - out(between(t, 0, 0.25))) : 0);
    await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
  },
};
