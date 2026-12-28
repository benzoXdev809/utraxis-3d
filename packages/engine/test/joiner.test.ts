import { beforeAll, describe, expect, it, vi } from "vitest";
import type { ManifoldToplevel } from "manifold-3d";
import { composeSolids, defaultSolid, loadManifold } from "../src/build";
import { packSolids, unpackSolids, type JoinAnswer, type JoinRequest } from "../src/join-messages";
import { SolidJoiner } from "../src/joiner";
import type { SolidShape } from "../src/types";
import { inspect } from "./helpers";

let wasm: ManifoldToplevel;
beforeAll(async () => { wasm = await loadManifold(); });

const scene = (width = 20): SolidShape[] => [
  { ...defaultSolid("box", 0), size: [width, 20, 20] },
  { ...defaultSolid("cylinder", 1), hole: true, size: [8, 8, 40] },
  { ...defaultSolid("sphere", 4), at: [width, 0, 10], color: "#ff0000" },
];

/** A worker that answers when it is told to */
function workers() {
  const made: { asked: JoinRequest[]; answer: () => void; worker: Worker }[] = [];
  const start = () => {
    const asked: JoinRequest[] = [];
    const worker = {
      postMessage: (request: JoinRequest) => { asked.push(structuredClone(request)); },
      terminate: vi.fn(),
    } as unknown as Worker;
    const answer = () => {
      const { id, solids, art } = asked.at(-1)!;
      const { packed, buffers } = packSolids(composeSolids(wasm, solids, art));
      const data: JoinAnswer = structuredClone({ id, built: packed }, { transfer: buffers });
      worker.onmessage!({ data } as MessageEvent<JoinAnswer>);
    };
    made.push({ asked, answer, worker });
    return worker;
  };
  return { made, start };
}
const settled = () => new Promise((resolve) => setTimeout(resolve));

describe("joining in the background", () => {
  it("gives back exactly what joining on the spot gives", () => {
    const direct = composeSolids(wasm, scene());
    const { packed, buffers } = packSolids(composeSolids(wasm, scene()));
    const back = unpackSolids(structuredClone(packed, { transfer: buffers }));
    expect([...back.geometry!.attributes.position.array]).toEqual([...direct.geometry!.attributes.position.array]);
    expect([...back.geometry!.index!.array]).toEqual([...direct.geometry!.index!.array]);
    expect([...back.partOf]).toEqual([...direct.partOf]);
    expect(back.bounds).toEqual(direct.bounds);
    expect(back.box.equals(direct.box)).toBe(true);
    expect(back.holes.map(({ id }) => id)).toEqual([1]);
    expect(inspect(back.geometry!).openEdges).toBe(0);
    const empty = unpackSolids(structuredClone(packSolids(composeSolids(wasm, [])).packed));
    expect(empty.geometry).toBeNull();
    expect(empty.box.isEmpty()).toBe(true);
  });

  it("only gives the last scene asked for, one at a time", async () => {
    const { made, start } = workers();
    const joiner = new SolidJoiner(start);
    const results = [20, 24, 30].map((width) => joiner.join(scene(width), new Map()));
    await settled();
    // The second was dropped before it started
    expect(made[0].asked.map(({ solids }) => solids[0].size[0])).toEqual([20]);
    made[0].answer();
    await settled();
    expect(made[0].asked.map(({ solids }) => solids[0].size[0])).toEqual([20, 30]);
    made[0].answer();
    const [first, second, third] = await Promise.all(results);
    expect([first, second]).toEqual([null, null]);
    expect(third!.box.min.x).toBeCloseTo(-15);
    expect(made).toHaveLength(1);
  });

  it("says when a worker cannot be used, and can be asked again", async () => {
    const refused = new SolidJoiner(() => { throw new Error("no workers here"); });
    await expect(refused.join(scene(), new Map())).rejects.toThrow("no workers here");

    const { made, start } = workers();
    const joiner = new SolidJoiner(start);
    const lost = joiner.join(scene(), new Map());
    await settled();
    made[0].worker.onerror!({ message: "blocked", preventDefault: () => {} } as ErrorEvent);
    await expect(lost).rejects.toThrow("blocked");
    expect(made[0].worker.terminate).toHaveBeenCalled();
    const again = joiner.join(scene(), new Map());
    await settled();
    made[1].answer();
    expect((await again)!.ids).toEqual([0, 4]);
  });

  it("lets go of a scene that is closed meanwhile", async () => {
    const { made, start } = workers();
    const joiner = new SolidJoiner(start);
    const [running, next] = [joiner.join(scene(), new Map()), joiner.join(scene(30), new Map())];
    await settled();
    joiner.dispose();
    expect(await Promise.all([running, next])).toEqual([null, null]);
    expect(made[0].worker.terminate).toHaveBeenCalled();
  });
});

describe("solids made once", () => {
  it("keeps every copy apart when joined, each with its own faces", () => {
    const row = [0, 1, 2].map((id): SolidShape => ({ ...defaultSolid("box", id), size: [10, 10, 10], at: [id * 10, 0, 5] }));
    const built = composeSolids(wasm, row);
    expect(new Set(built.partOf)).toEqual(new Set([0, 1, 2]));
    const { volume, openEdges } = inspect(built.geometry!);
    expect(volume).toBeCloseTo(3000);
    expect(openEdges).toBe(0);
    const position = built.geometry!.attributes.position;
    built.partOf.forEach((id, v) => expect(Math.abs(position.getX(v) - id * 10)).toBeLessThanOrEqual(5.001));
  });
});
