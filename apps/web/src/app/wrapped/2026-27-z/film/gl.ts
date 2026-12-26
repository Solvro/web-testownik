/** The few WebGL2 calls this film needs. */
export type Uniforms = Record<string, WebGLUniformLocation | null>;

export interface Program {
  program: WebGLProgram;
  at: Uniforms;
}

export function createProgram(
  gl: WebGL2RenderingContext,
  vertex: string,
  fragment: string,
): Program {
  const program = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ] as const) {
    const shader = gl.createShader(type);
    if (shader === null) {
      throw new Error("shader: the context is lost");
    }
    gl.shaderSource(shader, `#version 300 es\n${source}`);
    gl.compileShader(shader);
    if (gl.getShaderParameter(shader, gl.COMPILE_STATUS) !== true) {
      throw new Error(`shader: ${gl.getShaderInfoLog(shader) ?? ""}`);
    }
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (gl.getProgramParameter(program, gl.LINK_STATUS) !== true) {
    throw new Error(`shader: ${gl.getProgramInfoLog(program) ?? ""}`);
  }
  const at: Uniforms = {};
  const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS) as number;
  for (let index = 0; index < count; index++) {
    const info = gl.getActiveUniform(program, index);
    if (info !== null) {
      const name = info.name.replace("[0]", "");
      at[name] = gl.getUniformLocation(program, info.name);
    }
  }
  return { program, at };
}

/** A file of the film did not arrive. */
export class LoadError extends Error {}

async function load<T>(
  url: string,
  read: (response: Response) => Promise<T>,
): Promise<T> {
  let status = "";
  try {
    const response = await fetch(url);
    if (response.ok) {
      return await read(response);
    }
    status = response.status.toString();
  } catch (error) {
    throw new LoadError(url, { cause: error });
  }
  throw new LoadError(`${url}: ${status}`);
}

/** A picture in colour, without any conversion. */
export async function loadPicture(url: string): Promise<ImageBitmap> {
  return createImageBitmap(
    await load(url, async (response) => response.blob()),
    {
      colorSpaceConversion: "none",
      premultiplyAlpha: "none",
    },
  );
}

/** Gray values 0 to 255 of a picture. */
export async function loadGray(
  url: string,
): Promise<{ width: number; height: number; data: Uint8Array }> {
  const bitmap = await loadPicture(url);
  const { width, height } = bitmap;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (context === null) {
    throw new Error("no 2d context");
  }
  context.drawImage(bitmap, 0, 0);
  bitmap.close();
  const rgba = context.getImageData(0, 0, width, height).data;
  const data = new Uint8Array(width * height);
  for (let index = 0; index < data.length; index++) {
    data[index] = rgba[index * 4 + 1];
  }
  return { width, height, data };
}

export const loadBytes = async (url: string): Promise<ArrayBuffer> =>
  load(url, async (response) => response.arrayBuffer());

/** Points, shadow solids and triangles of the house. */
export async function loadMesh(url: string) {
  const buffer = await loadBytes(url);
  const [points, corners, solid] = new Uint32Array(buffer, 0, 3);
  const solidsAt = 12 + points * 12;
  return {
    points: new Uint8Array(buffer, 12, points * 12),
    solids: new Int16Array(buffer, solidsAt, solid * 4),
    corners: new Uint16Array(buffer, solidsAt + solid * 8, corners),
  };
}
