'use strict';

// The readers of cheat files (system/cheatFiles.js). The files here are
// written for the tests; none is taken from a published collection.

const test = require('node:test');
const assert = require('node:assert/strict');
const { parseCht, parseIni, takesCheats } = require('../system/cheatFiles');

const cht = (...cheats) => [`cheats = ${cheats.length}`, '', ...cheats.flatMap(([desc, code, more = {}], index) => [
  `cheat${index}_desc = "${desc}"`, `cheat${index}_code = "${code}"`, `cheat${index}_enable = false`,
  ...Object.entries(more).map(([key, value]) => `cheat${index}_${key} = "${value}"`), '',
])].join('\n');
// The codes EmulatorJS gets for one code of a file, or null when left out.
const codesOf = (systemId, code) => parseCht(cht(['Cheat', code]), systemId).items[0]?.codes || null;

test('a .cht gives its cheats by name, in the order of their numbers, with or without quotes', () => {
  const text = '\ufeffcheats = 3\r\ncheat10_desc = "Last"\r\ncheat10_code = "7E000303"\r\n' +
    'cheat2_desc = Second one\r\ncheat2_code = 7E000202\r\ncheat2_enable = false\r\ncheat0_desc = "  First   &amp; best "\r\ncheat0_code = "7e000101"\r\n';
  assert.deepEqual(parseCht(text, 'snes').items, [
    { name: 'First & best', codes: ['7E000101'] },
    { name: 'Second one', codes: ['7E000202'] },
    { name: 'Last', codes: ['7E000303'] },
  ]);
  assert.deepEqual(parseCht(cht(['', '7E000101']), 'snes').items, [{ name: '7E000101', codes: ['7E000101'] }], 'without a name the code is shown');
  for (const text of ['', 'nonsense', 'cheats = 5']) assert.deepEqual(parseCht(text, 'snes').items, []);
});

test('each core gets its codes in a form it takes', () => {
  for (const [system, code, expected] of [
    ['snes', '7E0DBE63+14B4-6F07', ['7E0DBE63+14B4-6F07']],
    ['snes', '7E0DBE:63', ['7E0DBE:63']],
    ['nes', '07FA:09+SXIOPO+0007FA04', ['07FA:09', 'SXIOPO', '0007FA04']],
    ['fds', '0631:00', ['0631:00']],
    ['megadrive', 'FFFE20:00C8+SATA-DJTJ+FF0213:50', ['FFFE20:00C8+SATA-DJTJ+FF0213:50']],
    ['segamd', 'FF00220010', ['FF0022:0010']],
    ['megadrive', 'FF002C+1800', ['FF002C:1800']],
    ['gamegear', '00D2-4609+012-9AD-F72', ['00D2-4609+012-9AD-F72']],
    ['gamegear', '012+9AD+F72', ['012-9AD-F72']],
    ['gb', '010915DA+21C-53E-4C1+1CF-35E', ['010915DA+21C-53E-4C1+1CF-35E']],
    ['gb', '99D+49C+E62+00A+17B+C49', ['99D-49C-E62+00A-17B-C49']],
    ['gbc', '0101C5C1', ['0101C5C1']],
    ['gba', '33001C76+003F', ['33001C76+003F']],
    ['gba', '33001C76 003F+54EA36996E4A', ['33001C76+003F+54EA3699+6E4A']],
    ['n64', 'D03AD80D 0000;803AD80D 0001', ['D03AD80D 0000+803AD80D 0001']],
    ['psx', 'D00A8C48+0100+800A961E+008C', ['D00A8C48+0100+800A961E+008C']],
    ['saturn', '16088D88+0200+16088D8A0200', ['16088D88 0200', '16088D8A 0200']],
    ['nds', '94000130+FCF70000+12026FE8+00000008', ['94000130+FCF70000+12026FE8+00000008']],
    ['psp', '_L 0x20227834 0x000000FF _L 0x00227838 0x00000001', ['_L 0x20227834 0x000000FF _L 0x00227838 0x00000001']],
  ]) assert.deepEqual(codesOf(system, code), expected, `${system} ${code}`);
});

test('codes that would do nothing are left out and counted', () => {
  for (const [system, code] of [
    ['gbc', '91FF2C5C'], ['gb', '$0D24206E'], ['psx', '$85B31E19F2CD'], ['psx', '7420+08E8'], ['saturn', 'F6000914+C305+B6002800+0000'],
    ['nes', '42903'], ['snes', '8FA6+3DA8'], ['nds', '94000130'], ['psp', '_L 0x200899D28 0x3FC00000'], ['gamegear', '012+9AD'],
  ]) {
    const { items, skipped } = parseCht(cht(['Cheat', code]), system);
    assert.deepEqual([items, skipped.unknown], [[], 1], `${system} ${code}`);
  }
  for (const [system, code] of [
    ['snes', '7E9292??'], ['snes', '7FC136XX'], ['snes', '7E07F20?'], ['gamegear', '00C4-2F0X'], ['n64', '8001A0E7 XXXX'],
    ['psx', 'D00FB57E+????'], ['psp', '_L 0x105AC0B0 0x0000xxyy'], ['megadrive', 'FFC011:0?'],
  ]) assert.equal(parseCht(cht(['Cheat', code]), system).skipped.placeholder, 1, `${system} ${code}`);
  assert.deepEqual(codesOf('nes', 'SXXEYPAA'), ['SXXEYPAA'], 'XX can be part of a Game Genie code');
  assert.deepEqual(codesOf('megadrive', 'AXXA-AAYY'), ['AXXA-AAYY']);
  const memory = parseCht(cht(['Rumble', '', { handler: 1, address: 3508 }], ['Lives', '08', { handler: 1 }], ['Real', '7E000101', { handler: 0, address: 0 }]), 'snes');
  assert.equal(memory.skipped.memory, 2);
  assert.deepEqual(memory.items.map((item) => item.name), ['Real']);
});

test('a name without a code is a heading, also when written with a code of zeros; empty ones go', () => {
  const { items } = parseCht(cht(
    ['Nothing below', ''], ['____[>>>General Cheats<<<]____', '_L 0x00000000 0x00000000'], ['Energy', '_L 0x20227834 0x000000FF'],
    ['----------', ''], ['Armour', '_L 0x20227838 0x000000FF'], ['The end', ''],
  ), 'psp');
  assert.deepEqual(items.map((item) => item.heading ? `# ${item.heading}` : item.name), ['# General Cheats', 'Energy', 'Armour']);
});

test('a hostile .cht stays within limits', () => {
  const started = Date.now();
  const many = Array.from({ length: 30000 }, (_, i) => `cheat${i}_desc = "C"\ncheat${i}_code = "7E000101"`).join('\n');
  assert.equal(parseCht(many, 'snes').items.length, 20000);
  const long = parseCht(`cheat0_desc = "${'N'.repeat(5000)}\u0000"\ncheat0_code = "7E000101"\ncheat1_code = "${'7E000101+'.repeat(9000)}"`, 'snes').items;
  assert.equal(long.length, 1);
  assert.equal(long[0].name.length, 200);
  parseCht(`cheat0_code = "${' '.repeat(200000)}\ncheat0_desc = ${'_'.repeat(200000)}x`, 'psp');
  assert.ok(Date.now() - started < 3000);
  assert.deepEqual(parseCht('cheat__proto___code = "7E000101"', 'snes').items, []);
});

test('only systems whose core takes cheats have them', () => {
  for (const id of ['snes', 'nes', 'fds', 'megadrive', 'genesis', 'gamegear', 'gb', 'gbc', 'gba', 'n64', 'psx', 'saturn', 'nds', 'psp', 'arcade', 'fbneo']) assert.equal(takesCheats(id), true, id);
  for (const id of ['mastersystem', 'pcengine', 'atari2600', 'atari5200', 'mame', 'lynx', 'nosuchsystem', '', null, 'constructor']) assert.equal(takesCheats(id), false, String(id));
  assert.deepEqual(parseCht(cht(['Lives', '00D2-4609']), 'mastersystem').items, []);
});

test('an .ini gives the names, the choices and the files it takes in', () => {
  const text = `// made for a test
include "parentgame"
include "../../etc/passwd"
cheat "Infinite Energy"
default 0
0 "Disabled"
1 "Enabled", 0, 0xFF84E9, 0x09

cheat " "
default 0
0 " "

cheat "[ Stages ]"

cheat "Select Stage"
default 1
0 "Disabled"
1 "Stage 1", 0, 0xFF0001, 0x00
2 "Stage 2", 0, 0xFF0001, 0x01
`;
  assert.deepEqual(parseIni(text), {
    includes: ['parentgame'],
    items: [
      { name: 'Infinite Energy', start: 0, choices: [{ value: 0, label: 'Disabled' }, { value: 1, label: 'Enabled' }] },
      { heading: 'Stages' },
      { name: 'Select Stage', start: 1, choices: [{ value: 0, label: 'Disabled' }, { value: 1, label: 'Stage 1' }, { value: 2, label: 'Stage 2' }] },
    ],
  });
  assert.deepEqual(parseIni(''), { items: [], includes: [] });
});
