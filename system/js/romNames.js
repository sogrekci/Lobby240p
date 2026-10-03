// ROM names in the No-Intro / Redump style (Phase 7.2c, 1G1R grouping):
// "Super Mario World (USA) (Rev 1) [!]" is the title "Super Mario World"
// with the tags (USA), (Rev 1) and [!]. Versions of one game share the title
// once the tags are removed. Pure functions, shared with the tests.

(function exposeRomNames(root, factory) {
  'use strict';

  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.LobbyRomNames = api;
}(typeof globalThis !== 'undefined' ? globalThis : this, function createRomNamesApi() {
  'use strict';

  // Region names as the tags write them, to one id each.
  const REGION_ALIASES = Object.freeze({
    usa: 'usa', us: 'usa', 'united states': 'usa',
    europe: 'europe', eu: 'europe', eur: 'europe',
    japan: 'japan', jp: 'japan', jpn: 'japan',
    world: 'world',
  });
  const COUNTRY_REGIONS = Object.freeze([
    'asia', 'australia', 'brazil', 'canada', 'china', 'france', 'germany', 'hong kong', 'italy',
    'korea', 'netherlands', 'russia', 'spain', 'sweden', 'taiwan', 'uk',
  ]);

  // A language list such as (En,Fr,De) or (En-US).
  const LANGUAGE = /^[a-z]{2}(?:-[a-z]{2})?$/;

  // { title, key, regions, revision, verified, extras, tagged }: `key`
  // compares titles (lower case, single spaces); `revision` is 0 without a
  // Rev / version tag (Rev 1 = 1, Rev A = 1, v1.1 = 1.1); `extras` counts the
  // round tags that are not a region, language, revision or version, such
  // as (Arcade), (Beta), (Proto), (Demo), (Kiosk), (Sample) (Phase 7.5b: the
  // plain version of a region comes first); `tagged` says whether the name
  // has any tag at all.
  function parseRomName(text) {
    const source = String(text || '');
    const tags = [...source.matchAll(/\(([^()]*)\)|\[([^[\]]*)\]/g)].map((match) => ({
      round: match[1] !== undefined,
      text: (match[1] ?? match[2]).trim(),
    }));
    const title = source.replace(/\([^()]*\)|\[[^[\]]*\]/g, ' ').replace(/\s+/g, ' ').trim();
    const regions = [];
    let revision = 0;
    let verified = false;
    let extras = 0;
    for (const tag of tags) {
      const lower = tag.text.toLowerCase();
      if (!tag.round) {
        if (lower === '!') verified = true;
        continue;
      }
      const rev = /^rev(?:ision)?\s*([0-9]+|[a-z])$/.exec(lower);
      if (rev) {
        revision = Math.max(revision, /^[0-9]+$/.test(rev[1]) ? Number(rev[1]) : rev[1].charCodeAt(0) - 96);
        continue;
      }
      const version = /^v\s*([0-9]+(?:\.[0-9]+)?)/.exec(lower);
      if (version) {
        revision = Math.max(revision, Number(version[1]));
        continue;
      }
      let known = true;
      for (const part of lower.split(',').map((entry) => entry.trim())) {
        const region = REGION_ALIASES[part] || (COUNTRY_REGIONS.includes(part) ? part : null);
        if (region && !regions.includes(region)) regions.push(region);
        if (!region && !LANGUAGE.test(part)) known = false;
      }
      if (!known) extras++;
    }
    return { title, key: title.toLowerCase(), regions, revision, verified, extras, tagged: tags.length > 0 };
  }

  // Lower is better: the preferred region, World, the other main regions,
  // a version without a region tag, then any other country.
  function regionRank(regions, preferred = 'usa') {
    const order = [preferred, 'world', ...['usa', 'europe', 'japan'].filter((region) => region !== preferred)];
    if (!regions.length) return order.length;
    const ranks = regions.map((region) => {
      const index = order.indexOf(region);
      return index >= 0 ? index : order.length + 1;
    });
    return Math.min(...ranks);
  }

  return Object.freeze({ parseRomName, regionRank });
}));
