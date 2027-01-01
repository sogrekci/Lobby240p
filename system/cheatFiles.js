'use strict';

// Reads cheat files (1.2): RetroArch's .cht for consoles and FBNeo's .ini for
// arcade games. Text in, plain lists out; nothing of a file is ever run. Only
// codes of a form that was seen to work in the system's core get through
// (docs/decisions.md, Cheats); the others are counted in `skipped`, so that
// the list shows no cheat that would do nothing.

const { getSystemDefinition } = require('./js/systemDefinitions');

const MAX_CHEATS = 20000; // the longest known file has 10,185
const MAX_NAME_LENGTH = 200;
const MAX_CODE_LENGTH = 20000;

const HEX8 = /^[0-9A-F]{8}$/;
const HEX4 = /^[0-9A-F]{4}$/;
const HEX12 = /^[0-9A-F]{12}$/;
// "??", "XX" or "YY" stand for a value the user would fill in. Asked only of
// a code that has no known form: Game Genie codes have X and Y too.
const PLACEHOLDER = /[?]|[XY]{2}|[0-9A-F:][XY]$/i;

const everyMatches = (parts, pattern) => parts.length > 0 && parts.every((part) => pattern.test(part));

// Address and value of each step: [[8 digits, 4 digits] …]; null when the
// parts are anything else.
function addressValuePairs(parts) {
  const pairs = [];
  for (let i = 0; i < parts.length; i++) {
    if (HEX12.test(parts[i])) pairs.push([parts[i].slice(0, 8), parts[i].slice(8)]);
    else if (HEX8.test(parts[i]) && HEX4.test(parts[i + 1] || '')) pairs.push([parts[i], parts[++i]]);
    else return null;
  }
  return pairs.length ? pairs : null;
}

// Game Genie codes of three digits each, some written with + for the hyphen.
function hyphenated(parts) {
  if (!everyMatches(parts, /^[0-9A-F]{3}$/) || parts.length % 3 !== 0) return parts;
  return Array.from({ length: parts.length / 3 }, (_, i) => parts.slice(i * 3, i * 3 + 3).join('-'));
}

const joined = (parts) => [parts.join('+')];
const GAME_GENIE_8BIT = '[0-9A-F]{3}-[0-9A-F]{3}(-[0-9A-F]{3})?';

// EmulatorJS core → (the parts of a code) → the codes to give to EmulatorJS
// one by one, or null when the core would not take them.
const CODE_FORMS = Object.freeze({
  // One by one, as tried; a part is a cheat of its own on NES.
  nes: (parts) => (everyMatches(parts, /^([APZLGITYEOXUKSVN]{6}|[APZLGITYEOXUKSVN]{8}|[0-9A-F]{4}:[0-9A-F]{2}|00[0-9A-F]{6})$/) ? parts : null),
  snes: (parts) => (everyMatches(parts, /^([0-9A-F]{8}|[0-9A-F]{6}:[0-9A-F]{2}|[0-9A-F]{4}-[0-9A-F]{4})$/) ? joined(parts) : null),
  segaMD(parts) {
    // FF00220010 and FF002C+1800 are FF0022:0010 and FF002C:1800.
    const codes = [];
    for (let i = 0; i < parts.length; i++) {
      if (/^[0-9A-F]{10}$/.test(parts[i])) codes.push(`${parts[i].slice(0, 6)}:${parts[i].slice(6)}`);
      else if (/^[0-9A-F]{6}$/.test(parts[i]) && HEX4.test(parts[i + 1] || '')) codes.push(`${parts[i]}:${parts[++i]}`);
      else codes.push(parts[i]);
    }
    return everyMatches(codes, /^([A-HJ-NPR-TV-Z0-9]{4}-[A-HJ-NPR-TV-Z0-9]{4}|[0-9A-F]{6}:([0-9A-F]{2}){1,2})$/) ? joined(codes) : null;
  },
  segaGG(parts) {
    const codes = hyphenated(parts);
    return everyMatches(codes, new RegExp(`^([0-9A-F]{4}-[0-9A-F]{4}|${GAME_GENIE_8BIT})$`)) ? joined(codes) : null;
  },
  // Of the GameShark codes gambatte takes those that begin with 01; on Game
  // Boy Color many begin with 9 and do nothing.
  gb(parts) {
    const codes = hyphenated(parts);
    return everyMatches(codes, new RegExp(`^(01[0-9A-F]{6}|${GAME_GENIE_8BIT})$`)) ? joined(codes) : null;
  },
  gba(parts) {
    if (parts.length % 2 === 0 && everyMatches(parts, HEX8)) return joined(parts);
    const pairs = addressValuePairs(parts);
    return pairs && joined(pairs.flat());
  },
  n64(parts) {
    const pairs = addressValuePairs(parts);
    return pairs && joined(pairs.map((pair) => pair.join(' ')));
  },
  psx(parts) {
    const pairs = addressValuePairs(parts);
    return pairs && joined(pairs.flat());
  },
  // yabause takes only the first step of a code, and no + in it. Conditions
  // and master codes cannot be given alone.
  segaSaturn(parts) {
    const pairs = addressValuePairs(parts);
    return pairs?.every(([address]) => /^[13]/.test(address)) ? pairs.map((pair) => pair.join(' ')) : null;
  },
  nds: (parts) => (parts.length % 2 === 0 && everyMatches(parts, HEX8) ? joined(parts) : null),
  psp(parts) {
    const lines = parts.join(' ').split(/_L\s*/).map((line) => line.trim()).filter(Boolean);
    return everyMatches(lines, /^0X[0-9A-F]{8} 0X[0-9A-F]{8}$/)
      ? [lines.map((line) => `_L ${line.replace(/0X/g, '0x')}`).join(' ')] : null;
  },
});

function cheatCore(systemId) {
  const core = getSystemDefinition(systemId)?.core;
  return core === 'arcade' || Object.hasOwn(CODE_FORMS, core || '') ? core : null;
}

// Whether the system's core takes cheats at all.
const takesCheats = (systemId) => cheatCore(systemId) !== null;

const ENTITIES = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', '#39': "'" };
function cleanName(text) {
  return String(text || '')
    .replace(/&(amp|quot|apos|lt|gt|#39);/g, (_, name) => ENTITIES[name])
    .replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, MAX_NAME_LENGTH);
}

// "____[>>>General Cheats<<<]____" is "General Cheats".
const cleanHeading = (text) => cleanName(text).replace(/^[\s_\-=*~#>[\]<]+|[\s_\-=*~#>[\]<]+$/g, '');

// Headings with no cheat below them are left out.
function withoutEmptyHeadings(items) {
  return items.filter((item, index) => !item.heading || (items[index + 1] && !items[index + 1].heading));
}

// A console's .cht. Returns { items, skipped }: items in the file's order,
// each { heading } or { name, codes } (codes: entries for EmulatorJS that
// belong together); skipped counts what is left out: `placeholder` (a value
// to fill in), `memory` (RetroArch's own memory cheats), `unknown` (a form
// the core does not take).
function parseCht(text, systemId) {
  const skipped = { placeholder: 0, memory: 0, unknown: 0 };
  const toCodes = CODE_FORMS[cheatCore(systemId)];
  if (!toCodes) return { items: [], skipped };
  const cheats = new Map(); // number → { desc, code, handler, address }
  for (const line of String(text).split(/\r\n|\r|\n/)) {
    const match = /^\s*cheat(\d{1,6})_(desc|code|handler|address)\s*=\s*(?:"([^"]*)"?|(.*))/.exec(line);
    if (!match) continue;
    const number = Number(match[1]);
    if (!cheats.has(number)) {
      if (cheats.size >= MAX_CHEATS) continue;
      cheats.set(number, {});
    }
    cheats.get(number)[match[2]] = (match[3] ?? match[4]).trim();
  }

  const items = [];
  for (const [, cheat] of [...cheats].sort(([a], [b]) => a - b)) {
    const code = (cheat.code || '').toUpperCase();
    const parts = code.length > MAX_CODE_LENGTH ? [] : code.split(/[+;\s]+/).filter(Boolean);
    if (parts.length === 0 ? cheat.handler === '1' || Number(cheat.address) > 0 : cheat.handler === '1') {
      skipped.memory++;
      continue;
    }
    // Some files write their headings as a code of zeros.
    if (parts.length === 0 || /^(_L|0X|0|[+;\s])*$/.test(code)) {
      const heading = code.length > MAX_CODE_LENGTH ? '' : cleanHeading(cheat.desc);
      if (heading) items.push({ heading });
      continue;
    }
    const codes = toCodes(parts);
    if (codes) items.push({ name: cleanName(cheat.desc) || codes.join('+').slice(0, MAX_NAME_LENGTH), codes });
    else if (parts.some((part) => PLACEHOLDER.test(part))) skipped.placeholder++;
    else skipped.unknown++;
  }
  return { items: withoutEmptyHeadings(items), skipped };
}

// An arcade game's .ini. The core reads the file itself; this is for the
// names. Returns { items, includes }: items { heading } or { name, choices,
// start } (choices: [{ value, label }], start: the value it begins with);
// includes: the names of the files it takes in, without .ini.
function parseIni(text) {
  const items = [];
  const includes = [];
  let cheat = null;
  const finish = () => {
    if (!cheat) return;
    if (cheat.choices.length > 1) items.push(cheat);
    else if (cleanHeading(cheat.name)) items.push({ heading: cleanHeading(cheat.name) });
    cheat = null;
  };
  for (const line of String(text).split(/\r\n|\r|\n/)) {
    const match = /^\s*(cheat|include|default|\d{1,4})\s+(?:"([^"]*)"|(\d{1,4}))/i.exec(line);
    if (!match) continue;
    const word = match[1].toLowerCase();
    const quoted = match[2];
    if (word === 'cheat' && quoted !== undefined) {
      finish();
      if (items.length >= MAX_CHEATS) break;
      cheat = { name: cleanName(quoted), choices: [], start: 0 };
    } else if (word === 'include' && quoted !== undefined) {
      const name = quoted.trim().toLowerCase().replace(/\.ini$/, '');
      if (/^[a-z0-9_]{1,40}$/.test(name) && !includes.includes(name)) includes.push(name);
    } else if (word === 'default') {
      if (cheat && match[3] !== undefined) cheat.start = Number(match[3]);
    } else if (cheat && quoted !== undefined) {
      cheat.choices.push({ value: Number(word), label: cleanName(quoted) });
    }
  }
  finish();
  return { items: withoutEmptyHeadings(items), includes };
}

module.exports = { parseCht, parseIni, takesCheats };
