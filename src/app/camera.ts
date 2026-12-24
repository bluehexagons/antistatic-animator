import { useEffect } from 'react';
import type { RefObject } from 'react';
import type { CameraState } from '../animator/context/AnimatorContext';
import { useLatest } from './hooks';

const ZOOM_PER_NOTCH = 1.12;

/** Zoom steps in a wheel event: one per mouse notch, and fractions from a trackpad. */
const wheelNotches = (event: WheelEvent): number => {
  if (event.deltaMode !== WheelEvent.DOM_DELTA_PIXEL) return Math.sign(event.deltaY);
  // A trackpad pinch arrives as Ctrl+wheel with much smaller distances.
  const notch = event.ctrlKey ? 10 : 100;
  return Math.max(-1, Math.min(1, event.deltaY / notch));
};

/** Zoom while keeping the point under the cursor in place. */
export const zoomCamera = (
  camera: CameraState,
  size: { w: number; h: number },
  point: { x: number; y: number },
  notches: number,
  limits: readonly [number, number]
): CameraState => {
  const scale = Math.max(limits[0], Math.min(limits[1], camera.scale * ZOOM_PER_NOTCH ** -notches));
  const recenter = (offset: number, length: number, cursor: number) => {
    const origin = length * (0.5 + offset * 0.5);
    const next = cursor - (cursor - origin) * (scale / camera.scale);
    return (next / Math.max(length, 1) - 0.5) * 2;
  };
  return {
    x: recenter(camera.x, size.w, point.x),
    y: recenter(camera.y, size.h, point.y),
    scale,
  };
};

/** Zoom `element` with the wheel. React's own wheel handlers cannot stop the page scrolling. */
export const useWheelZoom = (
  element: RefObject<Element | null>,
  camera: CameraState,
  onCameraChange: (camera: CameraState) => void,
  limits: readonly [number, number]
): void => {
  const latest = useLatest({ camera, onCameraChange, limits });
  useEffect(() => {
    const target = element.current;
    if (!target) return;
    const onWheel = (event: Event) => {
      if (!(event instanceof WheelEvent) || event.deltaY === 0) return;
      event.preventDefault();
      const { left, top, width, height } = target.getBoundingClientRect();
      const { camera, onCameraChange, limits } = latest.current;
      onCameraChange(
        zoomCamera(
          camera,
          { w: width, h: height },
          { x: event.clientX - left, y: event.clientY - top },
          wheelNotches(event),
          limits
        )
      );
    };
    target.addEventListener('wheel', onWheel, { passive: false });
    return () => target.removeEventListener('wheel', onWheel);
  }, [element, latest]);
};
