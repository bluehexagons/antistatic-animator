export interface PreviewSettings {
  models: boolean;
  stagePerspective: boolean;
  stageLight: boolean;
}

export const defaultPreview: PreviewSettings = {
  models: true,
  stagePerspective: false,
  stageLight: true,
};
