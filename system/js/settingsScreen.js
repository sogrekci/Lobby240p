// The SETTINGS screen (a screen: see screenHost.js). It covers the right
// column; the header chooses the level being edited (GLOBAL, THIS SYSTEM,
// THIS GAME) and the body has three columns: the sections, the rows of the
// current section and a detail panel for the selected row (help, where the
// value comes from, a preview picture for shaders). The LIBRARY
// HEALTH section shows the report across the rows and detail columns.
//
//   ↑ ↓ / D-pad       row (in LIBRARY HEALTH: scroll the report)
//   ← → / D-pad       change the value
//   Enter / A         run an action row, or change the value
//   PgUp PgDn / L1 R1 section
//   Tab / Select      level
//   Esc / B, M / Start close; H goes to LIBRARY HEALTH (or closes it)
//
// With the mouse: sections, level tabs and rows are clickable; ◀ and ▶ are
// separate targets that change the value; an action row runs from its value
// (or a second click). Rows come from settingsSchema.js (each setting's
// category is its section) plus the action rows of the section; a section
// with `rows` (LIBRARY FOLDERS) makes all its rows itself, and one with
// `visible` (GAMES NOT FOUND) is there only when that says so.

const SETTINGS_LEVEL_NAMES = Object.freeze({ global: 'GLOBAL', system: 'SYSTEM', game: 'GAME' });

const LIBRARY_DATA_ROWS = Object.freeze([
  {
    type: 'action',
    label: 'EXPORT LIBRARY DATA',
    value: 'ENTER',
    help: 'Save Favorites, play history and the last selection as a JSON file.',
    run: exportLibraryData,
  },
  {
    type: 'action',
    label: 'IMPORT LIBRARY DATA',
    value: 'ENTER',
    help: 'Merge an exported file into this library. Nothing is removed: play counts keep the larger value and Favorites are combined.',
    run: importLibraryData,
  },
]);

// Sections in order. Setting rows come from the schema by category, after
// the `lead` rows (EMULATORJS's OFFLINE AND VERIFIED); actions
// are added per section and level.
const SETTINGS_SECTIONS = Object.freeze([
  { id: 'previews', label: 'PREVIEWS' },
  { id: 'player', label: 'PLAYER' },
  { id: 'shaders', label: 'SHADERS' },
  { id: 'saves', label: 'SAVES' },
  { id: 'cheats', label: 'CHEATS', rows: cheatsRows, banner: cheatsBanner, back: libraryFoldersBack },
  {
    id: 'emulatorjs',
    label: 'EMULATORJS',
    lead: (level) => offlineSummaryRows(level),
    actions: (level, context) => [
      ...runtimeInstallRows(level, context),
      ...(level === 'global' && state.runtime.loaded ? [releaseCheckRow()] : []),
    ],
  },
  { id: 'interface', label: 'INTERFACE' },
  { id: 'list', label: 'LIST' },
  { id: 'collections', label: 'COLLECTIONS' },
  { id: 'library-folders', label: 'LIBRARY FOLDERS', rows: libraryFolderRows, banner: libraryFolderBanner, back: libraryFoldersBack },
  {
    id: 'library-data',
    label: 'LIBRARY DATA',
    actions: (level) => (level === 'global' ? [...(libraryDataActionsAvailable() ? LIBRARY_DATA_ROWS : []), ...demoLibraryRows()] : []),
  },
  { id: 'network', label: 'HOME NETWORK', visible: (level) => level === 'global' && isOwnersPage(), rows: lanRows, banner: lanBanner, back: lanBack },
  { id: 'statistics', label: 'STATISTICS', report: true },
  { id: 'library-health', label: 'LIBRARY HEALTH', report: true },
  {
    id: 'games-not-found', label: 'GAMES NOT FOUND', visible: lostGamesVisible,
    rows: lostGamesRows, banner: lostGamesBanner, back: lostGamesBack, helpBar: lostGamesHelpBar,
    count: lostGamesCount,
  },
  { id: 'reset', label: 'RESET', actions: (level) => [settingsResetRow(level)] },
  { id: 'about', label: 'ABOUT', rows: aboutRows, banner: aboutBanner, back: aboutBack },
].map(Object.freeze));

function settingsSectionRows(section, level, context) {
  if (section.report) return [];
  if (section.rows) return section.rows(level, context);
  const rows = LobbySettingsSchema.DEFINITIONS
    .filter((definition) => definition.category === section.id && definition.levels.includes(level) && (isOwnersPage() || isDeviceSetting(definition.key)))
    .map((definition) => ({ type: 'setting', definition }));
  return [...(section.lead?.(level, context) || []), ...rows, ...(section.actions?.(level, context) || [])];
}

function visibleSettingsSections(level, context) {
  return SETTINGS_SECTIONS.filter((section) => (isOwnersPage() || !COMPUTER_SECTIONS.has(section.id)) && (!section.visible || section.visible(level)) && (
    section.report ? level === 'global' : settingsSectionRows(section, level, context).length > 0
  ));
}

// ---------- opening, closing, commands ----------

// THIS SYSTEM is the selected game's system (on a system card, the card).
function settingsScreenContext() {
  const systemId = activeGameSystemId();
  const romPath = state.activeGame?.romPath || null;
  return {
    systemId,
    systemLabel: systemId ? getSystemInfo(systemId).label : null,
    gamePath: systemId && romPath ? LobbySettingsSchema.gamePathFor(systemId, romPath) : null,
    gameName: state.activeGame?.name || null,
    romPath: systemId ? romPath : null,
  };
}

// Opens SETTINGS on a section (default: the first), or switches to that
// section when it is already open.
async function openSettingsScreen({ section = null } = {}) {
  if (isScreenOpen('settings')) {
    if (section) selectSettingsSection(section);
    return;
  }
  const screen = {
    level: 'global',
    context: settingsScreenContext(),
    section: section || SETTINGS_SECTIONS[0].id,
    row: 0,
    confirmReset: null,
    health: { generation: 0, report: null, progress: null, failed: false },
    stats: { generation: 0, report: null, loading: false, failed: false },
  };
  state.settingsScreen = screen;
  openScreen({
    id: 'settings',
    commands: {
      up: () => moveSettingsRow(-1),
      down: () => moveSettingsRow(1),
      left: () => stepSelectedSetting(-1),
      right: () => stepSelectedSetting(1),
      primary: activateSettingsRow,
      back: settingsBack,
      start: closeScreen,
      previousSection: () => stepSettingsSection(-1),
      nextSection: () => stepSettingsSection(1),
      level: (delta = 1) => stepSettingsLevel(delta),
      select: () => stepSettingsLevel(1),
    },
    keys: {
      m: closeScreen,
      h: () => toggleSettingsScreen('library-health'),
      t: () => toggleSettingsScreen('statistics'),
    },
    refresh: renderSettingsScreen,
    onClose: () => {
      state.settingsScreen = null;
    },
  });
  renderSettingsScreen();

  if (isOwnersPage()) loadLostGames(screen); // GAMES NOT FOUND appears when it has any
  // Pick up hand edits and runtime changes made since startup.
  await Promise.all([loadSettings(), loadRuntimeInfo()]);
  refreshSettingsScreen();
}

// B / Esc: a section with modes (LIBRARY FOLDERS) goes back a step first.
function settingsBack() {
  if (currentSettingsSection()?.back?.()) return;
  closeScreen();
}

// M / Start: open or close. H / Select: open on LIBRARY HEALTH, go there, or
// close when it is already shown.
function toggleSettingsScreen(section = null) {
  if (isDevicePage() && COMPUTER_SECTIONS.has(section)) return Promise.resolve();
  const screen = state.settingsScreen;
  if (isScreenOpen('settings') && screen && (!section || currentSettingsSection()?.id === section)) {
    closeScreen();
    return Promise.resolve();
  }
  // The report sections exist at the global level only.
  if (screen && SETTINGS_SECTIONS.find((entry) => entry.id === section)?.report && screen.level !== 'global') {
    screen.level = 'global';
  }
  return openSettingsScreen({ section });
}

function refreshSettingsScreen() {
  if (isScreenOpen('settings') && state.settingsScreen) renderSettingsScreen();
}

function currentSettingsSection() {
  const screen = state.settingsScreen;
  if (!screen) return null;
  const sections = visibleSettingsSections(screen.level, screen.context);
  return sections.find((section) => section.id === screen.section) || sections[0] || null;
}

function currentSettingsRows() {
  const screen = state.settingsScreen;
  const section = currentSettingsSection();
  return section ? settingsSectionRows(section, screen.level, screen.context) : [];
}

function selectSettingsSection(id) {
  const screen = state.settingsScreen;
  if (!screen || screen.section === id) return;
  screen.section = id;
  screen.aboutNews = false;
  screen.row = 0;
  renderSettingsScreen();
}

function stepSettingsSection(delta) {
  const screen = state.settingsScreen;
  const sections = visibleSettingsSections(screen.level, screen.context);
  const index = Math.max(0, sections.findIndex((section) => section.id === currentSettingsSection()?.id));
  selectSettingsSection(sections[(index + delta + sections.length) % sections.length].id);
}

function selectSettingsLevel(level) {
  const screen = state.settingsScreen;
  if (!screen || screen.level === level || !settingsLevelsFor(screen.context).includes(level)) return;
  screen.level = level;
  screen.row = 0;
  screen.confirmReset = null;
  renderSettingsScreen();
}

function stepSettingsLevel(delta) {
  const screen = state.settingsScreen;
  const levels = settingsLevelsFor(screen.context);
  if (levels.length < 2) return;
  const index = levels.indexOf(screen.level);
  selectSettingsLevel(levels[(index + delta + levels.length) % levels.length]);
}

function moveSettingsRow(delta) {
  const screen = state.settingsScreen;
  if (currentSettingsSection()?.report) {
    document.getElementById('es-screen-report')?.scrollBy?.({ top: delta * 80, behavior: 'smooth' });
    return;
  }
  const rows = currentSettingsRows();
  if (rows.length === 0) return;
  const next = Math.max(0, Math.min(rows.length - 1, screen.row + delta));
  if (next === screen.row) return;
  screen.row = next;
  renderSettingsScreen();
}

function selectedSettingsRow() {
  const rows = currentSettingsRows();
  return rows[Math.min(state.settingsScreen.row, rows.length - 1)] || null;
}

function stepSelectedSetting(delta) {
  const row = selectedSettingsRow();
  if (row?.type !== 'setting') return;
  const { level, context } = state.settingsScreen;
  stepSetting(row.definition, level, context, delta);
}

// Enter / A: run an action row, step a setting forward, or open the "all
// systems" BIOS list in LIBRARY HEALTH.
function activateSettingsRow() {
  const section = currentSettingsSection();
  if (section?.report) {
    if (section.id === 'library-health' && state.settingsScreen.health.report) toggleBiosAllSystems();
    return;
  }
  const row = selectedSettingsRow();
  if (row?.type === 'action') row.run();
  else if (row?.type === 'setting') stepSelectedSetting(1);
}

// ---------- LIBRARY HEALTH ----------

// Builds the report once per opening of the screen; a newer run, closing
// the screen or leaving the section makes an older run's result stale.
async function loadSettingsHealth(screen) {
  if (state.settingsScreen !== screen) return;
  const health = screen.health;
  const generation = ++health.generation;
  health.progress = [0, 0];
  health.failed = false;
  const owns = () => state.settingsScreen === screen && health.generation === generation;
  try {
    const report = await collectLibraryHealth((done, total) => {
      if (!owns()) return;
      health.progress = [done, total];
      refreshSettingsScreen();
    });
    if (!owns()) return;
    health.report = report;
  } catch (error) {
    if (!owns()) return;
    console.error('Library Health failed:', error);
    health.failed = true;
  }
  health.progress = null;
  refreshSettingsScreen();
}

// ---------- STATISTICS ----------

// Built once per opening of the screen, like LIBRARY HEALTH.
async function loadSettingsStatistics(screen) {
  if (state.settingsScreen !== screen) return;
  const stats = screen.stats;
  const generation = ++stats.generation;
  stats.loading = true;
  stats.failed = false;
  const owns = () => state.settingsScreen === screen && stats.generation === generation;
  try {
    const report = await collectStatistics();
    if (!owns()) return;
    stats.report = report;
  } catch (error) {
    if (!owns()) return;
    console.error('Statistics failed:', error);
    stats.failed = true;
  }
  stats.loading = false;
  refreshSettingsScreen();
}

// ---------- rendering ----------

function screenNode(tag, className = '', text = null) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== null) node.textContent = text;
  return node;
}

function settingsKeysText(row, { levels = true } = {}) {
  const gamepad = currentInputDevice() === 'gamepad';
  if (row?.keysText) return row.keysText(gamepad);
  if (row?.type === 'action') return gamepad ? 'A RUN · L1 / R1 SECTION · B BACK' : `ENTER RUN · ${pagingKeysText()} SECTION · ESC BACK`;
  const level = levels ? (gamepad ? ' · SELECT LEVEL' : ' · TAB LEVEL') : '';
  return gamepad
    ? `◀ ▶ CHANGE · L1 / R1 SECTION${level} · B BACK`
    : `← → CHANGE · ${pagingKeysText()} SECTION${level} · ESC BACK`;
}

function settingsTitleText() {
  const { readError, issues } = state.settings;
  if (readError) return 'SETTINGS · ⚠ FILE';
  return issues.length > 0 ? `SETTINGS · ⚠ ${issues.length}` : 'SETTINGS';
}

function renderSettingsLevels(screen) {
  const tabs = screenNode('div', 'es-screen-levels');
  tabs.setAttribute('role', 'tablist');
  tabs.setAttribute('aria-label', 'Level');
  for (const level of settingsLevelsFor(screen.context)) {
    const tab = screenNode('button', 'es-screen-level');
    tab.type = 'button';
    tab.tabIndex = -1;
    tab.dataset.level = level;
    tab.setAttribute('role', 'tab');
    tab.setAttribute('aria-selected', level === screen.level ? 'true' : 'false');
    tab.classList.toggle('active', level === screen.level);
    if (level === 'system') {
      // The system's logo (as on the system panel), or its name without one.
      const logo = screenNode('img', 'es-screen-level-logo');
      logo.alt = screen.context.systemLabel;
      logo.addEventListener('error', () => logo.replaceWith?.(screenNode('span', 'es-screen-level-name', `${screen.context.systemLabel} ·\u00a0`)));
      logo.src = systemLogoUrl(screen.context.systemId);
      tab.appendChild(logo);
      tab.appendChild(screenNode('span', '', 'THIS SYSTEM'));
      tab.title = screen.context.systemLabel;
    } else if (level === 'game') {
      tab.appendChild(screenNode('span', 'es-screen-level-game', `THIS GAME · ${screen.context.gameName}`));
      tab.title = screen.context.gameName;
    } else {
      tab.appendChild(screenNode('span', '', 'GLOBAL'));
    }
    tab.addEventListener('click', () => selectSettingsLevel(level));
    tabs.appendChild(tab);
  }
  if (settingsLevelsFor(screen.context).length > 1) {
    tabs.appendChild(screenNode('span', 'es-screen-key', currentInputDevice() === 'gamepad' ? 'SELECT' : 'TAB'));
  }
  return tabs;
}

function renderSettingsSections(screen, current) {
  const list = screenNode('ul', 'es-screen-sections');
  list.setAttribute('role', 'listbox');
  list.setAttribute('aria-label', 'Sections');
  for (const section of visibleSettingsSections(screen.level, screen.context)) {
    const item = screenNode('li', 'es-screen-section');
    item.dataset.section = section.id;
    item.setAttribute('role', 'option');
    item.setAttribute('aria-selected', section === current ? 'true' : 'false');
    item.classList.toggle('active', section === current);
    item.appendChild(screenNode('span', '', section.label));
    if (!section.report) {
      item.appendChild(screenNode('span', 'es-screen-count', String(section.count ? section.count() : settingsSectionRows(section, screen.level, screen.context).length)));
    }
    item.addEventListener('click', () => selectSettingsSection(section.id));
    list.appendChild(item);
  }
  return list;
}

// One row of settings: `view` is { level, context, row } (the settings
// screen or the game menu) and `rerender` draws that view again.
function renderSettingsRow(row, index, screen, rerender = renderSettingsScreen) {
  const item = screenNode('li', 'es-screen-row');
  item.dataset.row = String(index);
  item.setAttribute('role', 'option');
  const active = index === screen.row;
  item.setAttribute('aria-selected', active ? 'true' : 'false');
  item.classList.toggle('active', active);
  const select = () => {
    screen.row = index;
    rerender();
  };

  if (row.type === 'action') {
    item.classList.add('is-action');
    if (row.className) item.classList.add(row.className);
    item.appendChild(screenNode('span', 'es-screen-row-label', row.label));
    const run = screenNode('button', 'es-screen-run', row.value || 'ENTER');
    run.type = 'button';
    run.tabIndex = -1;
    run.addEventListener('click', (event) => {
      event?.stopPropagation?.();
      screen.row = index;
      row.run();
    });
    item.appendChild(run);
    // An install under way (`progress` 0–1) fills a bar along the row's
    // foot (Phase 7.7c).
    if (typeof row.progress === 'number') {
      item.classList.add('has-progress');
      const bar = screenNode('span', 'es-screen-progress');
      bar.setAttribute('aria-hidden', 'true');
      const fill = screenNode('span', 'es-screen-progress-fill');
      fill.style.width = `${Math.round(Math.max(0, Math.min(1, row.progress)) * 100)}%`;
      bar.appendChild(fill);
      item.appendChild(bar);
    }
    item.setAttribute('aria-label', `${row.label}: ${row.value || 'ENTER'}`);
    item.addEventListener('click', () => {
      if (screen.row === index) row.run();
      else select();
    });
    return item;
  }

  // A choice row (the LIST filters) brings its values; a setting row may
  // name its own level (the global sort inside the GAME MENU).
  const choice = row.type === 'choice';
  const level = row.level || screen.level;
  const { definition } = row;
  const rowState = choice ? null : settingRowState(definition, level, screen.context);
  const label = choice ? row.label : definition.label.toUpperCase();
  const valueText = choice ? row.text(row.current)
    : rowState.inherited ? `${rowState.text} · ${String(rowState.source).toUpperCase()}` : rowState.text;
  item.appendChild(screenNode('span', 'es-screen-row-label', label));
  const value = screenNode('span', rowState?.inherited ? 'es-screen-row-value inherited' : 'es-screen-row-value');
  const adjustable = choice ? row.choices.length > 1 : settingChoices(definition, level, screen.context) !== null;
  const step = (delta, symbol, label) => {
    const button = screenNode('button', 'es-screen-step', symbol);
    button.type = 'button';
    button.tabIndex = -1;
    button.dataset.delta = String(delta);
    button.setAttribute('aria-label', label);
    button.addEventListener('click', (event) => {
      event?.stopPropagation?.();
      screen.row = index;
      if (choice) stepChoiceRow(row, delta);
      else stepSetting(definition, level, screen.context, delta);
    });
    return button;
  };
  if (adjustable) value.appendChild(step(-1, '◀', 'Previous value'));
  value.appendChild(screenNode('span', 'es-screen-value-text', valueText));
  if (adjustable) value.appendChild(step(1, '▶', 'Next value'));
  // Extra actions of a choice row for the mouse (a collection's RENAME, ✕).
  for (const extra of (choice && row.buttons) || []) {
    const button = screenNode('button', 'es-screen-run es-screen-row-button', extra.label);
    button.type = 'button';
    button.tabIndex = -1;
    if (extra.ariaLabel) button.setAttribute('aria-label', extra.ariaLabel);
    button.addEventListener('click', (event) => {
      event?.stopPropagation?.();
      screen.row = index;
      extra.run();
    });
    value.appendChild(button);
  }
  item.appendChild(value);
  item.setAttribute('aria-label', `${label}: ${valueText}`);
  item.addEventListener('click', select);
  return item;
}

function settingSourceText(rowState) {
  if (!rowState.inherited && rowState.source !== 'default') return `Set here (${SETTINGS_LEVEL_NAMES[rowState.source] || 'GLOBAL'}).`;
  if (rowState.source === 'default') return 'Built-in default.';
  return `Inherited from ${SETTINGS_LEVEL_NAMES[rowState.source]}.`;
}

// A picture of what the setting's value looks like, or null.
function settingPreview(definition, value, context, level) {
  if (definition.key === 'player.shader') {
    return {
      src: `img/shaders/${String(value).replace(/\.glslp$/, '')}.webp`,
      note: 'Drawn by EmulatorJS 4.2.3 at 3× the game\'s size; scanlines look a little different at other sizes.',
      className: 'is-shader',
    };
  }
  return null;
}

function renderSettingsDetail(row, screen, { levels = true } = {}) {
  const detail = screenNode('div', 'es-screen-detail');
  detail.setAttribute('aria-live', 'polite');
  if (!row) {
    detail.appendChild(screenNode('p', 'es-screen-help', 'Nothing to change here at this level.'));
    return detail;
  }
  if (row.type === 'action' || row.type === 'choice') {
    detail.appendChild(screenNode('h3', 'es-screen-detail-title', row.title || row.label));
    // An action row may show a path above its help, colour the help
    // (is-ok, is-warn, is-hint) and add a problem below it.
    if (row.path) detail.appendChild(screenNode('p', 'es-screen-path', row.path));
    // `facts` ([name, text] pairs) and a coloured `note` go before the help.
    if (row.facts) {
      const facts = screenNode('dl', 'es-screen-facts');
      for (const [name, text] of row.facts) {
        facts.appendChild(screenNode('dt', '', name));
        facts.appendChild(screenNode('dd', '', text));
      }
      detail.appendChild(facts);
    }
    if (row.content) detail.appendChild(row.content());
    if (row.note) detail.appendChild(screenNode('p', `es-screen-note is-${row.note.tone}`, row.note.text));
    if (row.help) detail.appendChild(screenNode('p', row.tone ? `es-screen-note is-${row.tone}` : 'es-screen-help', row.help));
    if (row.error) detail.appendChild(screenNode('p', 'es-screen-warning is-warn', `⚠ ${row.error}`));
  } else {
    const { definition } = row;
    const rowState = settingRowState(definition, row.level || screen.level, screen.context);
    detail.appendChild(screenNode('h3', 'es-screen-detail-title', definition.label.toUpperCase()));
    const network = definition.key === 'server.lan';
    if (network) lanAddressNodes().forEach((node) => detail.appendChild(node));
    detail.appendChild(screenNode('p', 'es-screen-help', definition.help));
    if (network) lanNoteNodes().forEach((node) => detail.appendChild(node));
    detail.appendChild(screenNode('p', 'es-screen-source', isDevicePage()
      ? deviceSettingSourceText(definition, settingsScope(row.level || screen.level, screen.context))
      : settingSourceText(rowState)));
    // Status colours (Phase 7.7c): is-ok, is-warn, is-error, is-hint.
    const note = (text, tone = null) => screenNode('p', tone ? `es-screen-note is-${tone}` : 'es-screen-note', text);
    if (definition.type === 'version') {
      const version = rowState.value || state.runtime.reference;
      detail.appendChild(note(versionHint(version), version === state.runtime.reference ? 'ok' : 'warn'));
    }
    if (definition.key === 'emulatorjs.threads' && screen.context?.systemId) {
      const level = row.level || screen.level;
      const broken = threadsBrokenCore(screen.context.systemId, level === 'game' ? screen.context.romPath : null);
      if (broken) detail.appendChild(note(`The threaded build of ${broken.toUpperCase()} stops after a few frames in EmulatorJS ${state.runtime.reference || LobbyEmulatorJsRuntime.REFERENCE_VERSION}, so ON is ignored here. Do not turn Threads on in EmulatorJS's own menu for it either.`, 'warn'));
    }
    if (definition.type === 'core') {
      const level = row.level || screen.level;
      detail.appendChild(note(coreHint(screen.context, level), coreHintTone(screen.context, level)));
    }
    const preview = settingPreview(definition, rowState.value, screen.context, row.level || screen.level);
    if (preview) {
      const figure = screenNode('figure', `es-screen-preview${preview.className ? ` ${preview.className}` : ''}`);
      if (preview.src) {
        const image = screenNode('img');
        image.alt = '';
        image.src = preview.src;
        figure.appendChild(image);
      }
      if (preview.note) figure.appendChild(screenNode('figcaption', preview.tone ? `es-screen-note is-${preview.tone}` : 'es-screen-note', preview.note));
      if (preview.hint) figure.appendChild(screenNode('figcaption', 'es-screen-note is-hint', preview.hint));
      detail.appendChild(figure);
    }
  }
  if (state.settings.readError) detail.appendChild(screenNode('p', 'es-screen-warning is-error', `⚠ ${state.settings.readError}`));
  else if (state.settings.issues.length > 0) {
    detail.appendChild(screenNode('p', 'es-screen-warning is-warn', '⚠ Some lines in settings/lobby240p.conf are ignored — see LIBRARY HEALTH.'));
  }
  detail.appendChild(screenNode('p', 'es-screen-keys', settingsKeysText(row, { levels })));
  return detail;
}

function renderSettingsReport(screen, section) {
  const report = screenNode('div', 'es-screen-report');
  report.id = 'es-screen-report';
  report.setAttribute('role', 'region');
  if (section.id === 'statistics') {
    report.setAttribute('aria-label', 'Statistics');
    const { stats } = screen;
    if (stats.report) report.appendChild(renderStatistics(stats.report));
    else if (stats.failed) report.appendChild(screenNode('p', 'es-screen-help', 'STATISTICS could not be built. Check the server, then open this section again.'));
    else report.appendChild(screenNode('p', 'es-screen-help', 'Counting the plays…'));
    return report;
  }
  report.setAttribute('aria-label', 'Library health report');
  const { health } = screen;
  if (health.report) {
    report.appendChild(renderLibraryHealth(health.report));
  } else if (health.failed) {
    report.appendChild(screenNode('p', 'es-screen-help', 'LIBRARY HEALTH could not be built. Check the server, then open this section again.'));
  } else {
    const [done, total] = health.progress || [0, 0];
    report.appendChild(screenNode('p', 'es-screen-help', `Checking the shelves… ${done}/${total}`));
  }
  return report;
}

// A report drawn again (a download or an install goes on meanwhile) stays
// where it was scrolled to.
function renderSettingsScreen() {
  const screen = state.settingsScreen;
  if (!screen) return;
  const section = currentSettingsSection();
  if (section && section.id !== screen.section) {
    screen.section = section.id;
    screen.row = 0;
  }
  const reportShown = section?.report ? section.id : null;
  const previousScroll = reportShown && screen.reportShown === reportShown
    ? document.getElementById('es-screen-report')?.scrollTop : null;
  screen.reportShown = reportShown;

  const head = screenNode('div', 'es-screen-head');
  head.appendChild(screenNode('h2', 'es-screen-title', settingsTitleText()));
  head.appendChild(renderSettingsLevels(screen));

  const body = screenNode('div', 'es-screen-body');
  body.appendChild(renderSettingsSections(screen, section));
  if (section?.report) {
    body.classList.add('is-report');
    if (section.id === 'statistics') {
      if (!screen.stats.report && !screen.stats.loading && !screen.stats.failed) {
        screen.stats.loading = true;
        Promise.resolve().then(() => loadSettingsStatistics(screen));
      }
    } else if (!screen.health.report && !screen.health.progress && !screen.health.failed) {
      screen.health.progress = [0, 0];
      Promise.resolve().then(() => loadSettingsHealth(screen));
    }
    body.appendChild(renderSettingsReport(screen, section));
  } else {
    const rows = currentSettingsRows();
    screen.row = Math.max(0, Math.min(screen.row, rows.length - 1));
    const list = screenNode('ul', 'es-screen-rows');
    list.setAttribute('role', 'listbox');
    list.setAttribute('aria-label', section ? section.label : 'Settings');
    const banner = section?.banner?.(screen.level, screen.context) || (isDevicePage() ? deviceSettingsBanner() : null);
    if (banner) {
      const line = screenNode('li', 'es-screen-banner');
      line.setAttribute('role', 'presentation');
      line.appendChild(screenNode('span', 'es-screen-banner-title', banner.title));
      line.appendChild(screenNode('span', 'es-screen-banner-text', banner.text));
      list.appendChild(line);
    }
    rows.forEach((row, index) => list.appendChild(renderSettingsRow(row, index, screen, renderSettingsScreen)));
    body.appendChild(list);
    body.appendChild(renderSettingsDetail(rows[screen.row] || null, screen));
  }

  el.screen.setAttribute('role', 'dialog');
  el.screen.setAttribute('aria-label', 'Settings');
  el.screen.replaceChildren(head, body);
  if (previousScroll !== null && previousScroll !== undefined) {
    const report = document.getElementById('es-screen-report');
    if (report) report.scrollTop = previousScroll;
  }
  // The sections may not all fit a low window either.
  el.screen.querySelector?.('.es-screen-section.active')?.scrollIntoView?.({ block: 'nearest' });
  el.screen.querySelector?.('.es-screen-row.active')?.scrollIntoView?.({ block: 'nearest' });
}
