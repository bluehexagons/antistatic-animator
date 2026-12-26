/** Finds and loads models by name from the open project. */

import type { StageDocument } from '../stage/types';
import { materialIssues, stageAssets } from './stage';
import { MODEL_MANIFEST, PREVIEW_DATA, type ModelFiles } from '../storage/types';
import { parseObj, primitivePart, type ModelPart, type PrimitiveShape } from './obj';
import { parsePreviewCatalog, type PreviewCatalog } from './entities';
import { parseMtl, type Surface } from './surface';

/** Most files are named after the object inside them, in another style. */
const fileKey = (name: string): string =>
  name
    .replace(/\.obj$/i, '')
    .replace(/[^a-z0-9]/gi, '')
    .toLowerCase();

const objectNames = (text: string): string[] =>
  [...text.matchAll(/^[\t ]*[og][\t ]+(\S+)/gm)].map(([, name]) => name);

export class ModelSource {
  private parts = new Map<string, ModelPart | null>();
  private primitives = new Map<string, ModelPart>();
  private materials = new Map<string, Map<string, Surface>>();
  private loading = new Map<string, Promise<void>>();
  private listing: Promise<Map<string, string>> | null = null;
  private index: Promise<Map<string, string>> | null = null;
  private parsed = new Map<string, Promise<Set<string>>>();
  private entities: Promise<PreviewCatalog | null> | null = null;

  constructor(private readonly files: ModelFiles) {}

  previewCatalog(): Promise<PreviewCatalog | null> {
    return (this.entities ??= this.files.read(PREVIEW_DATA).then(parsePreviewCatalog, () => null));
  }

  /** A loaded model, null if the project has none by that name, or undefined until it loads. */
  part(name: string): ModelPart | null | undefined {
    return this.parts.get(name);
  }

  primitive(shape: PrimitiveShape): ModelPart {
    const key = JSON.stringify(shape);
    let found = this.primitives.get(key);
    if (!found) this.primitives.set(key, (found = primitivePart(shape)));
    return found;
  }

  surface = (library?: string, material?: string): Surface | undefined =>
    this.materials.get(library ?? '')?.get(material ?? '');

  /** Load a model with its materials, once. Never rejects. */
  load(name: string): Promise<void> {
    return this.once(`part:${name}`, async () => {
      try {
        await this.find(name);
      } catch {
        // Missing or malformed assets keep the authoring overlay usable.
        this.parts.set(name, null);
      }
      if (!this.parts.has(name)) this.parts.set(name, null);
      const libraries = new Set(this.parts.get(name)?.slices.map(({ library }) => library));
      await Promise.all([...libraries].map((library) => library && this.loadMaterials(library)));
    });
  }

  loadMaterials(library: string): Promise<void> {
    return this.once(`material:${library}`, async () => {
      this.materials.set(library, parseMtl(await this.files.read(library)));
    });
  }

  private once(key: string, load: () => Promise<void>): Promise<void> {
    let pending = this.loading.get(key);
    if (!pending) {
      pending = load().catch(() => undefined);
      this.loading.set(key, pending);
    }
    return pending;
  }

  private async find(name: string): Promise<void> {
    this.listing ??= this.files
      .list()
      .then((names) => names.filter((file) => /\.obj$/i.test(file)))
      .then((names) => new Map(names.map((file) => [fileKey(file), file])));
    const listing = await this.listing;
    const likely = listing.get(fileKey(name));
    if (likely && (await this.parse(likely).catch(() => new Set())).has(name)) return;
    this.index ??= this.readIndex([...listing.values()]);
    const file = (await this.index).get(name);
    if (file) await this.parse(file);
  }

  /** Which file holds each object: from the manifest, then from the files it leaves out. */
  private async readIndex(files: readonly string[]): Promise<Map<string, string>> {
    const index = new Map<string, string>();
    const listed = new Set<string>();
    try {
      const manifest = JSON.parse(await this.files.read(MODEL_MANIFEST)) as {
        models: { file: string; objects: { name: string }[] }[];
      };
      for (const { file, objects } of manifest.models) {
        listed.add(file);
        for (const { name } of objects) index.set(name, file);
      }
    } catch {
      // Only builds with generated models have one.
    }
    for (const file of files) {
      if (listed.has(file)) continue;
      const text = await this.files.read(file).catch(() => '');
      for (const name of objectNames(text)) index.set(name, file);
    }
    return index;
  }

  private parse(file: string): Promise<Set<string>> {
    let pending = this.parsed.get(file);
    if (!pending) {
      pending = this.files.read(file).then((text) => {
        const parts = parseObj(text);
        for (const part of parts) this.parts.set(part.name, part);
        return new Set(parts.map(({ name }) => name));
      });
      this.parsed.set(file, pending);
    }
    return pending;
  }
}

/** Await all referenced material files before deciding whether the stage can be saved. */
export async function checkStageAssets(source: ModelSource, stage: StageDocument) {
  const { names, libraries } = stageAssets(stage);
  await Promise.all([
    ...names.map((name) => source.load(name)),
    ...libraries.map((file) => source.loadMaterials(file)),
  ]);
  return materialIssues(
    stage,
    ({ name, primitive }) =>
      primitive ? source.primitive(primitive) : name ? (source.part(name) ?? undefined) : undefined,
    source.surface
  );
}
