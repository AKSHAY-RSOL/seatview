// Camera tween maths. Pure TS.

export type Vec3 = [number, number, number];

export const POV_TWEEN_MS = 600;

export function easeInOutCubic(t: number): number {
  const u = Math.min(1, Math.max(0, t));
  return u < 0.5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2;
}

export const lerp3 = (a: Vec3, b: Vec3, t: number): Vec3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

export interface CameraPose {
  position: Vec3;
  target: Vec3;
  fov: number;
}

/** Pose at time `elapsedMs` of a tween from `a` to `b`. */
export function tweenPose(a: CameraPose, b: CameraPose, elapsedMs: number, durationMs = POV_TWEEN_MS): { pose: CameraPose; done: boolean } {
  const t = easeInOutCubic(durationMs > 0 ? elapsedMs / durationMs : 1);
  return {
    pose: { position: lerp3(a.position, b.position, t), target: lerp3(a.target, b.target, t), fov: a.fov + (b.fov - a.fov) * t },
    done: elapsedMs >= durationMs,
  };
}
