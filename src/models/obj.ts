/** Reads the parts of OBJ files that Antistatic uses, and builds its primitive shapes. */

/** Faces of one part that share a material. */
export interface ModelSlice {
  /** First vertex, and how many. */
  start: number;
  count: number;
  /** MTL file and the material's name in it. Absent for faces without one. */
  library?: string;
  material?: string;
}

/** One named object, with three vertices to a triangle. */
export interface ModelPart {
  name: string;
  positions: Float32Array;
  normals: Float32Array;
  slices: ModelSlice[];
  /** Largest coordinate in the file it came from, which `size` is measured against. */
  extent: number;
}

const faceNormal = (positions: number[], at: number): [number, number, number] => {
  const edge = (corner: number, axis: number) =>
    positions[at + corner * 3 + axis] - positions[at + axis];
  const [ax, ay, az, bx, by, bz] = [1, 2].flatMap((corner) =>
    [0, 1, 2].map((axis) => edge(corner, axis))
  );
  const normal = [ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx];
  const length = Math.hypot(...normal) || 1;
  return normal.map((value) => value / length) as [number, number, number];
};

/**
 * Parse every part of an OBJ file. Slices follow the game: each `usemtl` starts
 * one, even without faces, because fighters color slices by their position.
 */
export const parseObj = (text: string): ModelPart[] => {
  const vertices: number[] = [];
  const directions: number[] = [];
  const parts: ModelPart[] = [];
  let extent = 0;
  let library: string | undefined;
  let material: string | undefined;

  let name = '';
  let named = false;
  let positions: number[] = [];
  let normals: number[] = [];
  let slices: ModelSlice[] = [];
  let start = 0;
  let declared = false;

  const endSlice = () => {
    const end = positions.length / 3;
    slices.push({ start, count: end - start, ...(material && { library, material }) });
    start = end;
  };
  const endPart = () => {
    endSlice();
    parts.push({
      name,
      positions: new Float32Array(positions),
      normals: new Float32Array(normals),
      slices,
      extent: 0,
    });
    positions = [];
    normals = [];
    slices = [];
    start = 0;
    declared = false;
  };
  const index = (value: string | undefined, count: number): number => {
    const number = Number(value || 0);
    return number < 0 ? count + number : number - 1;
  };

  for (const line of text.split('\n')) {
    const words = line.split('#', 1)[0].trim().split(/\s+/);
    switch (words[0]) {
      case 'v':
        if (words.length < 4 || !words.slice(1, 4).map(Number).every(Number.isFinite)) {
          throw new Error('Invalid OBJ vertex');
        }
        for (let axis = 1; axis <= 3; axis++) {
          const value = Number(words[axis]);
          vertices.push(value);
          extent = Math.max(extent, Math.abs(value));
        }
        break;
      case 'vn':
        directions.push(Number(words[1]), Number(words[2]), Number(words[3]));
        break;
      case 'f': {
        const corners = words.slice(1).map((word) => word.split('/'));
        for (let side = 1; side < corners.length - 1; side++) {
          const triangle = [corners[0], corners[side], corners[side + 1]];
          const at = positions.length;
          for (const [vertex] of triangle) {
            const from = index(vertex, vertices.length / 3) * 3;
            if (!Number.isInteger(from) || from < 0 || from + 2 >= vertices.length)
              throw new Error('Invalid OBJ face index');
            positions.push(vertices[from], vertices[from + 1], vertices[from + 2]);
          }
          const normal = faceNormal(positions, at);
          for (const [, , direction] of triangle) {
            const from = index(direction, directions.length / 3) * 3;
            const explicit = directions.slice(from, from + 3);
            normals.push(
              ...(from >= 0 && explicit.length === 3 && explicit.every(Number.isFinite)
                ? explicit
                : normal)
            );
          }
        }
        break;
      }
      case 'o':
      case 'g':
        if (named) endPart();
        named = true;
        name = words[1];
        break;
      case 'mtllib':
        library = words[1];
        break;
      case 'usemtl':
        if (material && (positions.length / 3 > 0 || declared)) endSlice();
        declared = true;
        material = words[1];
        break;
    }
  }
  endPart();
  for (const part of parts) part.extent = extent;
  return parts;
};

export interface PrimitiveShape {
  type: 'box' | 'sphere' | 'torus';
  segments?: number;
  rings?: number;
  tubeRadius?: number;
}

const between = (value: number | undefined, fallback: number, low: number, high: number) =>
  typeof value === 'number' && Number.isFinite(value)
    ? Math.min(high, Math.max(low, value))
    : fallback;

const part = (name: string, positions: number[], normals: number[]): ModelPart => ({
  name,
  positions: new Float32Array(positions),
  normals: new Float32Array(normals),
  slices: [{ start: 0, count: positions.length / 3 }],
  extent: 1,
});

const box = (): ModelPart => {
  const positions: number[] = [];
  const normals: number[] = [];
  for (let axis = 0; axis < 3; axis++) {
    for (const side of [-1, 1]) {
      const corner = (u: number, v: number) => {
        const point = [0, 0, 0];
        point[axis] = side;
        point[(axis + 1) % 3] = u * side;
        point[(axis + 2) % 3] = v;
        return point;
      };
      const [a, b, c, d] = [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)];
      const normal = [0, 0, 0];
      normal[axis] = side;
      for (const point of [a, b, c, a, c, d]) {
        positions.push(...point);
        normals.push(...normal);
      }
    }
  }
  return part('box', positions, normals);
};

/** A primitive as the game makes it: two units across, around the origin. */
export const primitivePart = (shape: PrimitiveShape): ModelPart => {
  if (shape.type === 'box') return box();
  const torus = shape.type === 'torus';
  const segments = between(shape.segments, torus ? 48 : 32, 8, torus ? 128 : 96) | 0;
  const rings = between(shape.rings, 16, 4, 64) | 0;
  const tube = between(shape.tubeRadius, 0.25, 0.01, 0.49);
  const point = (ring: number, segment: number) => {
    const angle = (ring / rings) * Math.PI * (torus ? 2 : 1);
    const turn = (segment / segments) * Math.PI * 2;
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
    const radius = torus ? 1 - tube + tube * cos : sin;
    const out = torus ? cos : sin;
    const up = torus ? sin : cos;
    return {
      position: [radius * Math.cos(turn), torus ? tube * sin : cos, radius * Math.sin(turn)],
      normal: [out * Math.cos(turn), up, out * Math.sin(turn)],
    };
  };
  const positions: number[] = [];
  const normals: number[] = [];
  for (let ring = 0; ring < rings; ring++) {
    for (let segment = 0; segment < segments; segment++) {
      const a = point(ring, segment);
      const b = point(ring + 1, segment);
      const c = point(ring, segment + 1);
      const d = point(ring + 1, segment + 1);
      for (const { position, normal } of torus ? [a, b, c, c, b, d] : [a, c, b, c, d, b]) {
        positions.push(...position);
        normals.push(...normal);
      }
    }
  }
  return part(shape.type, positions, normals);
};
