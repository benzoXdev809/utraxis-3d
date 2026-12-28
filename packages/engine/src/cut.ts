/**
 * =============================================================================
 * Cutting
 * =============================================================================
 *
 * Cuts the triangles of a mesh until its edges are short, without opening it.
 * Painting needs points close to each other, and bending needs corners to
 * bend at.
 *
 * @packageDocumentation
 */

/** A list of numbers that grows without the cost of a JavaScript array. */
export class Buffer32<T extends Float32Array | Uint32Array> {
  data: T;
  length = 0;
  constructor(private type: new (size: number) => T, size = 1024) {
    this.data = new type(Math.max(16, size));
  }
  reserve(extra: number) {
    if (this.length + extra <= this.data.length) return;
    const next = new this.type(Math.max(this.data.length * 2, this.length + extra));
    next.set(this.data.subarray(0, this.length) as never);
    this.data = next;
  }
}

/**
 * Halve every edge longer than `limit` until none is left. Neighbors cut the
 * edge they share in the same place, so a closed mesh stays closed.
 *
 * `vertices` holds `stride` numbers per vertex, starting with its position.
 * `axes` says how much each axis counts in the length of an edge. New vertices
 * are added to `vertices` and `parts`; the new triangles are returned.
 */
export function cut(
  vertices: Buffer32<Float32Array>,
  stride: number,
  parts: number[],
  indices: Uint32Array,
  limit: number,
  [wx, wy, wz]: [number, number, number] = [1, 1, 1]
): Uint32Array {
  const limit2 = limit * limit;
  // Middles already made, listed by the lower end of their edge
  let first = new Int32Array(Math.max(1024, parts.length * 2)).fill(-1);
  const others = new Buffer32(Uint32Array, parts.length * 2);
  const made = new Buffer32(Uint32Array, parts.length * 2);
  const following = new Buffer32(Uint32Array, parts.length * 2);

  const middle = (a: number, b: number) => {
    let v = vertices.data;
    const x = v[a * stride] - v[b * stride];
    const y = v[a * stride + 1] - v[b * stride + 1];
    const z = v[a * stride + 2] - v[b * stride + 2];
    if (wx * x * x + wy * y * y + wz * z * z <= limit2) return -1;
    const low = a < b ? a : b;
    const high = a < b ? b : a;
    if (low >= first.length) {
      const next = new Int32Array(Math.max(first.length * 2, low + 1)).fill(-1);
      next.set(first);
      first = next;
    }
    for (let e = first[low]; e >= 0; e = following.data[e] - 1) {
      if (others.data[e] === high) return made.data[e];
    }
    const id = parts.length;
    others.reserve(1);
    made.reserve(1);
    following.reserve(1);
    const entry = others.length;
    others.data[others.length++] = high;
    made.data[made.length++] = id;
    following.data[following.length++] = first[low] + 1;
    first[low] = entry;
    vertices.reserve(stride);
    v = vertices.data;
    for (let k = 0; k < stride; k++) v[vertices.length + k] = (v[a * stride + k] + v[b * stride + k]) / 2;
    vertices.length += stride;
    parts.push(parts[a]);
    return id;
  };

  // A triangle that needs no cut never will: only the new ones are looked at again
  const done = new Buffer32(Uint32Array, indices.length * 4);
  const push = (into: Buffer32<Uint32Array>, i: number, j: number, k: number) => {
    into.reserve(3);
    into.data[into.length++] = i;
    into.data[into.length++] = j;
    into.data[into.length++] = k;
  };
  let todo = indices;
  while (todo.length > 0) {
    const next = new Buffer32(Uint32Array, todo.length * 2);
    for (let t = 0; t < todo.length; t += 3) {
      let a = todo[t], b = todo[t + 1], c = todo[t + 2];
      let ab = middle(a, b), bc = middle(b, c), ca = middle(c, a);
      const cuts = (ab < 0 ? 0 : 1) + (bc < 0 ? 0 : 1) + (ca < 0 ? 0 : 1);
      if (cuts === 0) { push(done, a, b, c); continue; }
      if (cuts === 3) {
        push(next, a, ab, ca);
        push(next, ab, b, bc);
        push(next, ca, bc, c);
        push(next, ab, bc, ca);
        continue;
      }
      // Turn the triangle so that its first edge is cut, and its last one is not
      while (ab < 0 || ca >= 0) {
        const [corner, edge] = [a, ab];
        a = b; b = c; c = corner;
        ab = bc; bc = ca; ca = edge;
      }
      if (cuts === 1) {
        push(next, a, ab, c);
        push(next, ab, b, c);
      } else {
        push(next, a, ab, c);
        push(next, ab, b, bc);
        push(next, ab, bc, c);
      }
    }
    todo = next.data.subarray(0, next.length);
  }
  return done.data.slice(0, done.length);
}
