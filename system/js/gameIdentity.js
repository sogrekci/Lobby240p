// Stable numeric identity for EmulatorJS persistence. The input deliberately
// uses Lobby240p's root-relative raw ROM path, so moving or renaming the
// archive root does not change saves/cache identity.
(function exposeGameIdentity(root) {
  'use strict';

  const FNV_OFFSET_64 = 0xcbf29ce484222325n;
  const FNV_PRIME_64 = 0x100000001b3n;
  const SAFE_INTEGER_MASK = 0x1fffffffffffffn;

  function createGameId(core, rawRomPath) {
    const identity = `${String(core)}\0${String(rawRomPath)}`;
    let hash = FNV_OFFSET_64;

    // Hash both bytes of each UTF-16 code unit. This is deterministic across
    // supported browsers and Node, including for non-ASCII filenames.
    for (let i = 0; i < identity.length; i++) {
      const codeUnit = identity.charCodeAt(i);
      hash ^= BigInt(codeUnit & 0xff);
      hash = BigInt.asUintN(64, hash * FNV_PRIME_64);
      hash ^= BigInt(codeUnit >>> 8);
      hash = BigInt.asUintN(64, hash * FNV_PRIME_64);
    }

    const numericId = Number(hash & SAFE_INTEGER_MASK);
    return numericId === 0 ? 1 : numericId;
  }

  const api = Object.freeze({ createGameId });
  root.LobbyGameIdentity = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
}(typeof globalThis !== 'undefined' ? globalThis : window));
