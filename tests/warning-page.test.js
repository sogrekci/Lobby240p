'use strict';

// The page before a browser's warning (system/js/warningPage.js).

const test = require('node:test');
const assert = require('node:assert/strict');
const { start, stepsFor, secureAddress } = require('../system/js/warningPage');

const AGENTS = {
  Safari: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Mobile/15E148 Safari/604.1',
  Chrome: 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Mobile Safari/537.36',
  Edge: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36 Edg/159.0.0.0',
  Firefox: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:157.0) Gecko/20100101 Firefox/157.0',
};

test('each browser gets the words on its own buttons', () => {
  for (const [browser, agent] of Object.entries(AGENTS)) assert.equal(stepsFor(agent, '10.0.0.5').browser, browser);
  assert.match(stepsFor(AGENTS.Chrome, '10.0.0.5').steps.join(' '), /Proceed to 10\.0\.0\.5/);
  assert.match(stepsFor(AGENTS.Safari, '10.0.0.5').steps.join(' '), /Show Details.*visit this website.*reload the page/);
  for (const agent of ['', undefined, 'Something', AGENTS.Chrome.replace('Mobile', 'SamsungBrowser/29.0 Mobile')]) {
    assert.equal(stepsFor(agent, '10.0.0.5').browser, 'The browser', agent);
  }
});

test('it goes on to the same address and port over HTTPS, with the code and nothing else', () => {
  const at = (url) => secureAddress(new URL(url));
  assert.equal(at('http://192.168.1.20:8080/system/#pair=482915'), 'https://192.168.1.20:8080/#pair=482915');
  assert.equal(at('http://192.168.1.20:8080/system/?x=1#other'), 'https://192.168.1.20:8080/');
  assert.equal(at('http://192.168.1.20/'), 'https://192.168.1.20:80/', 'the port http leaves out');
});

test('ENTER and a gamepad\'s button go on as a tap does', () => {
  const nodes = {};
  const listeners = {};
  let clicks = 0;
  let gamepad = null;
  const element = () => ({ textContent: '', href: '', children: [], replaceChildren(...children) { this.children = children; }, focus() {}, click() { clicks++; } });
  for (const id of ['help', 'steps', 'go']) nodes[id] = element();
  start({
    document: { getElementById: (id) => nodes[id], createElement: element, addEventListener: (type, run) => { listeners[type] = run; } },
    navigator: { userAgent: AGENTS.Safari },
    location: new URL('http://10.0.0.5:8080/system/#pair=482915'),
    addEventListener() {},
    LobbyGamepadNavigation: { create: (options) => { gamepad = options.actions; return { start() {} }; } },
  });
  assert.match(nodes.help.textContent, /^Safari will say/);
  assert.equal(nodes.steps.children.length, 4);
  assert.equal(nodes.go.href, 'https://10.0.0.5:8080/#pair=482915');
  const press = (key, more) => listeners.keydown({ key, preventDefault() {}, ...more });
  press('Enter');
  press(' ');
  gamepad.onPrimary();
  assert.equal(clicks, 3);
  press('a');
  press('Enter', { repeat: true });
  press('Enter', { metaKey: true });
  assert.equal(clicks, 3);
});
