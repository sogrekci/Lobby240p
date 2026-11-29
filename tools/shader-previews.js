#!/usr/bin/env node
'use strict';

// Maintainer tool: renders the preview pictures of the in-game shaders
// (player.shader) that the settings screen shows. The shaders are
// RetroArch GLSL shaders that only run inside EmulatorJS while a game runs,
// so their look is rendered once, here, from a bright test scene the page
// draws itself (Phase 7.7c; before, a crop of the darker splash picture),
// and the results are committed as picture files.
//
//   node tools/shader-previews.js [--version 4.2.3] [--scale 3]
//       [--view x,y,w,h] [--format webp|png] [--quality 0.92]
//       [--out system/img/shaders] [--port 8123]
//
// 1. Reads the shader presets and GLSL sources embedded in that EmulatorJS
//    version's emulator.min.js (runtime/emulatorjs/<version>/ when
//    installed, else the versioned CDN). Every 4.2.3 shader is one pass.
// 2. Serves a page at http://127.0.0.1:<port>/ to open in a browser with
//    WebGL2. The page draws a 320x224 "game frame" with sharp pixels (sky,
//    sun, clouds, hills, a sprite, a score line in a small bitmap font and
//    eight colour bars; nothing taken from a real game) and draws it
//    through each shader at --scale, the
//    way RetroArch does: VertexCoord 0..1 with an orthographic MVPMatrix,
//    TexCoord top row v = 0, TextureSize = InputSize, PARAMETER_UNIFORM with
//    the #pragma parameter defaults, the preset's filter_linear0, one frame
//    (FrameCount 1). A shader is compiled as GLSL ES 3.00 and, if that
//    fails, as ES 1.00 (crt-beam uses the old syntax only).
// 3. The page sends each result (cropped to --view, output pixels) back;
//    it is written to --out/<shader>.<format>, plus none.<format> (no
//    shader: the frame enlarged with sharp pixels, as EmulatorJS draws
//    it). The tool exits when the page reports that it is done.
//
// Defaults: 3x (960x672), the scale most 1080p-1440p screens give a
// 16-bit game, meant to be shown at half size on a 2x display (one image
// pixel per device pixel, no moire in the scanlines); WebP at quality 0.92
// keeps the ten pictures near 2 MB instead of about 18 MB as PNG.
//
// Shader names come from settingsSchema.js, so a preview exists for every
// value of player.shader (a test checks it). Verified 2026-09-26 against
// EmulatorJS itself: the same raw SNES frame drawn by EmulatorJS and by this
// page with crt-geom and crt-beam gave identical pictures. Rerun it when EmulatorJS's shaders change (see
// docs/emulatorjs.md, adopting a new version). Zero dependencies.

const fs = require('fs');
const http = require('http');
const path = require('path');
const runtime = require('../system/js/emulatorjsRuntime');
const schema = require('../system/js/settingsSchema');

const ROOT = path.resolve(__dirname, '..');
const FRAME = [320, 224];
const MAX_UPLOAD_BYTES = 32 * 1024 * 1024;

function parseArgs(argv) {
  const options = {
    version: runtime.REFERENCE_VERSION, scale: 3, view: null, format: 'webp', quality: 0.92, out: 'system/img/shaders', port: 8123,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const [flag, value] = [argv[i], argv[i + 1]];
    if (flag === '--version') options.version = value;
    else if (flag === '--scale') options.scale = Number(value);
    else if (flag === '--view') options.view = value.split(',').map(Number);
    else if (flag === '--format') options.format = value;
    else if (flag === '--quality') options.quality = Number(value);
    else if (flag === '--out') options.out = value;
    else if (flag === '--port') options.port = Number(value);
    else throw new Error(`Unknown option ${flag}`);
    i += 1;
  }
  if (!runtime.isValidVersion(options.version)) throw new Error(`Invalid EmulatorJS version ${options.version}`);
  if (!Number.isInteger(options.scale) || options.scale < 1 || options.scale > 8) throw new Error('--scale must be 1-8');
  if (!['webp', 'png'].includes(options.format)) throw new Error('--format must be webp or png');
  if (!(options.quality > 0 && options.quality <= 1)) throw new Error('--quality must be in (0, 1]');
  if (options.view && (options.view.length !== 4 || options.view.some((n) => !Number.isInteger(n) || n < 0))) {
    throw new Error('--view must be x,y,w,h in output pixels');
  }
  return options;
}

async function loadEmulatorSource(version) {
  const local = path.join(ROOT, 'runtime', 'emulatorjs', version, 'emulator.min.js');
  if (fs.existsSync(local)) return fs.readFileSync(local, 'utf8');
  const url = `${runtime.cdnDataUrl(version)}emulator.min.js`;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
  return response.text();
}

// { name: { passes, filterLinear, source } } from the minified EmulatorJS.
function extractShaders(source) {
  const shaders = {};
  const entry = /"([a-z0-9-]+(?:\.glslp)?)":\{shader:\{type:"text",value:("|')([\s\S]*?)\2\},resources:\[([\s\S]*?)\]\}/g;
  for (const match of source.matchAll(entry)) {
    const preset = {};
    for (const line of match[3].split('\\n')) {
      const pair = /^\s*([a-z_0-9]+)\s*=\s*"?([^"]*)"?\s*$/.exec(line);
      if (pair) preset[pair[1]] = pair[2];
    }
    const files = {};
    for (const resource of match[4].matchAll(/\{name:"([^"]+)",type:"base64",value:"([^"]+)"\}/g)) {
      files[resource[1]] = Buffer.from(resource[2], 'base64').toString('utf8');
    }
    const passes = Number(preset.shaders);
    if (passes !== 1) throw new Error(`${match[1]}: ${preset.shaders} passes; only one-pass shaders are supported`);
    if (!files[preset.shader0]) throw new Error(`${match[1]}: missing ${preset.shader0}`);
    shaders[match[1]] = { passes, filterLinear: preset.filter_linear0 === 'true', source: files[preset.shader0] };
  }
  return shaders;
}

function previewName(shader) {
  return shader.replace(/\.glslp$/, '');
}

const PAGE = String.raw`<!doctype html><meta charset="utf-8"><title>Shader previews</title>
<body style="background:#111;color:#ddd;font:14px system-ui;margin:16px">
<p id="log">Rendering…</p><div id="out"></div>
<script>
const log = (text) => { document.getElementById('log').textContent = text; };

// A 5x7 bitmap font for the score line.
const FONT = {
  L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
  Y: ['10001', '10001', '01010', '00100', '00100', '00100', '00100'],
  P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
  C: ['01110', '10001', '10000', '10000', '10000', '10001', '01110'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  0: ['01110', '10001', '10011', '10101', '11001', '10001', '01110'],
  2: ['01110', '10001', '00001', '00010', '00100', '01000', '11111'],
  4: ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
};

// The test scene: whole pixels only (fillRect on integers), as a console
// draws them, so every shader shows its scanlines, mask and colour on
// sharp edges, soft gradients and pure colours.
function drawScene(ctx, w, h) {
  const box = (x, y, bw, bh, color) => { ctx.fillStyle = color; ctx.fillRect(x, y, bw, bh); };
  const text = (string, x, y, color) => {
    for (const char of string) {
      const rows = FONT[char];
      if (rows) rows.forEach((row, ry) => [...row].forEach((bit, rx) => {
        if (bit === '1') { box(x + rx + 1, y + ry + 1, 1, 1, '#000028'); box(x + rx, y + ry, 1, 1, color); }
      }));
      x += 7;
    }
  };
  // Sky in eight bands, each edge dithered.
  const sky = ['#2f6fd6', '#3b80e0', '#4a92ea', '#5ba4f2', '#6fb6f7', '#86c7fb', '#a0d6fd', '#bde4ff'];
  const top = 16, band = 17;
  sky.forEach((color, i) => {
    box(0, top + i * band, w, band, color);
    if (i > 0) for (let x = 0; x < w; x += 2) box(x + (i % 2), top + i * band, 1, 1, sky[i - 1]);
  });
  // Sun and clouds.
  for (let y = -18; y <= 18; y++) for (let x = -18; x <= 18; x++) {
    const d = x * x + y * y;
    if (d <= 324) box(252 + x, 58 + y, 1, 1, d > 260 ? '#ff9a2e' : d > 120 ? '#ffd93b' : '#fff3a0');
  }
  for (const [cx, cy] of [[34, 44], [128, 30], [196, 82]]) {
    box(cx + 6, cy, 28, 6, '#ffffff'); box(cx, cy + 6, 44, 8, '#ffffff'); box(cx + 2, cy + 14, 40, 3, '#d8e8f8');
  }
  // Two rows of hills.
  for (let x = 0; x < w; x++) {
    const far = Math.round(118 + 10 * Math.sin(x / 21) + 5 * Math.sin(x / 7.3));
    box(x, far, 1, 160 - far, '#6cc46c');
    const near = Math.round(136 + 7 * Math.sin(x / 15 + 2) + 3 * Math.sin(x / 5.1));
    box(x, near, 1, 160 - near, '#2f9a50');
  }
  // Grass and checkered ground.
  box(0, 158, w, 2, '#b8f060'); box(0, 160, w, 5, '#4cd137');
  for (let y = 165; y < 200; y += 7) for (let x = 0; x < w; x += 16) {
    const odd = ((x / 16) + Math.floor((y - 165) / 7)) % 2;
    box(x, y, 16, 7, odd ? '#c96a2c' : '#e58a3a'); box(x, y, 16, 1, odd ? '#e08d4f' : '#f6a964');
  }
  // A little robot and a flower (an original sprite).
  const robot = [
    '.......rr.......', '........r.......', '...wwwwwwwwww...', '..wggggggggggw..', '..wgccccccccgw..', '..wgcbccccbcgw..',
    '..wgccccccccgw..', '..wggggggggggw..', '...wwwwwwwwww...', '....ggg..ggg....', '...wgggw.wgggw..', '...wwwww.wwwww..',
  ];
  const colors = { r: '#ff3b5c', w: '#f4f4f8', g: '#8a8fa8', c: '#38e0f0', b: '#102040' };
  robot.forEach((row, y) => [...row].forEach((key, x) => { if (colors[key]) box(92 + x * 2, 134 + y * 2, 2, 2, colors[key]); }));
  for (const [dx, dy] of [[0, -3], [-3, 0], [3, 0], [0, 3]]) box(200 + dx, 147 + dy, 3, 3, '#ff6fd8');
  box(200, 147, 3, 3, '#ffe23b'); box(201, 150, 1, 8, '#2f9a50');
  // The score line and eight colour bars.
  box(0, 0, w, 16, '#101040');
  text('SCORE 002400', 8, 4, '#ffffff');
  text('LOBBY240P', w - 8 - 9 * 7, 4, '#ffd93b');
  ['#ff3b3b', '#ff9f1a', '#ffe23b', '#3bd16f', '#2ee6e6', '#3b6bff', '#c13bff', '#ffffff'].forEach((color, i) => {
    box(i * 40, 200, 40, h - 200, color); box(i * 40, 200, 1, h - 200, '#000000');
  });
}
(async () => {
  const job = await (await fetch('job.json')).json();
  const [fw, fh] = job.frame;
  const [ow, oh] = [fw * job.scale, fh * job.scale];
  const view = job.view || [0, 0, ow, oh];

  // The game frame: a bright test scene drawn in whole pixels.
  const frame = document.createElement('canvas');
  frame.width = fw; frame.height = fh;
  drawScene(frame.getContext('2d'), fw, fh);

  const canvas = document.createElement('canvas');
  canvas.width = ow; canvas.height = oh;
  const gl = canvas.getContext('webgl2', { preserveDrawingBuffer: true, antialias: false, alpha: false });
  if (!gl) throw new Error('WebGL2 is not available');

  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, frame);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

  // A unit quad (0..1) with RetroArch's texture coordinates (top row v = 0).
  const quad = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, quad);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([
    0, 0, 0, 1,  1, 0, 1, 1,  0, 1, 0, 0,  1, 1, 1, 0,
  ]), gl.STATIC_DRAW);
  const ortho = new Float32Array([2, 0, 0, 0, 0, 2, 0, 0, 0, 0, -1, 0, -1, -1, 0, 1]);

  function compile(type, text) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, text);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
    return shader;
  }
  function program(source) {
    const errors = [];
    for (const version of ['#version 300 es', '#version 100']) {
      try {
        const head = version + '\n#define PARAMETER_UNIFORM\n';
        const p = gl.createProgram();
        gl.attachShader(p, compile(gl.VERTEX_SHADER, head + '#define VERTEX\n' + source));
        gl.attachShader(p, compile(gl.FRAGMENT_SHADER, head + '#define FRAGMENT\n' + source));
        gl.linkProgram(p);
        if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
        return { p, version };
      } catch (error) { errors.push(version + ': ' + error.message); }
    }
    throw new Error(errors.join('\n'));
  }
  function parameters(source) {
    const values = {};
    for (const m of source.matchAll(/^#pragma parameter\s+(\w+)\s+"[^"]*"\s+([-\d.eE+]+)/gm)) values[m[1]] = Number(m[2]);
    return values;
  }

  async function send(name, source) {
    const out = document.createElement('canvas');
    out.width = view[2]; out.height = view[3];
    const octx = out.getContext('2d');
    octx.imageSmoothingEnabled = false;
    octx.drawImage(source, view[0], view[1], view[2], view[3], 0, 0, view[2], view[3]);
    const blob = await new Promise((resolve) => out.toBlob(resolve, 'image/' + job.format, job.quality));
    if (!blob || blob.type !== 'image/' + job.format) throw new Error('this browser cannot encode ' + job.format);
    const response = await fetch('result/' + encodeURIComponent(name), { method: 'POST', body: blob });
    if (!response.ok) throw new Error(name + ': upload failed');
    out.style.cssText = 'display:block;margin:8px 0;max-width:100%';
    document.getElementById('out').append(name, out);
  }

  // No shader: EmulatorJS draws the frame with sharp pixels (video_smooth off).
  const plain = document.createElement('canvas');
  plain.width = ow; plain.height = oh;
  const pctx = plain.getContext('2d');
  pctx.imageSmoothingEnabled = false;
  pctx.drawImage(frame, 0, 0, ow, oh);
  await send('none', plain);

  const report = { none: 'nearest' };
  for (const [name, shader] of Object.entries(job.shaders)) {
    log('Rendering ' + name + '…');
    const { p, version } = program(shader.source);
    gl.useProgram(p);
    const filter = shader.filterLinear ? gl.LINEAR : gl.NEAREST;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    for (const [attribute, offset] of [['VertexCoord', 0], ['TexCoord', 2]]) {
      const location = gl.getAttribLocation(p, attribute);
      if (location < 0) continue;
      gl.enableVertexAttribArray(location);
      gl.vertexAttribPointer(location, 2, gl.FLOAT, false, 16, offset * 4);
    }
    const color = gl.getAttribLocation(p, 'COLOR');
    if (color >= 0) { gl.disableVertexAttribArray(color); gl.vertexAttrib4f(color, 1, 1, 1, 1); }
    const set = (uniform, fn, ...values) => { const l = gl.getUniformLocation(p, uniform); if (l) gl[fn](l, ...values); };
    set('MVPMatrix', 'uniformMatrix4fv', false, ortho);
    set('FrameDirection', 'uniform1i', 1);
    set('FrameCount', 'uniform1i', 1);
    set('OutputSize', 'uniform2f', ow, oh);
    set('TextureSize', 'uniform2f', fw, fh);
    set('InputSize', 'uniform2f', fw, fh);
    set('Texture', 'uniform1i', 0);
    for (const [key, value] of Object.entries(parameters(shader.source))) set(key, 'uniform1f', value);
    gl.viewport(0, 0, ow, oh);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    await send(job.files[name], canvas);
    report[name] = version;
  }
  await fetch('done', { method: 'POST', body: JSON.stringify(report) });
  log('Done: ' + Object.keys(report).length + ' previews.');
})().catch(async (error) => {
  log('Failed: ' + error.message);
  await fetch('done', { method: 'POST', body: JSON.stringify({ error: error.message }) });
});
</script>`;

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const embedded = extractShaders(await loadEmulatorSource(options.version));
  const wanted = schema.getDefinition('player.shader').values.filter((value) => value !== 'none');
  const shaders = {};
  const files = {};
  for (const name of wanted) {
    if (!embedded[name]) throw new Error(`EmulatorJS ${options.version} has no shader "${name}" (settingsSchema.js lists it)`);
    shaders[name] = embedded[name];
    files[name] = previewName(name);
  }
  const outDir = path.resolve(ROOT, options.out);
  fs.mkdirSync(outDir, { recursive: true });
  const job = {
    frame: FRAME, scale: options.scale, view: options.view,
    format: options.format, quality: options.quality, shaders, files,
  };

  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    if (req.method === 'GET' && url.pathname === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(PAGE);
    } else if (req.method === 'GET' && url.pathname === '/job.json') {
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(job));
    } else if (req.method === 'POST' && (url.pathname.startsWith('/result/') || url.pathname === '/done')) {
      const chunks = [];
      let size = 0;
      req.on('data', (chunk) => {
        size += chunk.length;
        if (size > MAX_UPLOAD_BYTES) req.destroy();
        else chunks.push(chunk);
      });
      req.on('end', () => {
        const body = Buffer.concat(chunks);
        if (url.pathname === '/done') {
          res.writeHead(204).end();
          const report = JSON.parse(body.toString('utf8'));
          if (report.error) {
            console.error(`Failed: ${report.error}`);
            process.exitCode = 1;
          } else {
            for (const [name, how] of Object.entries(report)) console.log(`${name.padEnd(20)} ${how}`);
            console.log(`Wrote ${Object.keys(report).length} previews to ${path.relative(ROOT, outDir)}/`);
          }
          server.close();
          return;
        }
        const name = decodeURIComponent(url.pathname.slice('/result/'.length));
        if (!/^[a-z0-9-]+$/.test(name) || (name !== 'none' && !Object.values(files).includes(name))) {
          res.writeHead(400).end();
          return;
        }
        fs.writeFileSync(path.join(outDir, `${name}.${options.format}`), body);
        res.writeHead(204).end();
      });
    } else {
      res.writeHead(404).end();
    }
  });
  server.listen(options.port, '127.0.0.1', () => {
    console.log(`EmulatorJS ${options.version}: ${Object.keys(shaders).length} shaders.`);
    console.log(`Open http://127.0.0.1:${options.port}/ in a browser with WebGL2.`);
  });
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

module.exports = { extractShaders, previewName, FRAME };
