type Value = number | readonly number[] | Float32Array;

/** A program with its uniforms set by name. */
export class Program {
  readonly handle: WebGLProgram;
  private readonly places = new Map<
    string,
    { at: WebGLUniformLocation | null; type: number }
  >();

  constructor(
    private readonly gl: WebGL2RenderingContext,
    { vertex, fragment }: { vertex: string; fragment: string },
  ) {
    this.handle = gl.createProgram();
    const shaders = [
      [gl.VERTEX_SHADER, vertex],
      [gl.FRAGMENT_SHADER, fragment],
    ].map(([type, source]) => {
      const shader = gl.createShader(type as number);
      if (shader === null) {
        throw new Error("WebGL is gone");
      }
      gl.shaderSource(shader, source as string);
      gl.compileShader(shader);
      gl.attachShader(this.handle, shader);
      return shader;
    });
    gl.linkProgram(this.handle);
    if (gl.getProgramParameter(this.handle, gl.LINK_STATUS) !== true) {
      const log = [
        ...shaders.map((shader) => gl.getShaderInfoLog(shader)),
        gl.getProgramInfoLog(this.handle),
      ].join("\n");
      throw new Error(`WebGL shader: ${log}`);
    }
    const count = gl.getProgramParameter(
      this.handle,
      gl.ACTIVE_UNIFORMS,
    ) as number;
    for (let index = 0; index < count; index++) {
      const info = gl.getActiveUniform(this.handle, index);
      if (info !== null) {
        this.places.set(info.name, {
          at: gl.getUniformLocation(this.handle, info.name),
          type: info.type,
        });
      }
    }
  }

  use(values: Record<string, Value>): void {
    const { gl } = this;
    gl.useProgram(this.handle);
    for (const [name, value] of Object.entries(values)) {
      const place = this.places.get(name);
      if (place === undefined) {
        continue;
      }
      const { at, type } = place;
      if (typeof value === "number") {
        if (type === gl.SAMPLER_2D || type === gl.INT) {
          gl.uniform1i(at, value);
        } else {
          gl.uniform1f(at, value);
        }
        continue;
      }
      switch (type) {
        case gl.FLOAT: {
          gl.uniform1fv(at, value);
          break;
        }
        case gl.FLOAT_VEC2: {
          gl.uniform2fv(at, value);
          break;
        }
        case gl.FLOAT_VEC3: {
          gl.uniform3fv(at, value);
          break;
        }
        case gl.FLOAT_VEC4: {
          gl.uniform4fv(at, value);
          break;
        }
        case gl.FLOAT_MAT3: {
          gl.uniformMatrix3fv(at, false, value);
          break;
        }
        default: {
          gl.uniformMatrix4fv(at, false, value);
        }
      }
    }
  }
}

export interface Target {
  frame: WebGLFramebuffer;
  texture: WebGLTexture;
  width: number;
  height: number;
}

/** A picture that keeps light brighter than white. */
export function createTarget(
  gl: WebGL2RenderingContext,
  width: number,
  height: number,
  deep: boolean,
  /** Smaller copies, for light that spreads. */
  levels = 1,
): Target {
  const texture = gl.createTexture();
  const frame = gl.createFramebuffer();
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texStorage2D(
    gl.TEXTURE_2D,
    Math.min(levels, Math.floor(Math.log2(Math.max(width, height))) + 1),
    deep ? gl.RGBA16F : gl.RGBA8,
    width,
    height,
  );
  gl.texParameteri(
    gl.TEXTURE_2D,
    gl.TEXTURE_MIN_FILTER,
    levels > 1 ? gl.LINEAR_MIPMAP_NEAREST : gl.LINEAR,
  );
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
  gl.framebufferTexture2D(
    gl.FRAMEBUFFER,
    gl.COLOR_ATTACHMENT0,
    gl.TEXTURE_2D,
    texture,
    0,
  );
  return { frame, texture, width, height };
}

export function freeTarget(gl: WebGL2RenderingContext, target: Target): void {
  gl.deleteFramebuffer(target.frame);
  gl.deleteTexture(target.texture);
}

export async function loadTexture(
  gl: WebGL2RenderingContext,
  url: string,
  /** For pictures that are also shown much smaller. */
  hasLevels: boolean,
): Promise<WebGLTexture> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`${url}: ${response.status.toString()}`);
  }
  const image = await createImageBitmap(await response.blob(), {
    premultiplyAlpha: "none",
    colorSpaceConversion: "none",
  });
  const texture = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
  if (hasLevels) {
    gl.generateMipmap(gl.TEXTURE_2D);
  }
  gl.texParameteri(
    gl.TEXTURE_2D,
    gl.TEXTURE_MIN_FILTER,
    hasLevels ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR,
  );
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  image.close();
  return texture;
}
