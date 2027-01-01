// Settings: the client copy of settings/lobby240p.conf, effective-value
// lookups used by the rest of the launcher, and the data side of the
// SETTINGS screen (settingsScreen.js draws it): the values a setting cycles
// through, what a row shows at a level, saving, reset, and library data
// export / import. Every change is saved immediately through PUT
// /api/settings.

const FULLSCREEN_PROMPT_CACHE_KEY = 'lobby240p_skip_fullscreen_prompt';

function settingsEntriesFromPayload(payload) {
  if (!payload || typeof payload !== 'object' || !Array.isArray(payload.entries) || !Array.isArray(payload.issues)) {
    return null;
  }
  const entries = [];
  for (const entry of payload.entries) {
    if (!entry || typeof entry !== 'object' || typeof entry.key !== 'string') return null;
    entries.push({
      scope: { level: entry.level, systemId: entry.systemId ?? null, gamePath: entry.gamePath ?? null },
      key: entry.key,
      value: entry.value,
    });
  }
  return entries;
}

function applySettingsPayload(payload) {
  const entries = settingsEntriesFromPayload(payload);
  if (!entries) throw createLoadError('shape', 'Settings response has an unexpected shape');
  state.settings = {
    loaded: true,
    exists: payload.exists === true,
    readError: typeof payload.readError === 'string' ? payload.readError : null,
    issues: payload.issues.filter((issue) => issue && typeof issue === 'object'),
    entries: isDevicePage() ? withDeviceSettings(entries) : entries,
    savedEntries: entries, // as the server has them; a change not saved yet is in `entries` only
  };
  cacheFullscreenPromptPreference();
}

// The splash reads this cache synchronously when the server cannot be asked.
function cacheFullscreenPromptPreference() {
  const enabled = effectiveSetting('ui.fullscreenPrompt');
  try {
    if (enabled) window.localStorage?.removeItem(FULLSCREEN_PROMPT_CACHE_KEY);
    else window.localStorage?.setItem(FULLSCREEN_PROMPT_CACHE_KEY, 'true');
  } catch (error) {
    // Storage is only a cache; the settings file stays authoritative.
  }
}

function reportSettingsProblems() {
  if (state.settings.readError) {
    showStatus(`SETTINGS FILE COULD NOT BE USED — DEFAULTS ARE ACTIVE. ${whereToFix('SEE LIBRARY HEALTH.')}`, { scope: 'settings' });
  } else if (state.settings.issues.length > 0) {
    const count = state.settings.issues.length;
    showStatus(`${count} SETTINGS ${count === 1 ? 'LINE WAS' : 'LINES WERE'} IGNORED — SEE LIBRARY HEALTH.`, { scope: 'settings' });
  }
}

// Loads settings from the server. A failed request keeps the current values
// (defaults on startup); it never blocks the launcher.
async function loadSettings({ report = false } = {}) {
  try {
    const response = await fetch('/api/settings');
    applySettingsPayload(await readJsonResponse(response, 'Settings request'));
    if (report) reportSettingsProblems();
    return true;
  } catch (error) {
    console.warn('Settings unavailable; keeping current values.', error);
    return false;
  }
}

function settingsContextFor(systemId, romPath = null) {
  return {
    systemId: systemId || null,
    gamePath: systemId && romPath ? LobbySettingsSchema.gamePathFor(systemId, romPath) : null,
  };
}

// The effective value of one setting for an optional system/game.
function effectiveSetting(key, systemId = null, romPath = null) {
  const resolved = LobbySettingsSchema.resolveSettings(state.settings.entries, settingsContextFor(systemId, romPath));
  return resolved[key]?.value;
}

// ---------- levels and scopes ----------

// The level being edited: GLOBAL, SYSTEM (the current system) or GAME (the
// selected game). `context` is { systemId, systemLabel, gamePath, gameName }.
function settingsScope(level, context) {
  if (level === 'system') return { level, systemId: context.systemId, gamePath: null };
  if (level === 'game') return { level, systemId: context.systemId, gamePath: context.gamePath };
  return { level: 'global', systemId: null, gamePath: null };
}

function sameSettingsScope(a, b) {
  return a.level === b.level && a.systemId === b.systemId && a.gamePath === b.gamePath;
}

function settingsLevelsFor(context) {
  const definitions = LobbySettingsSchema.DEFINITIONS;
  const levels = ['global'];
  if (context.systemId && definitions.some((definition) => definition.levels.includes('system'))) {
    levels.push('system');
  }
  if (context.gamePath && definitions.some((definition) => definition.levels.includes('game'))) {
    levels.push('game');
  }
  return levels;
}

function libraryDataActionsAvailable() {
  return typeof LobbyLibraryState.mergeStates === 'function' && typeof LobbyLibraryState.load === 'function';
}

// ---------- reset to defaults ----------

const SETTINGS_RESET_CONFIRM_MS = 4000;
const SETTINGS_RESET_ROWS = {
  global: {
    label: 'RESET ALL SETTINGS',
    help: 'Rewrite settings/lobby240p.conf with the defaults, the handheld shaders included; the old file is kept as settings/lobby240p.conf.bak. Favorites, play history, saves and downloads are not touched.',
    done: 'ALL SETTINGS ARE BACK TO THE DEFAULTS — THE OLD FILE IS settings/lobby240p.conf.bak.',
    // Without a file before, nothing was kept (the server answers backup: null).
    doneWithoutBackup: 'ALL SETTINGS ARE BACK TO THE DEFAULTS.',
  },
  system: {
    label: 'RESET THIS SYSTEM',
    help: 'Remove this system\'s settings and restore its default lines (e.g. the handheld shaders). Its games keep their own settings.',
    done: 'THIS SYSTEM\'S SETTINGS ARE BACK TO THE DEFAULTS.',
  },
  game: {
    label: 'RESET THIS GAME',
    help: 'Remove this game\'s own settings; it follows its system again.',
    done: 'THIS GAME\'S SETTINGS ARE REMOVED.',
  },
};

// The open view that edits settings: the settings screen or the game menu.
// It holds { level, context, row, confirmReset }.
function currentSettingsView() {
  return state.settingsScreen || state.gameMenu || null;
}

// A reset needs a second ENTER within SETTINGS_RESET_CONFIRM_MS.
function settingsResetConfirming(level) {
  const pending = currentSettingsView()?.confirmReset;
  return !!pending && pending.level === level && pending.until > Date.now();
}

function settingsResetRow(level) {
  const texts = SETTINGS_RESET_ROWS[level];
  const confirming = settingsResetConfirming(level);
  const device = isDevicePage();
  const changed = !device || (currentSettingsView() && deviceChangesAt(settingsScope(level, currentSettingsView().context)).length > 0);
  return {
    type: 'action',
    label: device ? 'AS ON THE COMPUTER' : texts.label,
    value: confirming ? 'PRESS AGAIN' : changed ? 'ENTER' : 'NO CHANGES',
    help: confirming ? 'Press ENTER again to reset. Anything else cancels.' : device ? DEVICE_RESET_TEXTS[level].help : texts.help,
    run: () => { if (changed) resetSettingsLevel(level); },
  };
}

function resetSettingsLevel(level) {
  const screen = currentSettingsView();
  if (!screen) return state.settingsSaveChain;
  if (!settingsResetConfirming(level)) {
    screen.confirmReset = { level, until: Date.now() + SETTINGS_RESET_CONFIRM_MS };
    refreshActiveScreen();
    setTimeout(() => {
      if (currentSettingsView() === screen && !settingsResetConfirming(level)) refreshActiveScreen();
    }, SETTINGS_RESET_CONFIRM_MS + 50);
    return state.settingsSaveChain;
  }
  screen.confirmReset = null;
  if (heldByRestart()) return state.settingsSaveChain;
  const scope = settingsScope(level, screen.context);
  if (isDevicePage()) {
    forgetDeviceSettings(scope);
    showStatus(DEVICE_RESET_TEXTS[level].done, { scope: 'settings', transient: true });
    afterSettingsReset();
    return state.settingsSaveChain;
  }
  const body = { level: scope.level };
  if (scope.systemId) body.systemId = scope.systemId;
  if (scope.gamePath) body.gamePath = scope.gamePath;
  // After any setting still being saved.
  state.settingsSaveChain = state.settingsSaveChain.then(async () => {
    try {
      const answer = await requestSettingsReset(body);
      const row = SETTINGS_RESET_ROWS[level];
      showStatus(row.doneWithoutBackup && !answer?.backup ? row.doneWithoutBackup : row.done, { scope: 'settings', transient: true });
    } catch (error) {
      console.error('Settings could not be reset:', error);
      state.saveFailed = true;
      showStatus('SETTINGS COULD NOT BE RESET — CHECK THE settings/ FOLDER.', { scope: 'settings' });
      await loadSettings();
    }
    afterSettingsReset();
  });
  return state.settingsSaveChain;
}

// Any setting may have changed: one representative key per reaction.
function afterSettingsReset() {
  for (const key of ['emulatorjs.version', 'ui.fullscreenPrompt', 'preview.crt', 'collections.position', 'list.sort', 'library.group']) afterSettingsChanged(key);
}

// POST /api/settings/reset (body { level, systemId?, gamePath? }); the
// launcher reacts as after any change. Returns the answer (its `backup` names
// the kept file, or is null); throws when it fails.
async function requestSettingsReset(body) {
  const response = await fetch('/api/settings/reset', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const answer = await readJsonResponse(response, 'Settings reset');
  applySettingsPayload(answer);
  return answer;
}

// Values the menu can cycle through. Non-global levels start with null, which
// means "inherit" (the line is removed from the file). The cores depend on the
// system and the version it uses at that level (context).
function settingChoices(definition, level, context = null) {
  let values = null;
  if (definition.type === 'core') values = coreChoices(level, context);
  else if (definition.type === 'boolean') values = [true, false];
  else if (definition.type === 'enum') values = [...definition.values];
  else if (definition.type === 'version') values = versionChoices();
  else if (definition.type === 'integer' && Number.isSafeInteger(definition.step)) {
    values = [];
    for (let value = definition.min; value <= definition.max; value += definition.step) values.push(value);
  }
  if (!values) return null;
  return level === 'global' ? values : [null, ...values];
}

// DEFAULT and the cores the version has for the system; a core set by hand
// that the version lacks stays reachable.
function coreChoices(level, context) {
  if (!context?.systemId) return ['default'];
  const launch = launchCoreFor(context.systemId, level === 'game' ? context.romPath : null);
  const values = ['default', ...(launch.cores || [])];
  if (launch.chosen && !values.includes(launch.chosen)) values.push(launch.chosen);
  return values;
}

// The detail note of the core row: what runs and what the version offers.
function coreHint(context, level) {
  if (!context?.systemId) return '';
  const launch = launchCoreFor(context.systemId, level === 'game' ? context.romPath : null);
  if (!launch.ejsSystem) return 'This system has no EmulatorJS core.';
  if (launch.cores === undefined) return `EmulatorJS ${launch.version}: its cores are not known to Lobby240p.`;
  if (launch.cores.length === 0) return `EmulatorJS ${launch.version} has no core for this system.`;
  const runs = launch.core ? `Runs ${launch.core.toUpperCase()}` : `${launch.chosen.toUpperCase()} is not in EmulatorJS ${launch.version}: PLAY is blocked`;
  return `${runs}. EmulatorJS ${launch.version} offers ${launch.cores.map((core) => core.toUpperCase()).join(', ')} (the first is its default).`;
}

// The core row's note is an error when PLAY is blocked.
function coreHintTone(context, level) {
  if (!context?.systemId) return null;
  const launch = launchCoreFor(context.systemId, level === 'game' ? context.romPath : null);
  return launch.ejsSystem && launch.cores?.length && !launch.core ? 'error' : null;
}

function formatSettingDisplay(definition, value) {
  if (definition.type === 'boolean') return value ? 'ON' : 'OFF';
  if (definition.labels?.[value]) return definition.labels[value];
  // The version's state (REFERENCE, NOT INSTALLED, …) is shown in the hint.
  if (definition.type === 'version') return String(value);
  return String(value).toUpperCase();
}

function explicitSettingValue(key, scope) {
  let value;
  for (const entry of state.settings.entries) {
    if (entry.key === key && sameSettingsScope(entry.scope, scope)) value = entry.value;
  }
  return value;
}

// What a row shows at a level: the value set there, or the value it
// inherits and where from (source: default, global or system). `current` is
// the value the row's choices step from (null = inherit).
function settingRowState(definition, level, context) {
  const scope = settingsScope(level, context);
  const explicit = explicitSettingValue(definition.key, scope);
  if (explicit !== undefined) {
    return { current: explicit, value: explicit, text: formatSettingDisplay(definition, explicit), inherited: false, source: level };
  }
  const entries = state.settings.entries.filter((entry) => !sameSettingsScope(entry.scope, scope));
  const resolved = LobbySettingsSchema.resolveSettings(entries, {
    systemId: level === 'global' ? null : context.systemId,
    gamePath: level === 'game' ? context.gamePath : null,
  })[definition.key];
  const text = formatSettingDisplay(definition, resolved.value);
  if (level === 'global') return { current: resolved.value, value: resolved.value, text, inherited: false, source: resolved.source };
  return { current: null, value: resolved.value, text, inherited: true, source: resolved.source };
}

// Steps a setting to its previous (-1) or next (+1) value at a level and
// saves it. At the system and game levels the first choice is "inherit".
function stepSetting(definition, level, context, delta) {
  const choices = settingChoices(definition, level, context);
  if (!choices) return state.settingsSaveChain;
  const { current } = settingRowState(definition, level, context);
  const index = Math.max(0, choices.indexOf(current));
  const next = choices[(index + delta + choices.length) % choices.length];
  return saveSettingChange(settingsScope(level, context), definition.key, next);
}

// Applies a change locally first (so fast repeated input builds on it), then
// saves it. Saves are serialized; the server response replaces local state,
// and a change that could not be saved is taken back.
// Resolves whether this change was saved. A device on the home network keeps
// it to itself (deviceView.js).
function saveSettingChange(scope, key, value) {
  if (isDevicePage()) return saveDeviceSetting(scope, key, value);
  if (heldByRestart()) return state.settingsSaveChain.then(() => false);
  state.settings.entries = state.settings.entries.filter((entry) => (
    entry.key !== key || !sameSettingsScope(entry.scope, scope)
  ));
  if (value !== null) state.settings.entries.push({ scope, key, value });
  afterSettingsChanged(key);

  const change = { level: scope.level, key, value };
  if (scope.systemId) change.systemId = scope.systemId;
  if (scope.gamePath) change.gamePath = scope.gamePath;

  state.settingsSaveChain = state.settingsSaveChain.then(async () => {
    let saved = false;
    try {
      const response = await fetch('/api/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ changes: [change] }),
      });
      applySettingsPayload(await readJsonResponse(response, 'Settings save'));
      hideStatus('settings');
      saved = true;
    } catch (error) {
      state.saveFailed = true;
      console.error('Settings could not be saved:', error);
      showStatus('SETTINGS COULD NOT BE SAVED — CHECK THE settings/ FOLDER.', { scope: 'settings' });
      // With the server away too, what was saved last counts again: nothing
      // may go on as if the change were in the file.
      if (!(await loadSettings())) state.settings.entries = state.settings.savedEntries;
    }
    afterSettingsChanged(key);
    return saved;
  });
  return state.settingsSaveChain;
}

function afterSettingsChanged(key) {
  refreshActiveScreen();
  if (key.startsWith('emulatorjs.')) updatePlayAvailability();
  if (key === 'ui.fullscreenPrompt') cacheFullscreenPromptPreference();
  // Preview settings take effect on the game still shown (at once, or when
  // the screen that changed them closes).
  if (key.startsWith('preview.')) restartGamePreview();
  if (key.startsWith('collections.')) applyCarouselSettings();
  if (key.startsWith('list.') || key.startsWith('library.') || key === 'ui.searchGrid') refreshList();
}

function appendSettingsDiagnostics(root) {
  const { readError, issues, exists } = state.settings;
  const lines = [];
  if (readError) lines.push(toned(readError.toUpperCase(), 'error'), 'DEFAULTS ARE ACTIVE');
  else if (!exists) lines.push('NO SETTINGS FILE YET — DEFAULTS ARE ACTIVE');
  else lines.push(issues.length === 0 ? toned('settings/lobby240p.conf IS VALID', 'ok') : toned(`${issues.length} IGNORED ${issues.length === 1 ? 'LINE' : 'LINES'} IN settings/lobby240p.conf`, 'warn'));
  if (libraryStateSync.readError) {
    lines.push(toned(`LIBRARY DATA: ${libraryStateSync.readError.toUpperCase()} — CHANGES ARE KEPT IN THIS BROWSER`, 'error'));
  } else if (libraryStateSync.mode === 'local') {
    lines.push(toned('LIBRARY DATA: SERVER UNAVAILABLE — CHANGES ARE KEPT IN THIS BROWSER', 'warn'));
  } else if (libraryStateSync.mode === 'server') {
    lines.push('LIBRARY DATA: SAVED IN settings/library-state.json');
  }
  const collections = state.customCollections;
  if (collections.readError) lines.push(toned(`COLLECTIONS: ${collections.readError.toUpperCase()} — NOTHING IS CHANGED UNTIL IT IS FIXED`, 'error'));
  else if (collections.loaded) lines.push(`COLLECTIONS: ${countOf(collections.doc.collections.length, 'COLLECTION')} IN settings/collections.json`);
  appendDiagnosticSection(root, 'SETTINGS', lines,
    readError ? [] : issues.map((issue) => toned(`LINE ${issue.line}: ${issue.reason}`, 'warn')));
}

// ---------- library data export / import ----------

// The library state plus the custom collections (an older version reads
// the state and ignores `collections`).
function exportLibraryData() {
  const data = { ...LobbyLibraryState.load(), collections: state.customCollections.doc };
  const blob = new Blob([`${JSON.stringify(data, null, 2)}\n`], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `lobby240p-library-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
  const count = Object.keys(data.games).length;
  const collections = data.collections.collections.length;
  showStatus(`LIBRARY DATA EXPORTED — ${count} ${count === 1 ? 'GAME' : 'GAMES'}, ${collections} ${collections === 1 ? 'COLLECTION' : 'COLLECTIONS'}.`, { scope: 'settings', transient: true });
}

function importLibraryData() {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.json,application/json';
  input.addEventListener('change', async () => {
    const file = input.files?.[0];
    if (!file) return;
    try {
      await importLibraryDataText(await file.text());
    } catch (error) {
      console.error('Library data import failed:', error);
      showStatus('LIBRARY DATA COULD NOT BE IMPORTED.', { scope: 'settings' });
    }
  });
  input.click();
}

// Merges exported library data into the current state and saves it; its
// collections join the current ones (LobbyCustomCollections.mergeDocuments).
function importLibraryDataText(text) {
  return withoutRestart(() => mergeLibraryDataText(text));
}

async function mergeLibraryDataText(text) {
  let imported = null;
  let importedCollections = null;
  try {
    const parsed = JSON.parse(text);
    imported = LobbyLibraryState.normalizeStoredState(parsed);
    importedCollections = LobbyCustomCollections.normalizeDocument(parsed?.collections);
  } catch (error) {
    imported = null;
  }
  if (!imported) {
    showStatus('THIS FILE IS NOT LOBBY240P LIBRARY DATA.', { scope: 'settings' });
    return false;
  }
  const merged = LobbyLibraryState.mergeStates(LobbyLibraryState.load(), imported);
  if (!LobbyLibraryState.save(merged)) {
    showStatus('LIBRARY DATA COULD NOT BE IMPORTED.', { scope: 'settings' });
    return false;
  }
  // Success is said only for what reached the settings/ folder.
  if (!(await flushLibraryState())) {
    showStatus('LIBRARY DATA WAS NOT SAVED TO THE settings/ FOLDER — IT IS KEPT IN THIS BROWSER FOR NOW.', { scope: 'settings' });
    return false;
  }
  if (importedCollections?.collections.length) {
    const saved = !state.customCollections.readError &&
      await saveCustomCollections(LobbyCustomCollections.mergeDocuments(state.customCollections.doc, importedCollections));
    afterCustomCollectionsChanged();
    if (!saved) {
      showStatus('PLAY HISTORY AND FAVORITES IMPORTED; THE COLLECTIONS COULD NOT BE SAVED — SEE LIBRARY HEALTH.', { scope: 'settings' });
      return false;
    }
  }
  const count = Object.keys(merged.games).length;
  showStatus(`LIBRARY DATA IMPORTED — ${count} ${count === 1 ? 'GAME' : 'GAMES'} NOW TRACKED.`, { scope: 'settings', transient: true });
  return true;
}
