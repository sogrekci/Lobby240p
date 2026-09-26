'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { extractShaders, previewName } = require('../tools/shader-previews');
const SettingsSchema = require('../system/js/settingsSchema');

const SHADER_DIR = path.resolve(__dirname, '..', 'system', 'img', 'shaders');
const base64 = (text) => Buffer.from(text, 'utf8').toString('base64');

// The shape EmulatorJS 4.2.3's emulator.min.js uses for its shaders: both
// quote styles and both preset spellings occur.
const MINIFIED = 'x={"crt-geom.glslp":{shader:{type:"text",value:"shaders = 1\\n\\nshader0 = crt-geom.glsl\\nfilter_linear0 = false\\n"},' +
  `resources:[{name:"crt-geom.glsl",type:"base64",value:"${base64('// geom')}"}]},` +
  '"crt-beam":{shader:{type:"text",value:\'shaders = "1"\\nshader0 = "CRT-Beam.glsl"\\nfilter_linear0 = "true"\\n\'},' +
  `resources:[{name:"CRT-Beam.glsl",type:"base64",value:"${base64('// beam')}"}]}}`;

test('the shader preview tool reads presets and sources as EmulatorJS embeds them', () => {
  const shaders = extractShaders(MINIFIED);
  assert.deepEqual(Object.keys(shaders), ['crt-geom.glslp', 'crt-beam']);
  assert.deepEqual(shaders['crt-geom.glslp'], { passes: 1, filterLinear: false, source: '// geom' });
  assert.deepEqual(shaders['crt-beam'], { passes: 1, filterLinear: true, source: '// beam' });
  assert.equal(previewName('crt-geom.glslp'), 'crt-geom');
  assert.equal(previewName('crt-beam'), 'crt-beam');
});

test('the shader preview tool refuses presets with more than one pass', () => {
  const twoPass = MINIFIED.replace('shaders = 1\\n', 'shaders = 2\\n');
  assert.throws(() => extractShaders(twoPass), /2 passes/);
});

test('every player.shader value has a preview picture', () => {
  for (const value of SettingsSchema.getDefinition('player.shader').values) {
    const file = path.join(SHADER_DIR, `${previewName(value)}.webp`);
    assert.ok(fs.statSync(file).size > 0, `${value}: missing ${path.relative(process.cwd(), file)}`);
  }
});
