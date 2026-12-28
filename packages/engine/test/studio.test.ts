/**
 * =============================================================================
 * Studio Tests
 * =============================================================================
 *
 * The studio must follow the device: without a graphics card, images that are
 * asked for faster than they are drawn pile up until the page is closed.
 */

import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { Backlog, freeze } from "../src/studio";

/** A graphics card that needs `cost` milliseconds for each image, one after the other */
function device(cost: number) {
  const state = { now: 0, free: 0, waiting: 0, most: 0 };
  const gl = {
    SYNC_GPU_COMMANDS_COMPLETE: 1,
    TIMEOUT_EXPIRED: 2,
    flush() {},
    fenceSync() {
      state.free = Math.max(state.free, state.now) + cost;
      state.most = Math.max(state.most, ++state.waiting);
      return { ready: state.free } as unknown as WebGLSync;
    },
    clientWaitSync: (sync: WebGLSync) => ((sync as unknown as { ready: number }).ready <= state.now ? 3 : 2),
    deleteSync() { state.waiting--; },
  };
  return { state, backlog: new Backlog(gl, () => state.now) };
}

describe("Backlog", () => {
  it("never lets images pile up on a slow device, and measures them", () => {
    const { state, backlog } = device(500);
    for (let drawn = 0; drawn < 20; state.now += 16) {
      if (!backlog.ready) continue;
      backlog.asked();
      drawn++;
    }
    expect(state.most).toBeLessThanOrEqual(3);
    expect(backlog.slowest).toBeGreaterThan(450);
    expect(backlog.slowest).toBeLessThan(550);
  });

  it("does not hold back a quick device", () => {
    const { state, backlog } = device(5);
    for (let i = 0; i < 100; i++, state.now += 16) {
      expect(backlog.ready).toBe(true);
      backlog.asked();
    }
    expect(backlog.slowest).toBeLessThan(20);
  });

  it("frees what it holds", () => {
    const { state, backlog } = device(1000);
    backlog.asked();
    backlog.asked();
    backlog.forget();
    expect(state.waiting).toBe(0);
    expect(backlog.ready).toBe(true);
  });
});

describe("freeze", () => {
  it("draws every image of a picture alike, while the page moves on", () => {
    let size = new THREE.Vector2(1920, 1080);
    let ratio = 1;
    const gl = {
      getSize: (target: THREE.Vector2) => target.copy(size),
      setSize: (x: number, y: number) => { size = new THREE.Vector2(x, y); },
      getPixelRatio: () => ratio,
      setPixelRatio: (value: number) => { ratio = value; },
    } as unknown as THREE.WebGLRenderer;
    const scene = new THREE.Scene();
    const group = new THREE.Group();
    const mesh = new THREE.Mesh();
    mesh.position.set(1, 2, 3);
    scene.add(group.add(mesh));
    const camera = new THREE.PerspectiveCamera(50, 16 / 9);
    camera.position.z = 5;
    const frozen = freeze(gl, scene, camera);
    const lens = camera.projectionMatrix.clone();

    // What an animation, the controls and a lower quality do between two images
    group.rotation.y = 1;
    mesh.visible = false;
    camera.position.x = 4;
    camera.aspect = 1;
    camera.updateProjectionMatrix();
    scene.updateMatrixWorld(true);
    camera.updateMatrixWorld(true);
    gl.setPixelRatio(0.8);
    gl.setSize(800, 600);

    frozen.hold();
    expect(new THREE.Vector3().setFromMatrixPosition(mesh.matrixWorld).toArray()).toEqual([1, 2, 3]);
    expect(mesh.visible).toBe(true);
    expect(new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld).toArray()).toEqual([0, 0, 5]);
    expect(camera.projectionMatrix.elements).toEqual(lens.elements);
    expect([...size.toArray(), ratio]).toEqual([1920, 1080, 1]);

    // Then everything goes on from where it is
    frozen.release();
    scene.updateMatrixWorld(true);
    expect(new THREE.Vector3().setFromMatrixPosition(mesh.matrixWorld).x).not.toBe(1);
  });
});
