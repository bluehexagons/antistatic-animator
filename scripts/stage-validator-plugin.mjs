import Ajv2020 from 'ajv/dist/2020.js';
import standaloneCode from 'ajv/dist/standalone/index.js';
import fs from 'node:fs';
import { rewriteStandaloneRuntimeImports } from './stage-validator-module.mjs';

const stageSchema = JSON.parse(fs.readFileSync('src/stage/stage.schema.json', 'utf-8'));

const stageValidatorModuleId = 'virtual:stage-validator';
const resolvedStageValidatorModuleId = `\0${stageValidatorModuleId}`;

const createStageValidatorModule = () => {
  const ajv = new Ajv2020({
    allErrors: true,
    strict: true,
    strictRequired: false,
    code: { source: true, esm: true },
  });
  const source = rewriteStandaloneRuntimeImports(standaloneCode(ajv, ajv.compile(stageSchema)));
  if (source.includes('require(')) {
    throw new Error('Generated stage validator contains an unsupported CommonJS dependency');
  }
  return source;
};

export const stageValidatorPlugin = {
  name: 'stage-validator',
  resolveId(id) {
    return id === stageValidatorModuleId ? resolvedStageValidatorModuleId : null;
  },
  load(id) {
    return id === resolvedStageValidatorModuleId ? createStageValidatorModule() : null;
  },
};
