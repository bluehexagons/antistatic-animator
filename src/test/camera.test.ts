import { describe, expect, it } from 'vitest';
import { zoomCamera } from '../app/camera';

const SIZE = { w: 800, h: 600 };
const LIMITS = [0.25, 40] as const;

/** World point under a screen point, using the viewport's own projection. */
const under = (
  camera: { x: number; y: number; scale: number },
  point: { x: number; y: number }
) => ({
  x: (point.x - SIZE.w * (0.5 + camera.x * 0.5)) / camera.scale,
  y: (point.y - SIZE.h * (0.5 + camera.y * 0.5)) / camera.scale,
});

describe('zoomCamera', () => {
  it('keeps the point under the cursor in place', () => {
    const camera = { x: 0.2, y: -0.4, scale: 3 };
    const cursor = { x: 130, y: 480 };
    for (const notches of [-3, -0.25, 1, 2.5]) {
      const zoomed = zoomCamera(camera, SIZE, cursor, notches, LIMITS);
      expect(zoomed.scale).not.toBe(camera.scale);
      expect(under(zoomed, cursor).x).toBeCloseTo(under(camera, cursor).x);
      expect(under(zoomed, cursor).y).toBeCloseTo(under(camera, cursor).y);
    }
  });

  it('stays put once a limit is reached', () => {
    const camera = { x: 0.2, y: -0.4, scale: 40 };
    const zoomed = zoomCamera(camera, SIZE, { x: 10, y: 10 }, -1, LIMITS);
    expect(zoomed.scale).toBe(40);
    expect(zoomed.x).toBeCloseTo(camera.x);
    expect(zoomed.y).toBeCloseTo(camera.y);
  });
});
