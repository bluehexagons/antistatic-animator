import { useCallback, useEffect, useMemo, useState } from 'react';
import { ModelSource } from '../models/source';
import type { PartLookup } from '../models/placement';
import { library } from '../storage/library';
import type { StageDocument } from '../stage/types';
import type { StageAnimationPreview } from '../stage/animation';
import { stageAssets, stageLighting, stageModels } from '../models/stage';
import type { PreviewCatalog } from '../models/entities';

let open: { version: number; source: ModelSource | null } | undefined;

/** Cache parsed assets until the editor switches sources. */
export const useModelSource = (): ModelSource | null => {
  const version = library.backendVersion;
  if (open?.version !== version || !open) {
    const files = library.getBackend()?.models;
    open = { version, source: files ? new ModelSource(files) : null };
  }
  return open.source;
};

export const useParts = (
  source: ModelSource | null,
  models: readonly string[],
  libraries: readonly string[] = []
): PartLookup => {
  const [revision, update] = useState(0);
  const wanted = JSON.stringify([[...new Set(models)], [...new Set(libraries)]]);
  useEffect(() => {
    if (!source) return;
    const [names, materials] = JSON.parse(wanted) as [string[], string[]];
    let active = true;
    let batch: ReturnType<typeof setTimeout> | undefined;
    const redraw = () => {
      if (active)
        batch ??= setTimeout(() => {
          batch = undefined;
          update((value) => value + 1);
        }, 32);
    };
    for (const name of names) {
      // A read can supply several objects from the same file.
      void source.load(name).then(redraw);
    }
    for (const material of materials) void source.loadMaterials(material).then(redraw);
    return () => {
      active = false;
      clearTimeout(batch);
    };
  }, [source, wanted]);
  return useCallback(
    ({ name, primitive }) =>
      (primitive ? source?.primitive(primitive) : name ? source?.part(name) : undefined) ||
      undefined,
    [source, revision]
  );
};

export const useStageModels = (
  source: ModelSource | null,
  stage: StageDocument,
  preview: StageAnimationPreview
) => {
  const { names, libraries } = stageAssets(stage);
  const part = useParts(source, names, libraries);
  const models = useMemo(
    () => (source ? stageModels(stage, preview, part, source.surface) : []),
    [source, stage, preview, part]
  );
  const lighting = useMemo(() => stageLighting(stage, models), [stage, models]);
  return { part, models, lighting };
};

export const usePreviewCatalog = (source: ModelSource | null) => {
  const [loaded, setLoaded] = useState<{
    source: ModelSource;
    catalog: PreviewCatalog | null;
    invalid: boolean;
  } | null>(null);
  useEffect(() => {
    if (!source) return;
    let active = true;
    void source.previewCatalog().then(
      (catalog) => {
        if (active) setLoaded({ source, catalog, invalid: false });
      },
      () => {
        if (active) setLoaded({ source, catalog: null, invalid: true });
      }
    );
    return () => {
      active = false;
    };
  }, [source]);
  return loaded?.source === source ? loaded : null;
};
