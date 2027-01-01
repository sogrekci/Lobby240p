// Batocera-style settings file format (settings/lobby240p.conf), shared by the
// server and the browser. This module only knows the text format; which keys
// and values are valid is decided by settingsSchema.js.
//
//   # comment (also "; comment")
//   global.preview.crt=true
//   snes.player.shader=crt-geom
//   snes["Chrono Trigger.sfc"].player.shader=none
//
// - The scope is `global`, a system folder ID, or a system folder ID followed
//   by a quoted game path. Inside the quotes, `"` and `\` are escaped with a
//   backslash. System IDs used here may not contain "." (it separates the key).
// - Everything after the first "=" is the value, trimmed. Inline comments are
//   not supported, so values may contain "#".
// - When the same scope + key appears more than once, the last line wins.
// - Rewriting preserves every line it does not change: comments, blank lines,
//   ordering, invalid lines and the file's line-ending style.
(function exposeSettingsConf(root, factory) {
  'use strict';

  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.LobbySettingsConf = api;
}(typeof globalThis !== 'undefined' ? globalThis : this, function createSettingsConfApi() {
  'use strict';

  const SYSTEM_ID_PATTERN = /^[a-zA-Z0-9_+-]+$/;
  const KEY_PATTERN = /^[a-zA-Z][a-zA-Z0-9]*(?:\.[a-zA-Z][a-zA-Z0-9]*)+$/;
  const MAX_GAME_PATH_LENGTH = 1024;

  function isValidSystemId(value) {
    return typeof value === 'string' && value !== 'global' && SYSTEM_ID_PATTERN.test(value);
  }

  function isValidGamePath(value) {
    return typeof value === 'string' && value.length > 0 && value.length <= MAX_GAME_PATH_LENGTH &&
      !/[\0\r\n]/.test(value);
  }

  function isValidKey(value) {
    return typeof value === 'string' && KEY_PATTERN.test(value);
  }

  function globalScope() {
    return Object.freeze({ level: 'global', systemId: null, gamePath: null });
  }

  function systemScope(systemId) {
    return Object.freeze({ level: 'system', systemId, gamePath: null });
  }

  function gameScope(systemId, gamePath) {
    return Object.freeze({ level: 'game', systemId, gamePath });
  }

  function escapeGamePath(gamePath) {
    return gamePath.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  }

  function formatScope(scope) {
    if (scope.level === 'global') return 'global';
    if (scope.level === 'system') return scope.systemId;
    return `${scope.systemId}["${escapeGamePath(scope.gamePath)}"]`;
  }

  function scopeId(scope) {
    return JSON.stringify([scope.level, scope.systemId, scope.gamePath]);
  }

  function isValidScope(scope) {
    if (!scope || typeof scope !== 'object') return false;
    if (scope.level === 'global') return scope.systemId === null && scope.gamePath === null;
    if (scope.level === 'system') return isValidSystemId(scope.systemId) && scope.gamePath === null;
    if (scope.level === 'game') return isValidSystemId(scope.systemId) && isValidGamePath(scope.gamePath);
    return false;
  }

  // Parses "<scope>.<key>" (the part before "="). Returns null when invalid.
  function parseTarget(text) {
    let rest = text;
    let scope;

    const systemMatch = /^([^.[\s="]+)/.exec(rest);
    if (!systemMatch) return null;
    const head = systemMatch[1];
    rest = rest.slice(head.length);

    if (rest.startsWith('["')) {
      let index = 2;
      let gamePath = '';
      let closed = false;
      while (index < rest.length) {
        const char = rest[index];
        if (char === '\\') {
          const next = rest[index + 1];
          if (next !== '"' && next !== '\\') return null;
          gamePath += next;
          index += 2;
        } else if (char === '"') {
          closed = true;
          index += 1;
          break;
        } else {
          gamePath += char;
          index += 1;
        }
      }
      if (!closed || rest[index] !== ']') return null;
      rest = rest.slice(index + 1);
      if (!isValidSystemId(head) || !isValidGamePath(gamePath)) return null;
      scope = gameScope(head, gamePath);
    } else if (head === 'global') {
      scope = globalScope();
    } else {
      if (!isValidSystemId(head)) return null;
      scope = systemScope(head);
    }

    if (!rest.startsWith('.')) return null;
    const key = rest.slice(1);
    if (!isValidKey(key)) return null;
    return { scope, key };
  }

  // The "=" between target and value: the first one outside the quoted game
  // path (a ROM may be called "Game=Extra.nes"). -1 when there is none.
  function separatorIndex(raw) {
    let quoted = false;
    for (let index = 0; index < raw.length; index++) {
      const char = raw[index];
      if (quoted && char === '\\') index += 1;
      else if (char === '"') quoted = !quoted;
      else if (char === '=' && !quoted) return index;
    }
    return -1;
  }

  function parseLine(raw) {
    const trimmed = raw.trim();
    if (trimmed === '') return { type: 'blank', raw };
    if (trimmed.startsWith('#') || trimmed.startsWith(';')) return { type: 'comment', raw };

    const equals = separatorIndex(raw);
    if (equals < 0) return { type: 'invalid', raw, reason: 'missing "="' };
    const target = parseTarget(raw.slice(0, equals).trim());
    if (!target) return { type: 'invalid', raw, reason: 'unrecognized scope or key' };
    return {
      type: 'entry',
      raw,
      scope: target.scope,
      key: target.key,
      value: raw.slice(equals + 1).trim(),
    };
  }

  function parseConf(text) {
    const source = typeof text === 'string' ? text.replace(/^\uFEFF/, '') : '';
    const lineEnding = source.includes('\r\n') ? '\r\n' : '\n';
    const parts = source === '' ? [] : source.split(/\r?\n/);
    const endsWithNewline = parts.length > 0 && parts[parts.length - 1] === '';
    if (endsWithNewline) parts.pop();
    return {
      lineEnding,
      endsWithNewline: parts.length === 0 ? true : endsWithNewline,
      lines: parts.map(parseLine),
    };
  }

  function serializeConf(model) {
    if (model.lines.length === 0) return '';
    const body = model.lines.map((line) => line.raw).join(model.lineEnding);
    return model.endsWithNewline ? body + model.lineEnding : body;
  }

  function entryLine(scope, key, value) {
    const raw = `${formatScope(scope)}.${key}=${value}`;
    return { type: 'entry', raw, scope, key, value };
  }

  function sameTarget(line, scope, key) {
    return line.type === 'entry' && line.key === key && scopeId(line.scope) === scopeId(scope);
  }

  function assertTarget(scope, key, value) {
    if (!isValidScope(scope)) throw new Error('Invalid settings scope');
    if (!isValidKey(key)) throw new Error('Invalid settings key');
    if (value !== undefined && (typeof value !== 'string' || /[\r\n]/.test(value) || value.trim() !== value)) {
      throw new Error('Invalid settings value text');
    }
  }

  // Sets scope.key=value. The last existing line for that target is replaced in
  // place (earlier duplicates are left alone; they were already overridden).
  // A new line goes after the commented-out template line for the same target
  // ("# global.x.y=default"), else after the last entry with the same scope,
  // else at the end.
  function setEntry(model, scope, key, value) {
    assertTarget(scope, key, value);
    const replacement = entryLine(scope, key, value);

    for (let index = model.lines.length - 1; index >= 0; index--) {
      if (sameTarget(model.lines[index], scope, key)) {
        model.lines[index] = replacement;
        return model;
      }
    }

    // Prefer the documented template line for this exact target, so a global
    // setting lands under its own description; then group with the same scope.
    let insertAt = -1;
    const templatePrefix = `${formatScope(scope)}.${key}=`;
    for (let index = model.lines.length - 1; index >= 0; index--) {
      const line = model.lines[index];
      const commented = line.type === 'comment' ? line.raw.trim().replace(/^[#;]\s*/, '') : '';
      // A template line is exactly "# <scope>.<key>=<value>" with nothing after it.
      if (commented.startsWith(templatePrefix) && !/\s/.test(commented.slice(templatePrefix.length))) {
        insertAt = index + 1;
        break;
      }
    }
    if (insertAt < 0) {
      for (let index = model.lines.length - 1; index >= 0; index--) {
        const line = model.lines[index];
        if (line.type === 'entry' && scopeId(line.scope) === scopeId(scope)) {
          insertAt = index + 1;
          break;
        }
      }
    }
    if (insertAt < 0) {
      const last = model.lines[model.lines.length - 1];
      if (last && last.type !== 'blank' && scope.level !== 'global') {
        model.lines.push({ type: 'blank', raw: '' });
      }
      model.lines.push(replacement);
    } else {
      model.lines.splice(insertAt, 0, replacement);
    }
    model.endsWithNewline = true;
    return model;
  }

  // Removes every line for scope.key so the value is inherited again.
  function removeEntry(model, scope, key) {
    assertTarget(scope, key);
    model.lines = model.lines.filter((line) => !sameTarget(line, scope, key));
    return model;
  }

  // Gives the lines of the scopes that isOld(scope) names to the scope `to`,
  // in their place. A key that `to` has already keeps its value there.
  function moveScope(model, isOld, to) {
    if (!isValidScope(to)) throw new Error('Invalid settings scope');
    const own = new Set(model.lines.filter((line) => line.type === 'entry' && scopeId(line.scope) === scopeId(to)).map((line) => line.key));
    model.lines = model.lines.flatMap((line) => {
      if (line.type !== 'entry' || scopeId(line.scope) === scopeId(to) || !isOld(line.scope)) return [line];
      return own.has(line.key) ? [] : [entryLine(to, line.key, line.value)];
    });
    return model;
  }

  return Object.freeze({
    SYSTEM_ID_PATTERN,
    KEY_PATTERN,
    MAX_GAME_PATH_LENGTH,
    isValidSystemId,
    isValidGamePath,
    isValidKey,
    isValidScope,
    globalScope,
    systemScope,
    gameScope,
    formatScope,
    scopeId,
    parseLine,
    parseConf,
    serializeConf,
    setEntry,
    removeEntry,
    moveScope,
  });
}));
