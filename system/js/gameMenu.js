// The GAME MENU (a screen: see screenHost.js) for the selected game. It
// covers the right column like SETTINGS. The header shows the game's box
// art, name, Favorite star and system · year · genre; four sections follow:
//
//   SAVES          save cards: start from one, delete one (twice)
//   GAME SETTINGS  every setting a single game can have, as in SETTINGS at
//                  the THIS GAME level, and RESET THIS GAME
//   GAME INFO      play time, the ROM file, what runs it, the frame
//   LIST           the sort and the card's filters (listView.js); O opens
//                  the menu here. Without a selected game (a filter left
//                  nothing) the menu has only this section.
//
//   ↑ ↓ ← → / D-pad   card or row; ← → change a setting
//   Enter / A         start from the save, change the value, run the row
//   Del / X (twice)   delete the save
//   PgUp PgDn / L1 R1 section
//   F / Y             Favorite
//   Esc / B, G        close

const GAME_MENU_SECTIONS = Object.freeze([
  { id: 'saves', label: 'SAVES' },
  { id: 'settings', label: 'GAME SETTINGS' },
  { id: 'info', label: 'GAME INFO' },
  { id: 'list', label: 'LIST' },
].map(Object.freeze));

function gameMenuSections(menu) {
  return menu.game ? GAME_MENU_SECTIONS : GAME_MENU_SECTIONS.filter((section) => section.id === 'list');
}
const GAME_MENU_SAVE_COLUMNS = 2;

function gameMenuSettingsRows(menu) {
  const rows = LobbySettingsSchema.DEFINITIONS
    .filter((definition) => definition.levels.includes('game'))
    .map((definition) => ({ type: 'setting', definition }));
  return [...rows, settingsResetRow('game')];
}

// LIST: the global sort, then the card's filters and CLEAR FILTERS.
function gameMenuListRows() {
  const filters = listFilters();
  return [
    { type: 'setting', definition: LobbySettingsSchema.getDefinition('list.sort'), level: 'global' },
    ...LIST_FILTERS.map((filter) => ({
      type: 'choice',
      label: filter.label,
      help: `${filter.help} Filters stay on this card until you clear them or close Lobby240p.`,
      choices: filterChoices(filter),
      current: filters[filter.id] ?? (filter.boolean ? false : null),
      text: (value) => filterValueText(filter, value),
      set: (value) => setListFilter(filter.id, value),
    })),
    {
      type: 'action',
      label: 'CLEAR FILTERS',
      value: activeFilterCount(filters) ? `${activeFilterCount(filters)} ON` : 'NONE',
      help: 'Removes every filter of this card.',
      run: clearListFilters,
    },
  ];
}

function gameMenuRows(menu) {
  return menu.section === 'list' ? gameMenuListRows() : gameMenuSettingsRows(menu);
}

// The menu follows the selected game when the list changes under it (a
// filter or the sort); without one only LIST remains.
function syncGameMenuGame() {
  const menu = state.gameMenu;
  if (!menu || !isScreenOpen('game-menu') || menu.game === state.activeGame) return;
  const game = state.activeGame?.romPath ? state.activeGame : null;
  menu.game = game;
  menu.systemId = activeGameSystemId(game);
  menu.context = settingsScreenContext();
  if (!game) menu.section = 'list';
  menu.save = 0;
  menu.confirmDelete = null;
  if (game) reloadSaveStates().then(() => renderGameMenu());
}

// G: opens the menu for the selected game, or closes it. O (section 'list')
// opens it on LIST, or closes it when LIST is shown.
async function toggleGameMenu(section = null) {
  if (isScreenOpen('game-menu')) {
    if (section && state.gameMenu.section !== section) selectGameMenuSection(section);
    else closeScreen();
    return;
  }
  if (state.systems.length === 0) return;
  const game = state.activeGame?.romPath ? state.activeGame : null;
  const systemId = activeGameSystemId(game);
  const context = settingsScreenContext();
  if (game && (!systemId || !context.gamePath)) return;
  const menu = {
    level: 'game',
    context,
    game,
    systemId,
    section: !game ? 'list'
      : section || (newestCompatibleSave() || state.saves.states.length ? 'saves' : 'settings'),
    row: 0,
    save: 0,
    confirmReset: null,
    confirmDelete: null,
  };
  state.gameMenu = menu;
  openScreen({
    id: 'game-menu',
    commands: {
      up: () => gameMenuMove(-1, 'vertical'),
      down: () => gameMenuMove(1, 'vertical'),
      left: () => gameMenuMove(-1, 'horizontal'),
      right: () => gameMenuMove(1, 'horizontal'),
      primary: activateGameMenu,
      back: closeScreen,
      select: closeScreen,
      previousSection: () => stepGameMenuSection(-1),
      nextSection: () => stepGameMenuSection(1),
      favorite: toggleGameMenuFavorite,
      delete: () => gameMenuDelete(),
    },
    keys: {
      g: closeScreen,
      o: () => toggleGameMenu('list'),
      f: toggleGameMenuFavorite,
    },
    refresh: renderGameMenu,
    onClose: () => {
      state.gameMenu = null;
    },
  });
  renderGameMenu();
  if (game && await reloadSaveStates() && state.gameMenu === menu) renderGameMenu();
}

function selectGameMenuSection(id) {
  const menu = state.gameMenu;
  if (!menu || menu.section === id) return;
  menu.section = id;
  menu.row = 0;
  menu.confirmDelete = null;
  renderGameMenu();
}

function stepGameMenuSection(delta) {
  const sections = gameMenuSections(state.gameMenu);
  const index = sections.findIndex((section) => section.id === state.gameMenu.section);
  const count = sections.length;
  selectGameMenuSection(sections[(index + delta + count) % count].id);
}

// ◀ ▶ on a filter row: the next value, wrapping.
function stepChoiceRow(row, delta) {
  const index = Math.max(0, row.choices.findIndex((value) => value === row.current));
  row.set(row.choices[(index + delta + row.choices.length) % row.choices.length]);
}

function gameMenuMove(delta, axis) {
  const menu = state.gameMenu;
  if (menu.section === 'saves') {
    moveSaveSelection(menu, axis === 'vertical' ? delta * GAME_MENU_SAVE_COLUMNS : delta, renderGameMenu);
    return;
  }
  if (menu.section === 'info') {
    if (axis === 'vertical') document.getElementById('es-screen-report')?.scrollBy?.({ top: delta * 80, behavior: 'smooth' });
    return;
  }
  const rows = gameMenuRows(menu);
  if (axis === 'horizontal') {
    const row = rows[menu.row];
    if (row?.type === 'setting') stepSetting(row.definition, row.level || 'game', menu.context, delta);
    else if (row?.type === 'choice') stepChoiceRow(row, delta);
    return;
  }
  const next = Math.max(0, Math.min(rows.length - 1, menu.row + delta));
  if (next === menu.row) return;
  menu.row = next;
  renderGameMenu();
}

function activateGameMenu() {
  const menu = state.gameMenu;
  if (menu.section === 'saves') {
    startSelectedSave(menu);
    return;
  }
  if (menu.section !== 'settings' && menu.section !== 'list') return;
  const row = gameMenuRows(menu)[menu.row];
  if (row?.type === 'action') row.run();
  else if (row?.type === 'setting') stepSetting(row.definition, row.level || 'game', menu.context, 1);
  else if (row?.type === 'choice') stepChoiceRow(row, 1);
}

function gameMenuDelete() {
  const menu = state.gameMenu;
  if (menu?.section === 'saves') deleteSelectedSave(menu, renderGameMenu);
}

function toggleGameMenuFavorite() {
  if (!state.gameMenu?.game) return;
  toggleActiveFavorite();
  renderGameMenu();
}

function gameMenuIsFavorite(menu) {
  try {
    return LobbyLibraryState.isFavorite(menu.systemId, menu.game.romPath);
  } catch (error) {
    return false;
  }
}

// ---------- GAME INFO ----------

function formatPlayTime(seconds) {
  const minutes = Math.round((seconds || 0) / 60);
  if (minutes < 60) return `${minutes} MIN`;
  return `${Math.floor(minutes / 60)} H ${minutes % 60} MIN`;
}

function gameMenuFrameText(menu) {
  const { systemId, game } = menu;
  const frame = effectiveSetting('player.frame', systemId, game.romPath);
  const label = getSystemInfo(systemId).label;
  if (frame === 'console') {
    const installed = installedConsoleFrame(systemId, game.romPath);
    if (installed) {
      const choice = effectiveSetting('player.consoleTv', systemId, game.romPath);
      const tv = installed.tvFrame ? `, ${LobbySettingsSchema.getDefinition('player.consoleTv').labels[choice] || 'SHARED TV'}` : '';
      return `CONSOLE + TV (${label} picture${tv})`;
    }
    return `CONSOLE + TV: NO PICTURE, SO THE ${consoleFallbackFrame(systemId) === 'arcade' ? 'ARCADE CABINET' : 'CRT TV'}`;
  }
  return { 'crt-tv': 'CRT TV', arcade: 'ARCADE CABINET', none: 'NONE' }[frame] || String(frame).toUpperCase();
}

function renderGameInfo(menu) {
  const report = screenNode('div', 'es-screen-report es-game-info');
  report.id = 'es-screen-report';
  const root = screenNode('div', 'es-diagnostics');
  const { systemId, game } = menu;
  let record = null;
  try {
    record = LobbyLibraryState.load()?.games?.[LobbyLibraryState.createGameKey?.(systemId, game.romPath) || JSON.stringify([systemId, game.romPath])] || null;
  } catch (error) {
    record = null;
  }
  appendDiagnosticSection(root, 'PLAY TIME', record?.playCount > 0 ? [
    `${formatPlayTime(record.playTime)} · PLAYED ${countOf(record.playCount, 'TIME')}`,
    `LAST PLAYED ${LobbySavesClient.formatSaveTime(record.lastPlayed)}`,
  ] : ['NEVER PLAYED']);
  appendDiagnosticSection(root, 'FILE', [game.romPath]);
  const info = getSystemInfo(systemId);
  const runtime = info.core ? resolveLaunchRuntime(systemId, info.core, game.romPath) : null;
  const core = runtime && state.runtime.loaded ? emulatorCoreFor(runtime.version, info.core) : null;
  const bios = !info.bios
    ? 'BIOS NOT NEEDED'
    : state.biosSystemId === systemId && state.biosStatus === 'present'
      ? `BIOS ${state.biosFileName || info.bios.file}`
      : `BIOS ${info.bios.file}: ${state.biosStatus === 'checking' ? 'CHECKING' : 'MISSING'}`;
  appendDiagnosticSection(root, 'EMULATION', runtime ? [
    `CORE ${core || info.core} · EMULATORJS ${runtime.version} (${runtime.runtime === 'local' ? 'INSTALLED RUNTIME' : 'CDN'})`,
    bios,
  ] : ['NO EMULATORJS CORE FOR THIS SYSTEM']);
  appendDiagnosticSection(root, 'FRAME', [gameMenuFrameText(menu)]);
  report.appendChild(root);
  return report;
}

// ---------- rendering ----------

function renderGameMenuHead(menu) {
  const head = screenNode('div', 'es-screen-head es-game-menu-head');
  if (!menu.game) {
    // No selected game: the card and its list.
    const titles = screenNode('div', 'es-game-menu-titles');
    titles.appendChild(screenNode('h2', 'es-screen-title es-game-menu-title', getSystemInfo(currentCardId()).label.toUpperCase()));
    titles.appendChild(screenNode('p', 'es-game-menu-facts', el.sidebarTitle.textContent));
    head.appendChild(titles);
    const tag = screenNode('div', 'es-screen-levels');
    tag.appendChild(screenNode('span', 'es-screen-level active', 'LIST'));
    tag.appendChild(screenNode('span', 'es-screen-key', currentInputDevice() === 'gamepad' ? 'B CLOSE' : 'O / ESC CLOSE'));
    head.appendChild(tag);
    return head;
  }
  const cover = artworkCandidates(menu.game)[0];
  if (cover) {
    const image = screenNode('img', 'es-game-menu-cover');
    image.alt = '';
    image.src = encodeUrlPath(cover);
    head.appendChild(image);
  }
  const titles = screenNode('div', 'es-game-menu-titles');
  const title = screenNode('h2', 'es-screen-title es-game-menu-title', menu.game.name);
  const favorite = gameMenuIsFavorite(menu);
  const star = screenNode('button', `es-game-menu-star${favorite ? ' on' : ''}`, favorite ? '★' : '☆');
  star.type = 'button';
  star.tabIndex = -1;
  star.setAttribute('aria-pressed', favorite ? 'true' : 'false');
  star.setAttribute('aria-label', favorite ? 'Remove from favorites' : 'Add to favorites');
  star.addEventListener('click', toggleGameMenuFavorite);
  title.appendChild(star);
  titles.appendChild(title);
  const year = formatYear(menu.game.releaseDate);
  const facts = [getSystemInfo(menu.systemId).label, year === '—' ? null : year, menu.game.genre || null].filter(Boolean);
  titles.appendChild(screenNode('p', 'es-game-menu-facts', facts.join(' · ').toUpperCase()));
  head.appendChild(titles);
  const tag = screenNode('div', 'es-screen-levels');
  tag.appendChild(screenNode('span', 'es-screen-level active', 'GAME MENU'));
  tag.appendChild(screenNode('span', 'es-screen-key', currentInputDevice() === 'gamepad' ? 'B CLOSE' : 'G / ESC CLOSE'));
  head.appendChild(tag);
  return head;
}

function renderGameMenuSections(menu) {
  const list = screenNode('ul', 'es-screen-sections');
  list.setAttribute('role', 'listbox');
  list.setAttribute('aria-label', 'Sections');
  for (const section of gameMenuSections(menu)) {
    const item = screenNode('li', 'es-screen-section');
    item.dataset.section = section.id;
    item.setAttribute('role', 'option');
    const active = section.id === menu.section;
    item.setAttribute('aria-selected', active ? 'true' : 'false');
    item.classList.toggle('active', active);
    item.appendChild(screenNode('span', '', section.label));
    if (section.id === 'saves') item.appendChild(screenNode('span', 'es-screen-count', String(state.saves.states.length)));
    if (section.id === 'settings') item.appendChild(screenNode('span', 'es-screen-count', String(gameMenuSettingsRows(menu).length)));
    if (section.id === 'list' && activeFilterCount()) item.appendChild(screenNode('span', 'es-screen-count', String(activeFilterCount())));
    item.addEventListener('click', () => selectGameMenuSection(section.id));
    list.appendChild(item);
  }
  return list;
}

function renderGameMenuSaves(menu) {
  const area = screenNode('div', 'es-screen-report es-game-menu-saves');
  area.id = 'es-screen-report';
  if (state.saves.states.length === 0) {
    area.appendChild(screenNode('p', 'es-screen-help', 'No saves yet. Save in the game with Save State, SAVE & EXIT or the autosave on exit; they appear here, and CONTINUE appears on the game panel.'));
    return area;
  }
  menu.save = Math.max(0, Math.min(menu.save, state.saves.states.length - 1));
  area.appendChild(renderSaveCards(menu, renderGameMenu, { columns: GAME_MENU_SAVE_COLUMNS }));
  area.appendChild(screenNode('p', 'es-screen-keys', saveKeysText()));
  return area;
}

function renderGameMenu() {
  const menu = state.gameMenu;
  if (!menu || !isScreenOpen('game-menu')) return;
  const body = screenNode('div', 'es-screen-body');
  body.appendChild(renderGameMenuSections(menu));
  if (menu.section === 'settings' || menu.section === 'list') {
    const rows = gameMenuRows(menu);
    menu.row = Math.max(0, Math.min(menu.row, rows.length - 1));
    const list = screenNode('ul', 'es-screen-rows');
    list.setAttribute('role', 'listbox');
    list.setAttribute('aria-label', menu.section === 'list' ? 'List' : 'Game settings');
    rows.forEach((row, index) => list.appendChild(renderSettingsRow(row, index, menu, renderGameMenu)));
    body.appendChild(list);
    body.appendChild(renderSettingsDetail(rows[menu.row] || null, menu, { levels: false }));
  } else {
    body.classList.add('is-report');
    body.appendChild(menu.section === 'saves' ? renderGameMenuSaves(menu) : renderGameInfo(menu));
  }
  el.screen.setAttribute('role', 'dialog');
  el.screen.setAttribute('aria-label', menu.game ? `Game menu: ${menu.game.name}` : 'List');
  el.screen.replaceChildren(renderGameMenuHead(menu), body);
}
