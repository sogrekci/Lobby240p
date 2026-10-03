'use strict';

// ROM name tags for 1G1R grouping (Phase 7.2c).

const test = require('node:test');
const assert = require('node:assert/strict');
const RomNames = require('../system/js/romNames');

test('a No-Intro name splits into the title and its region, revision and verified tags', () => {
  assert.deepEqual(RomNames.parseRomName('Super Mario World (USA) (Rev 1) [!]'), {
    title: 'Super Mario World', key: 'super mario world', regions: ['usa'], revision: 1, verified: true, extras: 0, tagged: true,
  });
  assert.deepEqual(RomNames.parseRomName('Street Fighter II\' - The World Warrior (Japan, USA) (En)').regions, ['japan', 'usa']);
  assert.equal(RomNames.parseRomName('Sonic  the Hedgehog (Europe) (Rev A)').revision, 1);
  assert.equal(RomNames.parseRomName('Sonic the Hedgehog (Europe) (Rev A)').key, 'sonic the hedgehog');
  assert.equal(RomNames.parseRomName('Game (v1.1)').revision, 1.1);
  assert.deepEqual(RomNames.parseRomName('Game (Germany) (Beta)').regions, ['germany']);
  assert.deepEqual(RomNames.parseRomName('Plain Title'), { title: 'Plain Title', key: 'plain title', regions: [], revision: 0, verified: false, extras: 0, tagged: false });
});

test('tags other than region, language, revision and version count as extras', () => {
  const extras = (name) => RomNames.parseRomName(name).extras;
  assert.equal(extras('ActRaiser (USA)'), 0);
  assert.equal(extras('ActRaiser (USA) (Arcade)'), 1);
  assert.equal(extras('Actraiser 2 (Europe) (En,Fr,De)'), 0, 'a language list is no extra');
  assert.equal(extras('Game (Japan) (Rev 1) (Beta) (Proto)'), 2);
  assert.equal(extras('Game (USA) (En-US) [!]'), 0);
  assert.equal(RomNames.parseRomName('sf2ce').tagged, false);
});

test('the preferred region ranks first, then World, the main regions, no tag, other countries', () => {
  const rank = (regions, preferred) => RomNames.regionRank(regions, preferred);
  assert.ok(rank(['usa'], 'usa') < rank(['world'], 'usa'));
  assert.ok(rank(['world'], 'usa') < rank(['europe'], 'usa'));
  assert.ok(rank(['europe'], 'europe') < rank(['usa'], 'europe'));
  assert.ok(rank(['japan'], 'usa') < rank([], 'usa'));
  assert.ok(rank([], 'usa') < rank(['germany'], 'usa'));
  assert.equal(rank(['japan', 'usa'], 'usa'), 0, 'a multi-region version counts its best region');
});
