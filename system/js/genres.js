// The genres' names (1.2): one set for every system, whoever names a game's
// genre. The names are the game data's (system/data/games/, from
// libretro-database); a gamelist's own words, which scrapers write in
// hundreds of ways, are matched by keyword. Pure functions, shared with the
// tests.

(function exposeGenres(root, factory) {
  'use strict';

  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.LobbyGenres = api;
}(typeof globalThis !== 'undefined' ? globalThis : this, function createGenresApi() {
  'use strict';

  // Every genre, with the words that mean it in a gamelist. A gamelist may
  // name several ("Shooter / Run and Gun-Platform"): the first genre here
  // that fits is the game's, so the narrow ones come before the wide ones.
  // The words are compared without case, accents and punctuation.
  const GENRES = Object.freeze([
    ['Adult', /\b(adults?|erotic|hentai)\b/],
    ['Compilation', /\b(compilations?|collections?)\b/],
    ['Lightgun Shooter', /\b(light ?gun)\b/],
    ['Hunting and Fishing', /\b(hunting|fishing)\b/],
    ['Sports with Animals', /\b(with animals|horse rac(e|ing))\b/],
    ['Pinball', /\bpinball\b/],
    ['Quiz', /\b(quiz|trivia)\b/],
    ['Music / Dancing', /\b(music|musical|rhythm|danc(e|ing)|karaoke)\b/],
    ['Gambling', /\b(casino|gambling|slot machine|roulette)\b/],
    ['Sports', /\b(sports?|football|soccer|basketball|baseball|tennis|golf|hockey|volleyball|boxing|wrestling|bowling|skiing|skateboard(ing)?|snowboard(ing)?|billiards?)\b/],
    ['Racing', /\b(racing|racer|race|driving)\b/],
    ['Board', /\b(board|mahjong|shougi|shogi|chess|othello|reversi)\b/],
    ['Card', /\b(cards?)\b/],
    ['Role-playing (RPG)', /\b(role ?playing|rpg|jrpg|srpg|dungeon crawler)\b/],
    ["Beat'em Up", /\b(beat ?em ?up|beat them up|brawler|hack and slash|hack n slash)\b/],
    ['Fighting', /\bfight(ing|er)?\b(?! scrolling)/],
    ["Shoot'em Up", /\b(shoot ?em ?up|shoot them up|shmup|bullet hell|space invaders|horizontal shooter|vertical shooter|scrolling shooter)\b/],
    ['Platform', /\bplatform(s|er|ers|ing)?\b/],
    ['Shooter', /\b(shooters?|shooting|run and gun|run n gun|fps|tps)\b/],
    ['Strategy', /\b(strategy|strategic|tactics|tactical|tower defen[cs]e|wargame)\b/],
    ['Puzzle', /\b(puzzles?|thinking|logic)\b/],
    ['Simulation', /\b(simulations?|simulator|build and management|management)\b/],
    ['Educational', /\b(education(al)?|edutainment|learning)\b/],
    ['Adventure', /\b(adventures?|visual novel|point and click|interactive (fiction|movie))\b/],
    ['Casual Game', /\b(casual|party|mini ?games?)\b/],
    ['Action', /\b(action|arcade|maze|labyrinth|breakout)\b/],
    ['Demo', /\bdemo\b/],
    ['Various', /\b(various|other|misc(ellaneous)?|utilit(y|ies))\b/],
  ].map(Object.freeze));
  const NAMES = Object.freeze(GENRES.map(([name]) => name).sort());

  function plainWords(text) {
    return String(text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
      .replace(/['’`´]/g, ' ').replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();
  }

  // The genre of a gamelist's <genre>, or null when no word of it is known.
  // (A list asks for thousands of games that share a few hundred texts.)
  const found = new Map();
  function genreFromText(text) {
    if (!text) return null;
    if (!found.has(text)) {
      const words = plainWords(text);
      found.set(text, GENRES.find(([, pattern]) => pattern.test(words))?.[0] || null);
    }
    return found.get(text);
  }

  // The one genre of a game: `known` (the game data's) before the gamelist's.
  // The data also says Action of games it knows no narrower genre of (Sonic,
  // Street Fighter II), so there a gamelist that says more goes first.
  function chooseGenre(text, known) {
    const named = genreFromText(text);
    if (!known) return named;
    return known === 'Action' && named && named !== 'Various' ? named : known;
  }

  return Object.freeze({ NAMES, genreFromText, chooseGenre });
}));
