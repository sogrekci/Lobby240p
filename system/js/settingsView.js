// Settings: the client copy of settings/lobby240p.conf, effective-value
// lookups used by the rest of the launcher, and the SETTINGS view. The view
// temporarily owns the sidebar like the discovery modes (discoveryMode =
// 'settings'): Up/Down select a row, Left/Right or Enter/A change its value,
// Escape/B/BACK leave. The first row picks the level being edited (GLOBAL,
// THIS SYSTEM, THIS GAME). Every change is saved immediately through
// PUT /api/settings; the menu is generated from LobbySettingsSchema.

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
    entries,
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
    showStatus('SETTINGS FILE COULD NOT BE USED — DEFAULTS ARE ACTIVE. SEE LIBRARY HEALTH.', { scope: 'settings' });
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

// ---------- SETTINGS view ----------

function settingsMenuScope(level, context = state.settingsMenu.context) {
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

function settingsLevelLabel(level, context) {
  if (level === 'system') return `SYSTEM · ${context.systemLabel}`;
  if (level === 'game') return `GAME · ${context.gameName}`;
  return 'GLOBAL · ALL SYSTEMS';
}

function libraryDataActionsAvailable() {
  return typeof LobbyLibraryState.mergeStates === 'function' && typeof LobbyLibraryState.load === 'function';
}

function settingsMenuRows() {
  const { level } = state.settingsMenu;
  const rows = [
    { type: 'level' },
    ...LobbySettingsSchema.DEFINITIONS
      .filter((definition) => definition.levels.includes(level))
      .map((definition) => ({ type: 'setting', definition })),
    ...runtimeInstallRows(level, state.settingsMenu.context),
    ...frameInstallRows(level),
  ];
  if (level === 'global' && libraryDataActionsAvailable()) {
    rows.push(
      {
        type: 'action',
        label: 'EXPORT LIBRARY DATA',
        help: 'Save Favorites, play history and the last selection as a JSON file.',
        run: exportLibraryData,
      },
      {
        type: 'action',
        label: 'IMPORT LIBRARY DATA',
        help: 'Merge an exported file into this library. Nothing is removed: play counts keep the larger value and Favorites are combined.',
        run: importLibraryData,
      },
    );
  }
  rows.push(settingsResetRow(level));
  return rows;
}

// ---------- reset to defaults ----------

const SETTINGS_RESET_CONFIRM_MS = 4000;
const SETTINGS_RESET_ROWS = {
  global: {
    label: 'RESET ALL SETTINGS',
    help: 'Rewrite settings/lobby240p.conf with the defaults, the handheld shaders included; the old file is kept as settings/lobby240p.conf.bak. Favorites, play history, saves and downloads are not touched.',
    done: 'ALL SETTINGS ARE BACK TO THE DEFAULTS — THE OLD FILE IS settings/lobby240p.conf.bak.',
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

// A reset needs a second ENTER within SETTINGS_RESET_CONFIRM_MS.
function settingsResetConfirming(level) {
  const pending = state.settingsMenu?.confirmReset;
  return !!pending && pending.level === level && pending.until > Date.now();
}

function settingsResetRow(level) {
  const texts = SETTINGS_RESET_ROWS[level];
  const confirming = settingsResetConfirming(level);
  return {
    type: 'action',
    label: texts.label,
    value: confirming ? 'PRESS AGAIN' : 'ENTER',
    help: confirming ? 'Press ENTER again to reset. Anything else cancels.' : texts.help,
    run: () => resetSettingsLevel(level),
  };
}

function resetSettingsLevel(level) {
  const menu = state.settingsMenu;
  if (!settingsResetConfirming(level)) {
    menu.confirmReset = { level, until: Date.now() + SETTINGS_RESET_CONFIRM_MS };
    renderSettingsMenu(state.activeDiscoveryIndex);
    setTimeout(() => {
      if (state.settingsMenu === menu && !settingsResetConfirming(level)) renderSettingsMenu(state.activeDiscoveryIndex);
    }, SETTINGS_RESET_CONFIRM_MS + 50);
    return state.settingsSaveChain;
  }
  menu.confirmReset = null;
  const scope = settingsMenuScope(level);
  const body = { level: scope.level };
  if (scope.systemId) body.systemId = scope.systemId;
  if (scope.gamePath) body.gamePath = scope.gamePath;
  // After any setting still being saved.
  state.settingsSaveChain = state.settingsSaveChain.then(async () => {
    try {
      const response = await fetch('/api/settings/reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      applySettingsPayload(await readJsonResponse(response, 'Settings reset'));
      showStatus(SETTINGS_RESET_ROWS[level].done, { scope: 'settings', transient: true });
    } catch (error) {
      console.error('Settings could not be reset:', error);
      showStatus('SETTINGS COULD NOT BE RESET — CHECK THE settings/ FOLDER.', { scope: 'settings' });
      await loadSettings();
    }
    // Any setting may have changed: one representative key per reaction.
    for (const key of ['emulatorjs.version', 'ui.fullscreenPrompt', 'preview.crt']) afterSettingsChanged(key);
  });
  return state.settingsSaveChain;
}

// Values the menu can cycle through. Non-global levels start with null, which
// means "inherit" (the line is removed from the file).
function settingChoices(definition, level) {
  let values = null;
  if (definition.type === 'boolean') values = [true, false];
  else if (definition.type === 'enum') values = [...definition.values];
  else if (definition.type === 'version') values = versionChoices();
  else if (definition.type === 'integer' && Number.isSafeInteger(definition.step)) {
    values = [];
    for (let value = definition.min; value <= definition.max; value += definition.step) values.push(value);
  }
  if (!values) return null;
  return level === 'global' ? values : [null, ...values];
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

// What the row shows: the value set at this level, or the inherited one.
function settingRowState(definition) {
  const { level, context } = state.settingsMenu;
  const scope = settingsMenuScope(level);
  const explicit = explicitSettingValue(definition.key, scope);
  if (explicit !== undefined) return { current: explicit, text: formatSettingDisplay(definition, explicit), inherited: false };

  const entries = state.settings.entries.filter((entry) => !sameSettingsScope(entry.scope, scope));
  const resolved = LobbySettingsSchema.resolveSettings(entries, {
    systemId: level === 'global' ? null : context.systemId,
    gamePath: level === 'game' ? context.gamePath : null,
  })[definition.key];
  const text = formatSettingDisplay(definition, resolved.value);
  if (level === 'global') return { current: resolved.value, text, inherited: false };
  return { current: null, text: `INHERIT · ${text}`, inherited: true };
}

function createSettingsRow(index, label, valueText, { inherited = false, help = '', adjustable = true } = {}) {
  const row = document.createElement('div');
  row.className = 'es-game-row es-discovery-row es-settings-row';
  row.id = `es-settings-option-${state.systemGeneration}-${index}`;
  row.setAttribute('role', 'option');
  row.setAttribute('aria-selected', 'false');
  row.setAttribute('tabindex', '-1');
  row.setAttribute('aria-label', `${label}: ${valueText}`);
  row.title = help ? `${label} — ${help}` : label;

  const labelNode = document.createElement('span');
  labelNode.className = 'es-settings-label';
  labelNode.textContent = label;
  const valueNode = document.createElement('span');
  valueNode.className = inherited ? 'es-settings-value inherited' : 'es-settings-value';
  valueNode.textContent = adjustable ? `◀ ${valueText} ▶` : valueText;
  row.appendChild(labelNode);
  row.appendChild(valueNode);

  row.addEventListener('click', () => {
    state.activeDiscoveryIndex = index;
    setActiveListRow(index);
    updateSettingsHint();
    activateSettingsRow();
  });
  return row;
}

function settingsTitle() {
  const { readError, issues } = state.settings;
  if (readError) return 'SETTINGS · ⚠ FILE';
  return issues.length > 0 ? `SETTINGS · ⚠ ${issues.length}` : 'SETTINGS';
}

function renderSettingsMenu(activeIndex = 0) {
  if (state.discoveryMode !== 'settings' || !state.settingsMenu) return;
  const { level, context } = state.settingsMenu;
  const rows = settingsMenuRows();

  el.sidebarTitle.textContent = settingsTitle();
  el.sidebarList.setAttribute('role', 'listbox');
  el.sidebarList.setAttribute('aria-label', DISCOVERY_MODES.settings.ariaLabel);
  el.sidebarList.innerHTML = '';
  state.discoveryEntries = rows;

  rows.forEach((row, index) => {
    if (row.type === 'level') {
      const adjustable = settingsLevelsFor(context).length > 1;
      el.sidebarList.appendChild(createSettingsRow(index, 'EDITING', settingsLevelLabel(level, context), {
        help: 'Choose which level these settings apply to.',
        adjustable,
      }));
      return;
    }
    if (row.type === 'action') {
      el.sidebarList.appendChild(createSettingsRow(index, row.label, row.value || 'ENTER', { help: row.help, adjustable: false }));
      return;
    }
    const rowState = settingRowState(row.definition);
    el.sidebarList.appendChild(createSettingsRow(index, row.definition.label.toUpperCase(), rowState.text, {
      inherited: rowState.inherited,
      help: row.definition.help,
      adjustable: settingChoices(row.definition, level) !== null,
    }));
  });

  const hint = document.createElement('p');
  hint.className = 'es-sidebar-hint es-settings-hint';
  hint.id = 'es-settings-hint';
  el.sidebarList.appendChild(hint);

  state.activeDiscoveryIndex = Math.max(0, Math.min(rows.length - 1, activeIndex));
  setActiveListRow(state.activeDiscoveryIndex);
  updateSettingsHint();
}

function updateSettingsHint() {
  if (state.discoveryMode !== 'settings') return;
  const hint = el.sidebarList.children[el.sidebarList.children.length - 1];
  if (!hint || hint.id !== 'es-settings-hint') return;
  const row = state.discoveryEntries[state.activeDiscoveryIndex];
  const lines = [];
  if (row?.type === 'setting') {
    lines.push(row.definition.help);
    if (row.definition.type === 'version') {
      const { level, context } = state.settingsMenu;
      lines.push(versionHint(effectiveSetting('emulatorjs.version', level === 'global' ? null : context.systemId)
        || state.runtime.reference));
    }
  }
  else if (row?.type === 'action') lines.push(row.help);
  else if (row?.type === 'level') lines.push('Choose which level these settings apply to.');
  lines.push(row?.type === 'action' ? 'ENTER RUN · ESC BACK' : '◀ ▶ / ENTER CHANGE · ESC BACK');
  if (state.settings.readError) lines.push(`⚠ ${state.settings.readError}`);
  else if (state.settings.issues.length > 0) lines.push('⚠ SOME LINES IN settings/lobby240p.conf ARE IGNORED — SEE LIBRARY HEALTH.');
  hint.textContent = lines.join('\n');
}

async function showSettingsMenu() {
  if (state.discoveryMode === 'settings') {
    exitDiscoveryMode();
    return;
  }
  const system = state.systems[state.currentIndex] || null;
  const romPath = state.activeGame?.romPath || null;
  const context = {
    systemId: system?.id || null,
    systemLabel: system ? getSystemInfo(system.id).label : null,
    gamePath: system && romPath ? LobbySettingsSchema.gamePathFor(system.id, romPath) : null,
    gameName: state.activeGame?.name || null,
  };

  // Settings is a sidebar owner like the discovery views: late system loads
  // must not overwrite it. The game panel stays, so preview changes show live.
  const generation = ++state.systemGeneration;
  setDiscoveryModeActive('settings');
  hideStatus('discovery');
  el.searchInput.disabled = true;
  // Coming from a discovery view there is no shown game; its Favorite state
  // must not linger on the button.
  if (!state.activeGame) setFavoriteButtonState(false, true);
  state.settingsMenu = { level: 'global', context };
  renderSettingsMenu(0);

  // Pick up hand edits and runtime changes made since startup.
  await Promise.all([loadSettings(), loadRuntimeInfo(), loadFrameInfo()]);
  if (state.discoveryMode === 'settings' && generation === state.systemGeneration) {
    renderSettingsMenu(state.activeDiscoveryIndex);
  }
}

// Enter / A / click: run an action row, otherwise step the value forward.
function activateSettingsRow() {
  if (state.discoveryMode !== 'settings' || !state.settingsMenu) return;
  const row = state.discoveryEntries[state.activeDiscoveryIndex];
  if (row?.type === 'action') {
    row.run();
    return;
  }
  adjustActiveSetting(1);
}

function adjustActiveSetting(delta) {
  if (state.discoveryMode !== 'settings' || !state.settingsMenu) return;
  const row = state.discoveryEntries[state.activeDiscoveryIndex];
  if (!row || row.type === 'action') return;

  if (row.type === 'level') {
    const levels = settingsLevelsFor(state.settingsMenu.context);
    if (levels.length < 2) return;
    const index = levels.indexOf(state.settingsMenu.level);
    state.settingsMenu.level = levels[(index + delta + levels.length) % levels.length];
    renderSettingsMenu(0);
    return;
  }

  const { definition } = row;
  const { level } = state.settingsMenu;
  const choices = settingChoices(definition, level);
  if (!choices) return;
  const { current } = settingRowState(definition);
  const index = Math.max(0, choices.indexOf(current));
  const next = choices[(index + delta + choices.length) % choices.length];
  saveSettingChange(settingsMenuScope(level), definition.key, next);
}

// Applies a change locally first (so fast repeated input builds on it), then
// saves it. Saves are serialized; the server response replaces local state.
function saveSettingChange(scope, key, value) {
  state.settings.entries = state.settings.entries.filter((entry) => (
    entry.key !== key || !sameSettingsScope(entry.scope, scope)
  ));
  if (value !== null) state.settings.entries.push({ scope, key, value });
  afterSettingsChanged(key);

  const change = { level: scope.level, key, value };
  if (scope.systemId) change.systemId = scope.systemId;
  if (scope.gamePath) change.gamePath = scope.gamePath;

  state.settingsSaveChain = state.settingsSaveChain.then(async () => {
    try {
      const response = await fetch('/api/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ changes: [change] }),
      });
      applySettingsPayload(await readJsonResponse(response, 'Settings save'));
      hideStatus('settings');
    } catch (error) {
      console.error('Settings could not be saved:', error);
      showStatus('SETTINGS COULD NOT BE SAVED — CHECK THE settings/ FOLDER.', { scope: 'settings' });
      await loadSettings();
    }
    afterSettingsChanged(key);
  });
  return state.settingsSaveChain;
}

function afterSettingsChanged(key) {
  if (state.discoveryMode === 'settings') renderSettingsMenu(state.activeDiscoveryIndex);
  if (key.startsWith('emulatorjs.')) updatePlayAvailability();
  if (key === 'ui.fullscreenPrompt') cacheFullscreenPromptPreference();
  // Preview settings take effect immediately on the game still shown.
  if (key.startsWith('preview.') && state.activeGame && !state.playerOpen) {
    selectGame(state.activeGame, state.systemGeneration);
  }
}

function appendSettingsDiagnostics(root) {
  const { readError, issues, exists } = state.settings;
  const lines = [];
  if (readError) lines.push(readError.toUpperCase(), 'DEFAULTS ARE ACTIVE');
  else if (!exists) lines.push('NO SETTINGS FILE YET — DEFAULTS ARE ACTIVE');
  else lines.push(issues.length === 0 ? 'settings/lobby240p.conf IS VALID' : `${issues.length} IGNORED ${issues.length === 1 ? 'LINE' : 'LINES'} IN settings/lobby240p.conf`);
  if (libraryStateSync.readError) {
    lines.push(`LIBRARY DATA: ${libraryStateSync.readError.toUpperCase()} — CHANGES ARE KEPT IN THIS BROWSER`);
  } else if (libraryStateSync.mode === 'local') {
    lines.push('LIBRARY DATA: SERVER UNAVAILABLE — CHANGES ARE KEPT IN THIS BROWSER');
  } else if (libraryStateSync.mode === 'server') {
    lines.push('LIBRARY DATA: SAVED IN settings/library-state.json');
  }
  appendDiagnosticSection(root, 'SETTINGS', lines,
    readError ? [] : issues.map((issue) => `LINE ${issue.line}: ${issue.reason}`));
}

// ---------- library data export / import ----------

function exportLibraryData() {
  const data = LobbyLibraryState.load();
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
  showStatus(`LIBRARY DATA EXPORTED — ${count} ${count === 1 ? 'GAME' : 'GAMES'}.`, { scope: 'settings', transient: true });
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

// Merges exported library data into the current state and saves it.
async function importLibraryDataText(text) {
  let imported = null;
  try {
    imported = LobbyLibraryState.normalizeStoredState(JSON.parse(text));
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
  await flushLibraryState();
  const count = Object.keys(merged.games).length;
  showStatus(`LIBRARY DATA IMPORTED — ${count} ${count === 1 ? 'GAME' : 'GAMES'} NOW TRACKED.`, { scope: 'settings', transient: true });
  return true;
}
