import { initCore, initTabs } from './core.js';
import { initStage } from './stage.js';
import { initEdit } from './edit.js';
import { initAdjust } from './adjust.js';
import { initGenerate } from './generate.js';
import { initDevTools } from './devtools.js';
import { initCopilot } from './copilot.js';

initCore();
initStage();
initEdit();
initAdjust();
initGenerate();
initDevTools();
initCopilot();
initTabs();
