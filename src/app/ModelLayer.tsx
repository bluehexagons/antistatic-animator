/**
 * ModelLayer — a WebGL canvas under a viewport's SVG that draws the project's
 * models. It redraws only when something changes.
 */

import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { SceneLighting } from '../models/stage';
import type { PlacedModel } from '../models/placement';
import type { ModelRenderer } from '../models/renderer';
import type { ModelView } from '../models/view';

/** Key of the frontmost model at a point of the viewport. */
export type PickModel = (x: number, y: number) => string | undefined;

export interface ModelLayerProps extends ModelView {
  models: readonly PlacedModel[];
  /** The light of a stage. Otherwise models are lit evenly. */
  lighting?: SceneLighting | null;
  /** Finds models while there are any on screen. */
  pickRef?: React.RefObject<PickModel | null>;
  /** Called when this computer cannot draw them. */
  onUnavailable: () => void;
}

export const ModelLayer: React.FC<ModelLayerProps> = ({
  models,
  lighting = null,
  pickRef,
  onUnavailable,
  width,
  height,
  scale,
  originX,
  originY,
  perspective,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [renderer, setRenderer] = useState<ModelRenderer | null>(null);

  useEffect(() => {
    let active = true;
    let created: ModelRenderer | null = null;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const contextLost = () => {
      if (active) onUnavailable();
    };
    canvas.addEventListener('webglcontextlost', contextLost);
    import('../models/renderer')
      .then((module) => {
        if (!active) return;
        created = new module.ModelRenderer(canvas);
        setRenderer(created);
      })
      .catch((error) => {
        console.warn('models cannot be drawn', error);
        if (active) onUnavailable();
      });
    return () => {
      active = false;
      canvas.removeEventListener('webglcontextlost', contextLost);
      created?.dispose();
    };
  }, [onUnavailable]);

  // Before paint, so models never trail the outlines above them.
  useLayoutEffect(() => {
    renderer?.setModels(models);
  }, [renderer, models]);
  useLayoutEffect(() => {
    renderer?.setLighting(lighting);
  }, [renderer, lighting]);
  useEffect(() => {
    if (!renderer || !pickRef) return;
    pickRef.current = (x, y) => renderer.pick(x, y);
    return () => {
      pickRef.current = null;
    };
  }, [renderer, pickRef]);
  useLayoutEffect(() => {
    renderer?.render({ width, height, scale, originX, originY, perspective });
  }, [renderer, models, lighting, width, height, scale, originX, originY, perspective]);

  return <canvas ref={canvasRef} className="modelLayer" aria-hidden="true" />;
};
