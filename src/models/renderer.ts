/** Three.js viewport for the local project's meshes. */

import {
  AmbientLight,
  BufferAttribute,
  BufferGeometry,
  Camera,
  Color,
  DataTexture,
  DirectionalLight,
  EquirectangularReflectionMapping,
  FloatType,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  NeutralToneMapping,
  OrthographicCamera,
  PerspectiveCamera,
  PMREMGenerator,
  PointLight,
  Raycaster,
  RGBAFormat,
  Scene,
  Vector2,
  WebGLRenderer,
  type Material,
  type WebGLRenderTarget,
} from 'three';
import type { ModelPart } from './obj';
import type { PlacedModel } from './placement';
import type { SceneLighting } from './stage';
import type { Rgb, Surface } from './surface';
import { cameraDistance, fieldOfView, nearest, type ModelView } from './view';

const depthRange = 40000;
/** Materials to keep before dropping those no longer on screen. */
const materialLimit = 400;

const createMaterial = (surface: Surface): Material => {
  const color = new Color().setRGB(...surface.color);
  // Glass shows what is behind it. Blending is close enough, without a second pass.
  const opacity = surface.opacity * (1 - surface.transmission * 0.7);
  const see = { opacity, transparent: opacity < 1, depthWrite: opacity >= 1 };
  if (surface.unlit) return new MeshBasicMaterial({ color, ...see });
  return new MeshPhysicalMaterial({
    color,
    ...see,
    metalness: surface.metallic,
    roughness: surface.roughness,
    // Never zero, so that one shader serves every finish.
    clearcoat: Math.max(surface.clearcoat, 0.001),
    clearcoatRoughness: surface.clearcoatRoughness,
    ior: Math.min(surface.ior, 2.333),
    emissive: new Color().setRGB(...surface.emissive),
    emissiveIntensity: surface.emissiveStrength,
  });
};

/**
 * A photo studio, for metal and coats to reflect: a soft panel overhead, a
 * strip behind to pick out edges, and a dim warm floor.
 */
const studioRadiance = ([x, y, z]: Rgb): Rgb => {
  const turn = Math.atan2(-z, x);
  const panel = -y > 0.55 && -y < 0.95 ? 3.2 : 0;
  const strip = Math.abs(-y - 0.1) < 0.28 && Math.cos(turn * 3) < -0.8 ? 1.6 : 0;
  const light = 0.22 + Math.max(0, -y) * 0.5 + panel + strip;
  const floor = Math.max(0, y) * 0.1;
  return [
    (light * 0.95 + floor) * 0.8,
    (light + floor * 0.7) * 0.8,
    (light * 1.06 + floor * 0.5) * 0.8,
  ];
};

const paintSurroundings = (radiance: (direction: Rgb) => Rgb): DataTexture => {
  const [width, height] = [64, 32];
  const pixels = new Float32Array(width * height * 4);
  for (let row = 0; row < height; row++) {
    // The first row looks straight down.
    const pitch = ((row + 0.5) / height - 0.5) * Math.PI;
    const [level, up] = [Math.cos(pitch), Math.sin(pitch)];
    for (let column = 0; column < width; column++) {
      const turn = ((column + 0.5) / width - 0.5) * 2 * Math.PI;
      // three.js has Y up and Z toward the viewer.
      const color = radiance([level * Math.cos(turn), -up, -level * Math.sin(turn)]);
      pixels.set([...color, 1], (row * width + column) * 4);
    }
  }
  const texture = new DataTexture(pixels, width, height, RGBAFormat, FloatType);
  texture.mapping = EquirectangularReflectionMapping;
  texture.needsUpdate = true;
  return texture;
};

/** What the stage's own light needs in every shader. */
export class ModelRenderer {
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  /** Holds everything in the game's axes: Y down and Z away from the viewer. */
  private readonly world = new Group();
  private readonly flat = new OrthographicCamera();
  private readonly deep = new PerspectiveCamera(fieldOfView, 1, 5, depthRange);
  private readonly meshes = new Map<string, Mesh<BufferGeometry, Material[]>>();
  private readonly geometries = new Map<ModelPart, BufferGeometry>();
  private readonly materials = new Map<string, Material>();
  /** Most surfaces are the same object from one frame to the next. */
  private surfaces = new WeakMap<Surface, Material>();

  private readonly sun = new DirectionalLight();
  private readonly ambient = new AmbientLight();
  private readonly environment: WebGLRenderTarget;
  private readonly lights = new Map<number, PointLight>();
  private view: ModelView | null = null;
  private size = '';
  private compiled = false;
  private compiling = false;
  private disposed = false;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true });
    this.renderer.toneMapping = NeutralToneMapping;
    const source = paintSurroundings(studioRadiance);
    const pmrem = new PMREMGenerator(this.renderer);
    this.environment = pmrem.fromEquirectangular(source);
    pmrem.dispose();
    source.dispose();
    this.scene.environment = this.environment.texture;
    this.world.rotation.x = Math.PI;
    this.world.add(this.sun, this.sun.target);
    this.scene.add(this.world, this.ambient);
    this.setLighting(null);
  }

  setLighting(lighting: SceneLighting | null): void {
    this.sun.color.setRGB(...(lighting?.sun ?? [1, 0.95, 0.85]));
    this.sun.position.set(...(lighting?.sunDirection ?? [-0.3, -0.7, -0.6]));
    this.sun.intensity = lighting?.sunIntensity ?? 2.4;
    this.ambient.color.setRGB(...(lighting?.ambient ?? [0.4, 0.46, 0.55]));
    this.scene.background = lighting?.background
      ? new Color().setRGB(...lighting.background)
      : null;

    // Limit the number of dynamic lights used by the authoring preview.
    const points = lighting?.points.slice(0, 12) ?? [];
    if (points.length !== this.lights.size) this.compiled = false;
    points.forEach(({ position, color, strength, range }, index) => {
      let light = this.lights.get(index);
      if (!light) {
        light = new PointLight();
        this.lights.set(index, light);
        this.world.add(light);
      }
      light.position.set(...position);
      light.color.setRGB(...color);
      light.intensity = strength;
      light.distance = range;
    });
    for (const [index, light] of this.lights) {
      if (index < points.length) continue;
      this.world.remove(light);
      light.dispose();
      this.lights.delete(index);
    }
  }

  setModels(models: readonly PlacedModel[]): void {
    const seen = new Set<string>();
    for (const { key, part, matrix, surfaces } of models) {
      seen.add(key);
      const geometry = this.geometry(part);
      const material = part.slices.map((_, index) => this.material(surfaces[index] ?? surfaces[0]));
      let mesh = this.meshes.get(key);
      if (!mesh) {
        mesh = new Mesh(geometry, material);
        mesh.matrixAutoUpdate = false;
        mesh.name = key;
        this.meshes.set(key, mesh);
        this.world.add(mesh);
      }
      mesh.geometry = geometry;
      mesh.material = material;
      mesh.matrix.fromArray(matrix);
      mesh.visible = mesh.matrix.determinant() !== 0;
      mesh.matrixWorldNeedsUpdate = true;
    }
    for (const [key, mesh] of this.meshes) {
      if (seen.has(key)) continue;
      this.world.remove(mesh);
      this.meshes.delete(key);
    }
    if (this.materials.size > materialLimit) this.dropMaterials();
  }

  /** Dragging a color picker makes new finishes with every step. */
  private dropMaterials(): void {
    const used = new Set([...this.meshes.values()].flatMap(({ material }) => material));
    for (const [key, material] of this.materials) {
      if (used.has(material)) continue;
      material.dispose();
      this.materials.delete(key);
    }
    this.surfaces = new WeakMap();
  }

  /** Draw now, or as soon as the shaders of any new materials are ready. */
  render(view: ModelView): void {
    this.view = view;
    if (this.compiling || view.width <= 0 || view.height <= 0) return;
    if (this.compiled) this.draw();
    else {
      this.compiling = true;
      this.compiled = true;
      const finish = () => {
        this.compiling = false;
        if (!this.disposed && this.view) this.render(this.view);
      };
      void this.renderer.compileAsync(this.scene, this.camera(view)).then(finish, finish);
    }
  }

  private draw(): void {
    const { width, height } = this.view!;
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    const size = `${width},${height},${ratio}`;
    // Resizing clears and reallocates the canvas, even to the same size.
    if (size !== this.size) {
      this.size = size;
      this.renderer.setPixelRatio(ratio);
      this.renderer.setSize(width, height, false);
    }
    this.renderer.render(this.scene, this.camera(this.view!));
  }

  /** Key of the frontmost model at a point of the viewport. */
  pick(x: number, y: number): string | undefined {
    if (!this.view) return undefined;
    const { width, height } = this.view;
    const camera = this.camera(this.view);
    camera.updateMatrixWorld();
    this.scene.updateMatrixWorld();
    const ray = new Raycaster();
    ray.setFromCamera(new Vector2((x / width) * 2 - 1, 1 - (y / height) * 2), camera);
    return ray.intersectObjects([...this.meshes.values()], false)[0]?.object.name;
  }

  dispose(): void {
    this.disposed = true;
    for (const geometry of this.geometries.values()) geometry.dispose();
    for (const material of this.materials.values()) material.dispose();
    for (const light of this.lights.values()) light.dispose();
    this.environment.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }

  private camera(view: ModelView): Camera {
    const { width, height, scale, originX, originY } = view;
    const x = (width / 2 - originX) / scale;
    const y = (originY - height / 2) / scale;
    const [halfWidth, halfHeight] = [width / 2 / scale, height / 2 / scale];
    if (view.perspective) {
      const distance = cameraDistance(view);
      this.deep.aspect = width / height;
      this.deep.near = nearest(distance);
      this.deep.position.set(x, y, distance);
      this.deep.updateProjectionMatrix();
      return this.deep;
    }
    Object.assign(this.flat, {
      left: -halfWidth,
      right: halfWidth,
      top: halfHeight,
      bottom: -halfHeight,
      near: 0,
      far: depthRange * 2,
    });
    this.flat.position.set(x, y, depthRange);
    this.flat.updateProjectionMatrix();
    return this.flat;
  }

  private geometry(part: ModelPart): BufferGeometry {
    let geometry = this.geometries.get(part);
    if (!geometry) {
      geometry = new BufferGeometry();
      geometry.setAttribute('position', new BufferAttribute(part.positions, 3));
      geometry.setAttribute('normal', new BufferAttribute(part.normals, 3));
      part.slices.forEach(({ start, count }, index) => geometry!.addGroup(start, count, index));
      this.geometries.set(part, geometry);
    }
    return geometry;
  }

  private material(surface: Surface): Material {
    let material = this.surfaces.get(surface);
    if (!material) {
      const key = JSON.stringify(surface);
      material = this.materials.get(key);
      if (!material) {
        this.materials.set(key, (material = createMaterial(surface)));
        this.compiled = false;
      }
      this.surfaces.set(surface, material);
    }
    return material;
  }
}
