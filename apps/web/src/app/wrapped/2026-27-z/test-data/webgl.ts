import * as shaders from "../flight/shaders";

export interface DrawCall {
  /** Name of the shader pair in `shaders.ts`. */
  name: string;
  uniforms: Record<string, number[]>;
}

interface FakeProgram {
  name: string;
  names: string[];
  uniforms: Record<string, number[]>;
}

/** Draws nothing and remembers every draw call with its uniforms. */
export function createFakeWebGL(
  canvas: HTMLCanvasElement,
  /** Shaders that compile in the background, until `done`. */
  compiling?: { done: boolean; blocked: number },
  calls: DrawCall[] = [],
): {
  gl: WebGL2RenderingContext;
  calls: DrawCall[];
} {
  let current: FakeProgram | null = null;
  const draw = () => {
    if (current !== null) {
      calls.push({ name: current.name, uniforms: { ...current.uniforms } });
    }
  };
  const methods: Record<string, unknown> = {
    canvas,
    createProgram: (): FakeProgram => ({ name: "", names: [], uniforms: {} }),
    createShader: () => ({ source: "" }),
    shaderSource: (shader: { source: string }, source: string) => {
      shader.source = source;
    },
    attachShader: (program: FakeProgram, { source }: { source: string }) => {
      const match = Object.entries(shaders).find(
        ([, { vertex }]) => vertex === source,
      );
      program.name = match?.[0] ?? program.name;
      for (const [, name] of source.matchAll(/uniform \w+ (\w+)/g)) {
        if (!program.names.includes(name)) {
          program.names.push(name);
        }
      }
    },
    getProgramParameter: (program: FakeProgram, what: string) => {
      if (what === "COMPLETION") {
        return compiling?.done;
      }
      // Any other question makes the browser wait for the compiler.
      if (compiling?.done === false) {
        compiling.blocked++;
      }
      return what === "ACTIVE_UNIFORMS" ? program.names.length : true;
    },
    getActiveUniform: (program: FakeProgram, index: number) => ({
      name: program.names[index],
    }),
    getUniformLocation: (program: FakeProgram, name: string) => ({
      program,
      name,
    }),
    getExtension: (name: string) =>
      compiling !== undefined && name === "KHR_parallel_shader_compile"
        ? { COMPLETION_STATUS_KHR: "COMPLETION" }
        : null,
    isContextLost: () => false,
    useProgram: (program: FakeProgram) => {
      current = program;
    },
    drawArrays: draw,
    drawArraysInstanced: draw,
  };
  const gl = new Proxy(methods, {
    get: (target, key: string) => {
      if (key in target) {
        return target[key];
      }
      if (key.startsWith("uniform")) {
        return (
          { program, name }: { program: FakeProgram; name: string },
          ...values: (number | boolean | Iterable<number>)[]
        ) => {
          program.uniforms[name] = values.flatMap((value) =>
            typeof value === "object" ? [...value] : [Number(value)],
          );
        };
      }
      return key === key.toUpperCase() ? key : () => ({});
    },
  });
  return { gl: gl as unknown as WebGL2RenderingContext, calls };
}
