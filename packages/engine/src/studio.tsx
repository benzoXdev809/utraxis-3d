/**
 * =============================================================================
 * Studio Rendering
 * =============================================================================
 *
 * Shadows that a shape casts on itself and on the floor. While something moves,
 * one shadow map per image. Once everything is still, many slightly different
 * images are added up: light from every direction, a light that is not a point,
 * and a camera that shifts by less than a pixel. Hollows get darker, shadows
 * get soft and edges get clean, as in a photo studio.
 *
 * @packageDocumentation
 */

import { useEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { SELECTION_NAME, SHADOW_NAME, SHAPE_NAME } from "./names";

/** Images added up on screen, and in a picture */
const ON_SCREEN = 72;
export const IN_PICTURE = 160;
/** Directions looked at for each image, and in all: they are what the floor needs most */
const SKY_PER_IMAGE = 2;
const SKY = IN_PICTURE * SKY_PER_IMAGE;
/** Milliseconds without a change before the image is refined */
const STILL_FOR = 160;
/** Images after which the hollows are as dark as they get: fewer directions would show as stripes */
const FADE = 28;
/** Milliseconds one image may take before the device is left alone */
const TOO_SLOW = 220;
/** Images handed to the graphics card before the first of them is ready */
const AHEAD = 3;
/** Milliseconds a picture may take: past them, it is delivered as refined as it is */
const PATIENCE = 20_000;
/** How much of the light from all around a hollow can lose */
const DEPTH = 0.82;
/** Half the width of the light, seen from the shape */
const LIGHT_WIDTH = 0.07;
const MAP_SIZE = 2048;

export interface StudioHandle {
  /**
   * Draw a refined image on the canvas, at its present size. `floor` is false
   * for a shape without its shadow on the ground, to cut it out. After `patience`
   * milliseconds the image stays as it is: a device without a graphics card
   * would need minutes for all of its samples.
   */
  still: (options?: { samples?: number; floor?: boolean; patience?: number }) => Promise<void>;
}

/** The studio of a scene, when it has one. For exports. */
export const studioOf = (scene: THREE.Object3D): StudioHandle | null => (scene.userData.studio as StudioHandle | undefined) ?? null;

// ---------------------------------------------------------------------------
// What is lit
// ---------------------------------------------------------------------------

const isGlass = (material: THREE.Material) => (material as THREE.MeshPhysicalMaterial).transmission > 0.3 || (material.transparent && material.opacity < 0.7);

/** The meshes of the shape that are really there: no frames, handles or cursors. */
function meshesOf(shape: THREE.Object3D | undefined): THREE.Mesh[] {
  const found: THREE.Mesh[] = [];
  const visit = (object: THREE.Object3D) => {
    if (!object.visible || object.name === SELECTION_NAME) return;
    if (object instanceof THREE.Mesh) found.push(object);
    object.children.forEach(visit);
  };
  if (shape) visit(shape);
  return found;
}

/** Numbers spread evenly over a square, however many are taken */
const spread = (i: number): [number, number] => [(0.5 + i * 0.7548776662466927) % 1, (0.5 + i * 0.5698402909980532) % 1];

function direction(i: number, target: THREE.Vector3) {
  const [u, v] = spread(i);
  const z = 1 - 2 * u;
  const flat = Math.sqrt(1 - z * z);
  return target.set(flat * Math.cos(v * Math.PI * 2), z, flat * Math.sin(v * Math.PI * 2));
}

function makeSun() {
  const sun = new THREE.DirectionalLight();
  sun.castShadow = true;
  sun.shadow.mapSize.set(MAP_SIZE, MAP_SIZE);
  return sun;
}

/** Aim a light at the shape from one direction, with a shadow that just covers it. */
function aim(sun: THREE.DirectionalLight, from: THREE.Vector3, { center, radius }: THREE.Sphere) {
  sun.position.copy(center).addScaledVector(from, radius * 2);
  sun.target.position.copy(center);
  sun.target.updateMatrixWorld();
  sun.updateMatrixWorld();
  const { camera } = sun.shadow;
  if (camera.right !== radius) {
    [camera.left, camera.right, camera.bottom, camera.top] = [-radius, radius, -radius, radius];
    [camera.near, camera.far] = [radius * 0.5, radius * 3.5];
    camera.updateProjectionMatrix();
  }
  // About a point and a half of the shadow map: enough not to shade itself
  sun.shadow.normalBias = (radius * 3) / sun.shadow.mapSize.x;
  sun.shadow.bias = -0.0004;
}

// ---------------------------------------------------------------------------
// How fast the device is
// ---------------------------------------------------------------------------

/**
 * Tells when images are really drawn. Asking for one returns at once, whatever
 * it costs: without a graphics card, hundreds of them would pile up until the
 * browser gives up on the page.
 */
export class Backlog {
  private pending: { sync: WebGLSync; since: number }[] = [];
  /** Milliseconds the slowest image took since this was last set to 0 */
  slowest = 0;
  private cameOut = 0;

  constructor(private gl: Pick<WebGL2RenderingContext, "fenceSync" | "clientWaitSync" | "deleteSync" | "flush" | "SYNC_GPU_COMMANDS_COMPLETE" | "TIMEOUT_EXPIRED">, private clock = () => performance.now()) {}

  /** An image was just asked for */
  asked() {
    const sync = this.gl.fenceSync(this.gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    this.gl.flush();
    if (sync) this.pending.push({ sync, since: this.clock() });
  }

  /** Whether the device is ready for one more */
  get ready() {
    while (this.pending.length > 0) {
      const { sync, since } = this.pending[0];
      if (this.gl.clientWaitSync(sync, 0, 0) === this.gl.TIMEOUT_EXPIRED) break;
      this.gl.deleteSync(sync);
      this.pending.shift();
      const now = this.clock();
      this.slowest = Math.max(this.slowest, now - Math.max(since, this.cameOut));
      this.cameOut = now;
    }
    return this.pending.length < AHEAD;
  }

  forget() {
    for (const { sync } of this.pending) this.gl.deleteSync(sync);
    this.pending = [];
    this.slowest = 0;
  }
}

/**
 * Holds a scene as it is now, whatever moves it or resizes its canvas between
 * two images: the page keeps running while a picture is refined, and a slow
 * device leaves it a lot of time. Call `hold` before each image.
 */
export function freeze(
  gl: Pick<THREE.WebGLRenderer, "getSize" | "setSize" | "getPixelRatio" | "setPixelRatio">,
  scene: THREE.Scene,
  camera: THREE.Camera,
) {
  scene.updateMatrixWorld();
  camera.updateMatrixWorld();
  const places: [THREE.Object3D, THREE.Matrix4, boolean][] = [];
  scene.traverse((object) => { places.push([object, object.matrixWorld.clone(), object.visible]); });
  const eye = camera.matrixWorld.clone();
  const lens = camera instanceof THREE.PerspectiveCamera ? { aspect: camera.aspect, fov: camera.fov, near: camera.near, far: camera.far, zoom: camera.zoom } : null;
  const size = gl.getSize(new THREE.Vector2());
  const ratio = gl.getPixelRatio();
  const automatic = [scene.matrixWorldAutoUpdate, camera.matrixWorldAutoUpdate];
  scene.matrixWorldAutoUpdate = camera.matrixWorldAutoUpdate = false;
  return {
    hold() {
      if (gl.getPixelRatio() !== ratio) gl.setPixelRatio(ratio);
      if (!gl.getSize(new THREE.Vector2()).equals(size)) gl.setSize(size.x, size.y, false);
      for (const [object, place, visible] of places) {
        object.matrixWorld.copy(place);
        object.visible = visible;
      }
      camera.matrixWorld.copy(eye);
      camera.matrixWorldInverse.copy(eye).invert();
      if (lens) Object.assign(camera, lens);
      (camera as THREE.PerspectiveCamera).updateProjectionMatrix?.();
    },
    release() {
      [scene.matrixWorldAutoUpdate, camera.matrixWorldAutoUpdate] = automatic;
    },
  };
}

// ---------------------------------------------------------------------------
// Adding images up
// ---------------------------------------------------------------------------

const QUAD_VERTEX = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

function quadMaterial(fragmentShader: string, uniforms: Record<string, THREE.IUniform>, add: boolean) {
  return new THREE.ShaderMaterial({
    vertexShader: QUAD_VERTEX,
    fragmentShader,
    uniforms,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
    ...(add
      ? { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor }
      : { blending: THREE.NoBlending }),
  });
}

class Accumulator {
  /** Images added up so far */
  count = 0;
  /** Where light from all around does not reach, added up. It outlives a change of color */
  private skyCount = 0;
  private skyKey = "";
  private size = new THREE.Vector2();
  private frame: THREE.FramebufferTexture | null = null;
  private image: THREE.WebGLRenderTarget | null = null;
  private skyImage: THREE.WebGLRenderTarget | null = null;
  private skySum: THREE.WebGLRenderTarget | null = null;
  private sky = new THREE.Scene();
  private skyLight = makeSun();
  private white = [THREE.FrontSide, THREE.DoubleSide].map((side) => new THREE.MeshLambertMaterial({ side }));
  private sphere = new THREE.Sphere();
  private quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  private quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private add = quadMaterial(
    "uniform sampler2D map; varying vec2 vUv; void main() { gl_FragColor = texture2D(map, vUv); }",
    { map: { value: null } }, true,
  );
  private show = quadMaterial(`
    uniform sampler2D image;
    uniform sampler2D sky;
    uniform float images;
    uniform float skies;
    uniform float depth;
    varying vec2 vUv;
    void main() {
      vec4 color = texture2D(image, vUv) / images;
      // A surface open to the whole sky gets a quarter of its light: half of it is behind
      float open = min(1.0, texture2D(sky, vUv).r / skies * 4.0);
      // A few directions that are hidden from afar would show as faint spots
      float shut = 1.0 - open;
      float light = 1.0 - depth * 1.12 * shut * shut / (shut + 0.12);
      gl_FragColor = vec4(color.rgb * light, 1.0 - (1.0 - color.a) * light);
    }`,
  { image: { value: null }, sky: { value: null }, images: { value: 1 }, skies: { value: 1 }, depth: { value: 0 } }, false);

  constructor(private gl: THREE.WebGLRenderer) {
    // The light is worth its cosine at each point
    this.skyLight.intensity = Math.PI;
    this.quad.frustumCulled = false;
  }

  private resize() {
    const size = this.gl.getDrawingBufferSize(new THREE.Vector2());
    if (this.image && size.equals(this.size)) return;
    this.free();
    this.size.copy(size);
    const context = this.gl.getContext();
    const precise = !!context.getExtension("EXT_color_buffer_float") && !!context.getExtension("EXT_float_blend");
    const sum = { type: precise ? THREE.FloatType : THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter } as const;
    this.frame = new THREE.FramebufferTexture(size.x, size.y);
    this.image = new THREE.WebGLRenderTarget(size.x, size.y, sum);
    this.skyImage = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    this.skySum = new THREE.WebGLRenderTarget(size.x, size.y, { ...sum, type: THREE.HalfFloatType });
    this.skyKey = "";
  }

  private free() {
    this.frame?.dispose();
    for (const target of [this.image, this.skyImage, this.skySum]) target?.dispose();
    this.frame = this.image = this.skyImage = this.skySum = null;
  }

  dispose() {
    this.free();
    this.clearSky();
    this.skyLight.shadow.dispose();
    this.white.forEach((material) => material.dispose());
    this.quad.geometry.dispose();
    this.add.dispose();
    this.show.dispose();
  }

  private clearSky() {
    for (const object of this.sky.children) if (object instanceof THREE.InstancedMesh) object.instanceMatrix = new THREE.InstancedBufferAttribute(new Float32Array(0), 16);
    this.sky.clear();
  }

  /** Everything the shade depends on: where things are, not their color */
  private keyOf(meshes: THREE.Mesh[], camera: THREE.Camera, floor: THREE.Object3D) {
    return [
      ...camera.matrixWorld.elements, ...camera.projectionMatrix.elements, floor.visible, ...floor.matrixWorld.elements,
      ...meshes.flatMap((mesh) => [mesh.geometry.id, mesh.geometry.drawRange.count, (mesh.geometry.attributes.position as THREE.BufferAttribute).version, (mesh as THREE.InstancedMesh).instanceMatrix?.version, ...mesh.matrixWorld.elements]),
    ].join();
  }

  /** Whether the shade found earlier still fits: only colors changed since */
  fits(meshes: THREE.Mesh[], floor: THREE.Mesh, camera: THREE.Camera) {
    return this.skyCount >= FADE && this.keyOf(meshes, camera, floor) === this.skyKey;
  }

  /** Start over. The shade is kept when nothing moved. */
  begin(meshes: THREE.Mesh[], sphere: THREE.Sphere, floor: THREE.Mesh, camera: THREE.Camera) {
    this.resize();
    this.count = 0;
    const key = this.keyOf(meshes, camera, floor);
    if (key === this.skyKey) return;
    this.skyKey = key;
    this.skyCount = 0;
    this.sphere.copy(sphere);
    this.clearSky();
    this.sky.add(this.skyLight, this.skyLight.target);
    const stand = (mesh: THREE.Mesh, casts: boolean) => {
      const material = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
      if (isGlass(material) || material.polygonOffset) return;
      const white = this.white[material.side === THREE.DoubleSide ? 1 : 0];
      let copy: THREE.Mesh;
      if (mesh instanceof THREE.InstancedMesh) {
        const instanced = new THREE.InstancedMesh(mesh.geometry, white, mesh.count);
        instanced.instanceMatrix = mesh.instanceMatrix;
        copy = instanced;
      } else {
        copy = new THREE.Mesh(mesh.geometry, white);
      }
      copy.matrixAutoUpdate = false;
      copy.matrixWorldAutoUpdate = false;
      copy.matrixWorld.copy(mesh.matrixWorld);
      copy.frustumCulled = false;
      copy.castShadow = casts;
      copy.receiveShadow = true;
      this.sky.add(copy);
    };
    for (const mesh of meshes) stand(mesh, true);
    // The floor only receives: light that comes up through it stands for what it reflects
    if (floor.visible) {
      const copy = new THREE.Mesh(floor.geometry, this.white[0]);
      copy.matrixAutoUpdate = false;
      copy.matrixWorldAutoUpdate = false;
      copy.matrixWorld.copy(floor.matrixWorld);
      copy.receiveShadow = true;
      this.sky.add(copy);
    }
  }

  private pass(material: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget | null) {
    this.quad.material = material;
    this.gl.setRenderTarget(target);
    this.gl.render(this.quad, this.quadCamera);
  }

  /** Draw one more image. `draw` puts the scene on the canvas. */
  sample(camera: THREE.PerspectiveCamera, draw: (index: number) => void) {
    const { gl, frame, image, skyImage, skySum } = this;
    if (!frame || !image || !skyImage || !skySum) return;
    const { x: width, y: height } = this.size;
    const autoClear = gl.autoClear;
    const clearColor = gl.getClearColor(new THREE.Color());
    const clearAlpha = gl.getClearAlpha();
    const [jx, jy] = this.count === 0 ? [0.5, 0.5] : spread(this.count);
    camera.setViewOffset(width, height, jx - 0.5, jy - 0.5, width, height);
    try {
      draw(this.count);
      gl.setRenderTarget(null);
      gl.copyFramebufferToTexture(frame);

      if (this.count === 0) {
        gl.setRenderTarget(image);
        gl.setClearColor(0x000000, 0);
        gl.clear();
      }
      if (this.skyCount === 0) {
        gl.setRenderTarget(skySum);
        gl.setClearColor(0x000000, 0);
        gl.clear();
      }
      gl.autoClear = false;
      this.add.uniforms.map.value = frame;
      this.pass(this.add, image);
      this.count++;

      for (let i = 0; i < SKY_PER_IMAGE && this.skyCount < SKY; i++) {
        aim(this.skyLight, direction(this.skyCount, new THREE.Vector3()), this.sphere);
        gl.setRenderTarget(skyImage);
        // Where there is nothing, nothing is hidden
        gl.setClearColor(new THREE.Color().setRGB(0.25, 0.25, 0.25), 1);
        gl.clear();
        gl.render(this.sky, camera);
        this.add.uniforms.map.value = skyImage.texture;
        this.pass(this.add, skySum);
        this.skyCount++;
      }
    } finally {
      camera.clearViewOffset();
      gl.setRenderTarget(null);
      gl.autoClear = autoClear;
      gl.setClearColor(clearColor, clearAlpha);
    }
  }

  /** Put the image added up so far on the canvas. */
  present() {
    if (!this.image || !this.skySum || this.count === 0) return;
    const { uniforms } = this.show;
    uniforms.image.value = this.image.texture;
    uniforms.sky.value = this.skySum.texture;
    uniforms.images.value = this.count;
    uniforms.skies.value = Math.max(1, this.skyCount);
    uniforms.depth.value = DEPTH * THREE.MathUtils.smoothstep(this.skyCount, 2, FADE);
    this.pass(this.show, null);
  }

  get done() { return this.count >= ON_SCREEN; }
}

// ---------------------------------------------------------------------------
// In the scene
// ---------------------------------------------------------------------------

/** Takes over drawing the scene, and holds its main light. */
export function Studio({ lightPosition, lightIntensity, floor: withFloor, refine, coarse = false }: {
  lightPosition: [number, number, number];
  lightIntensity: number;
  /** Shadow on a floor under shapes that stand upright */
  floor: boolean;
  /** Refine the image once nothing moves */
  refine: boolean;
  /** Shadows with fewer details, for a device that is too slow */
  coarse?: boolean;
}) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  const invalidate = useThree((s) => s.invalidate);
  const sun = useMemo(makeSun, []);
  const floor = useMemo(() => {
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShadowMaterial({ opacity: 0.32 }));
    plane.name = SHADOW_NAME;
    plane.receiveShadow = true;
    plane.matrixAutoUpdate = false;
    plane.raycast = () => {};
    return plane;
  }, []);
  const state = useRef({ quiet: undefined as ReturnType<typeof setTimeout> | undefined, frame: 0, busy: false, slow: false });
  const settings = useRef({ lightPosition, withFloor, refine });
  settings.current = { lightPosition, withFloor, refine };
  sun.intensity = lightIntensity;

  useEffect(() => {
    const size = coarse ? MAP_SIZE / 2 : MAP_SIZE;
    if (sun.shadow.mapSize.x === size) return;
    sun.shadow.mapSize.set(size, size);
    sun.shadow.dispose();
    sun.shadow.map = null;
    invalidate();
  }, [sun, coarse, invalidate]);

  const tools = useMemo(() => {
    const accumulator = new Accumulator(gl);
    const backlog = new Backlog(gl.getContext() as WebGL2RenderingContext);
    const sphere = new THREE.Sphere();
    const toLight = new THREE.Vector3();
    const across = new THREE.Vector3();
    const up = new THREE.Vector3();
    let meshes: THREE.Mesh[] = [];

    /** Look at the shape as it is now: what casts a shadow, how large it is, where it stands. */
    const survey = (withFloor = settings.current.withFloor) => {
      scene.updateMatrixWorld();
      const shape = scene.getObjectByName(SHAPE_NAME);
      meshes = meshesOf(shape);
      const box = new THREE.Box3();
      for (const mesh of meshes) {
        const glass = isGlass(Array.isArray(mesh.material) ? mesh.material[0] : mesh.material);
        mesh.castShadow = !glass;
        mesh.receiveShadow = !glass;
        if (mesh.geometry.attributes.position?.count) box.expandByObject(mesh);
      }
      if (box.isEmpty()) sphere.set(new THREE.Vector3(), 1);
      else box.getBoundingSphere(sphere);
      sphere.radius = Math.max(0.01, sphere.radius) * 1.02;

      floor.visible = withFloor && !!shape?.userData.upright && !box.isEmpty();
      if (floor.visible && shape) {
        // The lowest point along the axis on which the shape stands
        const inverse = shape.matrixWorld.clone().invert();
        let lowest = Infinity;
        for (const mesh of meshes) {
          if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
          const own = (mesh instanceof THREE.InstancedMesh ? (mesh.computeBoundingBox(), mesh.boundingBox!) : mesh.geometry.boundingBox!).clone();
          lowest = Math.min(lowest, own.applyMatrix4(inverse.clone().multiply(mesh.matrixWorld)).min.y);
        }
        const wide = 60 / shape.scale.x;
        floor.matrix.copy(shape.matrixWorld)
          .multiply(new THREE.Matrix4().makeTranslation(0, lowest - 0.002 / shape.scale.y, 0))
          .multiply(new THREE.Matrix4().makeRotationX(-Math.PI / 2))
          .multiply(new THREE.Matrix4().makeScale(wide, wide, 1));
        floor.matrixWorldNeedsUpdate = true;
        floor.updateMatrixWorld(true);
      }
      // One shadow under the shape is enough
      scene.traverse((object) => { if (object.name === SHADOW_NAME && object !== floor) object.visible = !floor.visible && withFloor; });
    };

    /** The `index`-th image: the light comes from a slightly different place each time. */
    const draw = (index: number) => {
      const [x, y, z] = settings.current.lightPosition;
      toLight.set(x, y, z);
      if (toLight.lengthSq() < 1e-6) toLight.set(0, 1, 0);
      toLight.normalize();
      if (index > 0) {
        across.set(0, 1, 0).cross(toLight);
        if (across.lengthSq() < 1e-4) across.set(1, 0, 0);
        across.normalize();
        up.crossVectors(toLight, across);
        const [u, v] = spread(index * 3 + 1);
        const away = Math.sqrt(u) * LIGHT_WIDTH;
        toLight.addScaledVector(across, away * Math.cos(v * Math.PI * 2)).addScaledVector(up, away * Math.sin(v * Math.PI * 2)).normalize();
      }
      aim(sun, toLight, sphere);
      gl.render(scene, camera);
    };

    const fits = () => accumulator.fits(meshes, floor, camera);
    const begin = () => accumulator.begin(meshes, sphere, floor, camera);
    const sample = () => {
      accumulator.sample(camera as THREE.PerspectiveCamera, draw);
      backlog.asked();
    };
    return { accumulator, backlog, survey, draw, fits, begin, sample };
  }, [gl, scene, camera, sun, floor]);

  // Any image asked for by the scene means that something changed
  useFrame(() => {
    const current = state.current;
    if (current.busy) return;
    clearTimeout(current.quiet);
    cancelAnimationFrame(current.frame);
    tools.survey();
    if (!settings.current.refine || current.slow || !(camera instanceof THREE.PerspectiveCamera)) {
      tools.draw(0);
      return;
    }
    // The shade of the last still image stays as long as nothing moves
    const kept = tools.fits();
    if (kept) {
      tools.begin();
      tools.sample();
      tools.accumulator.present();
    } else {
      tools.draw(0);
    }
    let last = 0;
    let slowFrames = 0;
    const step = (now: number) => {
      if (current.busy) return;
      const { ready } = tools.backlog;
      if ((last && now - last > TOO_SLOW) || tools.backlog.slowest > TOO_SLOW) slowFrames++;
      tools.backlog.slowest = 0;
      last = now;
      if (slowFrames > 2) {
        current.slow = true;
        tools.draw(0);
        return;
      }
      if (!ready) {
        current.frame = requestAnimationFrame(step);
        return;
      }
      tools.sample();
      tools.accumulator.present();
      if (!tools.accumulator.done) current.frame = requestAnimationFrame(step);
    };
    current.quiet = setTimeout(() => {
      if (!kept) tools.begin();
      current.frame = requestAnimationFrame(step);
    }, STILL_FOR);
  }, 1);

  useEffect(() => {
    const current = state.current;
    const handle: StudioHandle = {
      still: async ({ samples = IN_PICTURE, floor: onFloor = true, patience = PATIENCE } = {}) => {
        current.busy = true;
        clearTimeout(current.quiet);
        cancelAnimationFrame(current.frame);
        tools.survey(onFloor && settings.current.withFloor);
        const frozen = freeze(gl, scene, camera);
        try {
          tools.begin();
          const start = performance.now();
          let pause = start;
          for (let i = 0; i < samples; i++) {
            frozen.hold();
            tools.sample();
            // Hand over to the page now and then: a frozen tab looks like a crash
            while (!tools.backlog.ready || performance.now() - pause > 60) {
              await new Promise((resolve) => setTimeout(resolve));
              pause = performance.now();
            }
            if (performance.now() - start > patience) break;
          }
          frozen.hold();
          tools.accumulator.present();
        } finally {
          frozen.release();
          current.busy = false;
        }
      },
    };
    scene.userData.studio = handle;
    return () => {
      if (scene.userData.studio === handle) delete scene.userData.studio;
      clearTimeout(current.quiet);
      cancelAnimationFrame(current.frame);
      tools.backlog.forget();
      tools.accumulator.dispose();
      scene.traverse((object) => { if (object.name === SHADOW_NAME) object.visible = true; });
    };
  }, [gl, scene, camera, tools]);

  useEffect(() => () => {
    sun.shadow.dispose();
    floor.geometry.dispose();
    (floor.material as THREE.Material).dispose();
  }, [sun, floor]);

  useEffect(() => { invalidate(); }, [lightPosition, lightIntensity, withFloor, refine, invalidate]);

  return (
    <>
      <primitive object={sun} />
      <primitive object={sun.target} />
      <primitive object={floor} />
    </>
  );
}
