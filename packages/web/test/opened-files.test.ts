import { describe, expect, it } from "vitest";
import { unpackFiles } from "@/lib/opened-files";

/** What the desktop app sends: see its `pack` function */
function pack(files: [string, string][]): ArrayBuffer {
  const number = (n: number) => new Uint8Array(new Uint32Array([n]).buffer);
  const block = (text: string) => {
    const data = new TextEncoder().encode(text);
    return [...number(data.length), ...data];
  };
  return new Uint8Array([...number(files.length), ...files.flatMap(([name, content]) => [...block(name), ...block(content)])]).buffer;
}

describe("unpackFiles", () => {
  it("gives the files back with their names and contents", async () => {
    const files = unpackFiles(pack([["été 3D.obj", "v 0 0 0"], ["été 3D.mtl", "newmtl a"]]));
    expect(files.map((file) => file.name)).toEqual(["été 3D.obj", "été 3D.mtl"]);
    expect(await Promise.all(files.map((file) => file.text()))).toEqual(["v 0 0 0", "newmtl a"]);
  });

  it("accepts an empty block", () => {
    expect(unpackFiles(pack([]))).toEqual([]);
  });
});
