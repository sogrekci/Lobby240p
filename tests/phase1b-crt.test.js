'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const CRT_SOURCE = fs.readFileSync(
  path.resolve(__dirname, '..', 'system', 'js', 'crtVideoEffect.js'),
  'utf8'
).replace(
  /import \{ CRTFilterWebGL \} from '\.\/vendor\/CRTFilterWebGL\.js';/,
  'const CRTFilterWebGL = globalThis.__CRTFilterWebGL;'
);

class FakeNode {
  constructor() {
    this.parentNode = null;
    this.parentElement = null;
    this.children = [];
    this.hidden = false;
    this.style = {};
    this.className = '';
  }
  appendChild(child) {
    child.remove();
    this.children.push(child);
    child.parentNode = this;
    child.parentElement = this;
    return child;
  }
  insertBefore(child, reference) {
    child.remove();
    const index = this.children.indexOf(reference);
    if (index < 0) throw new Error('reference not found');
    this.children.splice(index, 0, child);
    child.parentNode = this;
    child.parentElement = this;
    return child;
  }
  replaceChild(next, previous) {
    const index = this.children.indexOf(previous);
    if (index < 0) throw new Error('previous child not found');
    next.remove();
    this.children[index] = next;
    previous.parentNode = null;
    previous.parentElement = null;
    next.parentNode = this;
    next.parentElement = this;
    return previous;
  }
  remove() {
    if (!this.parentNode) return;
    const index = this.parentNode.children.indexOf(this);
    if (index >= 0) this.parentNode.children.splice(index, 1);
    this.parentNode = null;
    this.parentElement = null;
  }
}

class FakeCanvas extends FakeNode {
  constructor(contexts = {}) {
    super();
    this.width = 0;
    this.height = 0;
    this.contexts = contexts;
  }
  getContext(type) { return this.contexts[type] || null; }
}

function createCrtHarness(mode) {
  const drawContext = { drawImage() {} };
  const lost = { count: 0 };
  const gl = {
    getExtension(name) {
      return name === 'WEBGL_lose_context' ? { loseContext() { lost.count++; } } : null;
    },
  };
  let lastCandidate = null;

  class ScenarioCRT {
    constructor(sourceCanvas) {
      if (mode === 'constructor-failure') throw new Error('constructor failed');
      this.sourceCanvas = sourceCanvas;
      this.glcanvas = new FakeCanvas({ webgl2: gl, webgl: gl });
      this.gl = mode === 'no-webgl' ? null : gl;
      lastCandidate = this;
    }
    start() {
      const wrap = this.sourceCanvas.parentNode;
      wrap.insertBefore(this.glcanvas, this.sourceCanvas);
      this.sourceCanvas.remove();
      if (mode === 'start-failure') throw new Error('start failed after swap');
      this.started = true;
    }
    stop() {
      if (mode === 'start-failure') throw new Error('vendor stop also failed');
      if (this.glcanvas.parentNode) this.glcanvas.parentNode.replaceChild(this.sourceCanvas, this.glcanvas);
    }
  }

  const wrap = new FakeNode();
  const video = new FakeNode();
  video.videoWidth = 320;
  video.videoHeight = 240;
  video.paused = false;
  video.ended = false;
  video.closest = () => wrap;
  wrap.appendChild(video);

  const sourceCanvases = [];
  const document = {
    createElement(tag) {
      assert.equal(tag, 'canvas');
      const canvas = new FakeCanvas({ '2d': drawContext });
      sourceCanvases.push(canvas);
      return canvas;
    },
  };
  const rafs = [];
  const cancelled = [];
  const window = {};
  const context = vm.createContext({
    document,
    window,
    console: { warn() {}, error() {}, log() {} },
    __CRTFilterWebGL: ScenarioCRT,
    requestAnimationFrame(callback) {
      const id = rafs.length + 1;
      rafs.push({ id, callback });
      return id;
    },
    cancelAnimationFrame(id) { cancelled.push(id); },
  });

  vm.runInContext(`${CRT_SOURCE}\n;globalThis.__phase1bCrt = { attach, detach };`, context);
  return {
    api: context.__phase1bCrt,
    wrap,
    video,
    sourceCanvases,
    rafs,
    cancelled,
    lost,
    get candidate() { return lastCandidate; },
  };
}

function assertPlainVideoRollback(harness) {
  const source = harness.sourceCanvases[0];
  assert.equal(harness.wrap.children.includes(harness.video), true);
  assert.equal(harness.wrap.children.includes(source), true);
  assert.equal(source.hidden, true);
  assert.equal(harness.candidate?.glcanvas.parentNode || null, null);
  assert.equal(harness.rafs.length, 0);
}

test('CRT attach rolls back cleanly when WebGL is unavailable', () => {
  const harness = createCrtHarness('no-webgl');
  assert.equal(harness.api.attach(harness.video), false);
  assertPlainVideoRollback(harness);
  assert.equal(harness.lost.count, 1);
});

test('CRT attach leaves plain video intact when construction throws', () => {
  const harness = createCrtHarness('constructor-failure');
  assert.equal(harness.api.attach(harness.video), false);
  assertPlainVideoRollback(harness);
});

test('CRT attach restores the source DOM and releases WebGL when start fails after swap', () => {
  const harness = createCrtHarness('start-failure');
  assert.equal(harness.api.attach(harness.video), false);
  assertPlainVideoRollback(harness);
  assert.equal(harness.lost.count, 1);
});

test('successful CRT attach commits once and detach restores the reusable source', () => {
  const harness = createCrtHarness('success');
  assert.equal(harness.api.attach(harness.video), true);
  assert.equal(harness.candidate.glcanvas.parentNode, harness.wrap);
  assert.equal(harness.rafs.length, 1);

  harness.api.detach();
  const source = harness.sourceCanvases[0];
  assert.equal(source.parentNode, harness.wrap);
  assert.equal(source.hidden, true);
  assert.equal(harness.candidate.glcanvas.parentNode, null);
  assert.equal(harness.cancelled.includes(1), true);
  assert.equal(harness.lost.count, 1);
});
