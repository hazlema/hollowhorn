export interface Spot {
  floor: number;
  seed: number;
  x: number;
  z: number;
  yaw: number;
  pitch: number;
}

/** Everything needed to stand in the same place again: open the game with ?seed= and walk there. */
export function photoName(s: Spot): string {
  const deg = (r: number): number => Math.round((r * 180) / Math.PI);
  // Adding zero turns -0 into 0.
  const metres = (v: number): string => (Math.round(v * 10) / 10 + 0).toFixed(1);
  const yaw = ((deg(s.yaw) % 360) + 360) % 360;
  return `hollowhorn-floor${s.floor + 1}-seed${s.seed}-x${metres(s.x)}-z${metres(s.z)}-yaw${yaw}-pitch${deg(s.pitch) + 0}.png`;
}

/**
 * Save what the canvas shows as a PNG. Call it straight after drawing, in the same frame, because the browser
 * throws the picture away once it is on screen. Resolves to false if the browser could not make one.
 */
export async function savePhoto(canvas: HTMLCanvasElement, name: string): Promise<boolean> {
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/png'));
  if (!blob) return false;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  return true;
}
