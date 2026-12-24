import type * as THREE from "three";

/** The parts of `THREE.WebGLRenderer` used here. */
export interface CompilingRenderer {
  compile: (scene: THREE.Object3D, camera: THREE.Camera) => unknown;
  info: { programs: object[] | null };
}

/** Missing from three's type declarations. */
interface CompilingProgram {
  /** Asks without waiting, where the browser can. */
  isReady: () => boolean;
}

function isBuilt({ info }: CompilingRenderer): boolean {
  const programs = (info.programs ?? []) as CompilingProgram[];
  return programs.every((program) => program.isReady());
}

/**
 * Builds the scene's shaders without blocking the page. Use it instead of
 * `renderer.compileAsync`, which cannot be stopped: it keeps polling after the
 * material is disposed and then throws from its own timer. Once `isStopped`
 * returns true, this resolves without touching the renderer again.
 */
export async function compileInBackground(
  renderer: CompilingRenderer,
  scene: THREE.Object3D,
  camera: THREE.Camera,
  isStopped: () => boolean,
): Promise<void> {
  renderer.compile(scene, camera);
  await new Promise<void>((resolve) => {
    const poll = (): void => {
      if (isStopped() || isBuilt(renderer)) {
        resolve();
        return;
      }
      requestAnimationFrame(poll);
    };
    requestAnimationFrame(poll);
  });
}
