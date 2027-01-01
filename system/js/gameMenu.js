// The GAME MENU (a screen: see screenHost.js) for the selected game. It
// covers the right column like SETTINGS. The header shows the game's box
// art, name, Favorite star and system · year · genre; the sections follow:
//
//   SAVES          save cards: start from one, delete one (twice)
//   IN-GAME SAVES  the copies of what the game saves itself: go back to an
//                  older one (twice)
//   VERSIONS       with 1G1R grouping and more than one version: which
//                  version the row shows (and PLAY starts) this session
//   GAME SETTINGS  every setting a single game can have, as in SETTINGS at
//                  the THIS GAME level, and RESET THIS GAME
//   GAME INFO      play time, the ROM file, what runs it
//   COLLECTIONS    the custom collections: the game IN or OUT of each,
//                  NEW COLLECTION; N / R2 renames, Del / X twice deletes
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
  { id: 'ingame', label: 'IN-GAME SAVES' },
  { id: 'versions', label: 'VERSIONS' },
  { id: 'settings', label: 'GAME SETTINGS' },
  { id: 'info', label: 'GAME INFO' },
  { id: 'collections', label: 'COLLECTIONS' },
  { id: 'list', label: 'LIST' },
].map(Object.freeze));

function gameMenuSections(menu) {
  if (!menu.game) return GAME_MENU_SECTIONS.filter((section) => section.id === 'list');
  const grouped = versionsOf(menu.game).length > 1;
  return GAME_MENU_SECTIONS.filter((section) => (section.id !== 'versions' || grouped) && (section.id !== 'collections' || isOwnersPage()));
}

// VERSIONS: every version of the game's group by file name; Enter shows it.
function gameMenuVersionRows(menu) {
  return versionsOf(menu.game).map((game) => {
    const info = versionInfo(game);
    const shown = game === menu.game;
    return {
      type: 'action',
      label: info.fileName.toUpperCase(),
      value: shown ? 'SHOWN' : 'CHOOSE',
      help: `${game.name}. ${shown
        ? 'The row shows this version and PLAY starts it.'
        : 'Shows this version in the list for this session (the version you play last is shown from then on).'} Favorites, play history and saves belong to each version.`,
      run: () => { if (!shown) chooseVersion(game); },
    };
  });
}
const GAME_MENU_SAVE_COLUMNS = 2;
// The sections made of rows with a detail panel beside them.
const GAME_MENU_ROW_SECTIONS = Object.freeze(['ingame', 'settings', 'versions', 'collections', 'list']);

// IN-GAME SAVES: the copies in saves/ (batterySaves.js), the one the game
// starts with first. Choosing another needs a second press.
function gameMenuBatteryRows(menu) {
  const copies = state.saves.battery || [];
  if (copies.length === 0) {
    return [{
      type: 'action',
      label: 'NO IN-GAME SAVES YET',
      value: '—',
      help: 'What the game saves by itself (its own save menu, arcade high scores) is copied here each time you play.',
      run: () => {},
    }];
  }
  // Moving to another row takes the first press back.
  if (menu.confirmBattery !== copies[menu.row]?.id) menu.confirmBattery = null;
  return copies.map((copy, index) => {
    const time = LobbySavesClient.formatSaveTime(copy.savedAt);
    const inUse = index === 0;
    return {
      type: 'action',
      label: time,
      value: inUse ? '✓ IN USE' : menu.confirmBattery === copy.id ? 'PRESS AGAIN' : 'USE THIS',
      className: inUse ? 'is-in-use' : '',
      help: inUse
        ? 'The game starts with this one.'
        : `What the game itself had saved on ${time}. Choose it twice to go back to it: the game starts with it the next time. The one in use now is not lost, it stays in this list. Then start with PLAY: CONTINUE and the save states bring back the in-game save of their own time.`,
      run: () => { if (!inUse) useOlderBattery(menu, copy); },
    };
  });
}

async function useOlderBattery(menu, copy) {
  // The running game would write its own save over the choice.
  if (state.playerOpen) {
    showStatus('CLOSE THE GAME FIRST.', { scope: 'saves', transient: true });
    return;
  }
  if (menu.confirmBattery !== copy.id) {
    menu.confirmBattery = copy.id;
    renderGameMenu();
    return;
  }
  menu.confirmBattery = null;
  const saveGame = state.saves.game;
  try {
    const { battery } = await savesClient.useBattery(saveGame, copy.id);
    if (!sameSaveGame(state.saves.game, saveGame)) return;
    state.saves.battery = battery;
    if (state.gameMenu === menu && menu.section === 'ingame') menu.row = 0;
    showStatus(`THE GAME NOW STARTS WITH ITS SAVE OF ${LobbySavesClient.formatSaveTime(copy.savedAt)}.`, { scope: 'saves', transient: true });
  } catch (error) {
    console.error('Using an older in-game save failed:', error);
    showStatus('THE OLDER SAVE COULD NOT BE USED.', { scope: 'saves' });
  }
  refreshActiveScreen();
}

function gameMenuSettingsRows(menu) {
  const rows = LobbySettingsSchema.DEFINITIONS
    .filter((definition) => definition.levels.includes('game') && !definition.inPlayer && (isOwnersPage() || isDeviceSetting(definition.key)))
    .map((definition) => ({ type: 'setting', definition }));
  return [...rows, settingsResetRow('game')];
}

// LIST: the global sort, then the card's filters and CLEAR FILTERS.
function gameMenuListRows() {
  const filters = listFilters();
  return [
    { type: 'setting', definition: LobbySettingsSchema.getDefinition('list.sort'), level: 'global' },
    { type: 'setting', definition: LobbySettingsSchema.getDefinition('list.view'), level: 'global' },
    { type: 'setting', definition: LobbySettingsSchema.getDefinition('library.group'), level: 'global' },
    { type: 'setting', definition: LobbySettingsSchema.getDefinition('library.region'), level: 'global' },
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

// COLLECTIONS: a row per custom collection (the game IN or OUT; RENAME and ✕
// for the mouse), then NEW COLLECTION.
function gameMenuCollectionRows(menu) {
  const store = state.customCollections;
  if (store.readError) {
    return [{
      type: 'action',
      label: 'COLLECTIONS UNAVAILABLE',
      value: '—',
      help: `${store.readError}. Nothing is changed until settings/collections.json is fixed or removed; LIBRARY HEALTH reports it.`,
      run: () => {},
    }];
  }
  const rows = store.doc.collections.map((collection) => {
    const confirming = menu.confirmCollection === collection.id;
    return {
      type: 'choice',
      collectionId: collection.id,
      label: confirming ? `${collection.name}: PRESS AGAIN TO DELETE` : collection.name,
      help: `Puts this game in ${collection.name} or takes it out. Renaming or deleting a collection never touches its games.`,
      choices: [false, true],
      current: LobbyCustomCollections.hasGame(collection, menu.game.systemId, menu.game.romPath),
      text: (value) => (value ? 'IN' : 'OUT'),
      set: (value) => {
        menu.confirmCollection = null;
        setCustomCollectionMember(collection.id, menu.game, value);
        renderGameMenu();
      },
      buttons: [
        { label: 'RENAME', run: () => renameCollectionEntry(collection.id) },
        { label: '✕', ariaLabel: `Delete ${collection.name}`, run: () => gameMenuDeleteCollection(collection.id) },
      ],
      keysText: (gamepad) => (gamepad
        ? '◀ ▶ A IN / OUT · R2 RENAME · X DELETE (TWICE) · B CLOSE'
        : '← → ENTER IN / OUT · N RENAME · DEL DELETE (TWICE) · ESC CLOSE'),
    };
  });
  rows.push({
    type: 'action',
    label: 'NEW COLLECTION',
    value: 'ENTER',
    help: 'Names a new collection (type it, or use the on-screen keyboard) and puts this game in it. Each collection is a card in the system carousel.',
    run: newCollectionEntry,
  });
  return rows;
}

function gameMenuRows(menu) {
  if (menu.section === 'ingame') return gameMenuBatteryRows(menu);
  if (menu.section === 'list') return gameMenuListRows();
  if (menu.section === 'collections') return gameMenuCollectionRows(menu);
  if (menu.section === 'versions') return gameMenuVersionRows(menu);
  return gameMenuSettingsRows(menu);
}

// A name typed with the on-screen keyboard, which takes the menu's place;
// the menu comes back on COLLECTIONS afterwards, on `row` when given.
function gameMenuNameEntry({ title, text = '', apply }) {
  let row = state.gameMenu.row;
  closeScreen();
  openNameKeyboard({
    title,
    text,
    maxLength: LobbyCustomCollections.MAX_NAME_LENGTH,
    onDone: (name) => {
      const result = apply(name);
      if (result === false) return false;
      if (Number.isInteger(result)) row = result;
      afterCustomCollectionsChanged();
      return true;
    },
    onClose: async () => {
      await toggleGameMenu('collections');
      if (!state.gameMenu) return;
      state.gameMenu.row = row;
      renderGameMenu();
    },
  });
}

function newCollectionEntry() {
  const { game } = state.gameMenu;
  gameMenuNameEntry({
    title: 'NEW COLLECTION',
    apply: (name) => (createCustomCollection(name, game) ? state.customCollections.doc.collections.length - 1 : false),
  });
}

function renameCollectionEntry(id) {
  const collection = LobbyCustomCollections.findCollection(state.customCollections.doc, id);
  if (!collection) return;
  gameMenuNameEntry({ title: 'RENAME COLLECTION', text: collection.name, apply: (name) => renameCustomCollection(id, name) });
}

function selectedGameMenuCollection() {
  const menu = state.gameMenu;
  if (menu?.section !== 'collections') return null;
  return gameMenuCollectionRows(menu)[menu.row]?.collectionId || null;
}

// Del / X or ✕: the first press asks, the second deletes the collection (its
// games stay in the library). Deleting the card on show opens a system.
function gameMenuDeleteCollection(id) {
  const menu = state.gameMenu;
  if (menu.confirmCollection !== id) {
    menu.confirmCollection = id;
    renderGameMenu();
    return;
  }
  menu.confirmCollection = null;
  const shown = state.systems[state.currentIndex]?.id === `${CUSTOM_CARD_PREFIX}${id}`;
  deleteCustomCollection(id);
  if (shown) closeScreen();
  afterCustomCollectionsChanged();
  if (!shown) renderGameMenu();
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
    confirmBattery: null,
    confirmCollection: null,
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
      search: renameSelectedCollection,
    },
    keys: {
      g: closeScreen,
      o: () => toggleGameMenu('list'),
      f: toggleGameMenuFavorite,
      n: renameSelectedCollection,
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
  menu.confirmBattery = null;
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
  menu.confirmCollection = null;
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
  menu.confirmCollection = null;
  if (menu.section === 'saves') {
    startSelectedSave(menu);
    return;
  }
  if (!GAME_MENU_ROW_SECTIONS.includes(menu.section)) return;
  const row = gameMenuRows(menu)[menu.row];
  if (row?.type === 'action') row.run();
  else if (row?.type === 'setting') stepSetting(row.definition, row.level || 'game', menu.context, 1);
  else if (row?.type === 'choice') stepChoiceRow(row, 1);
}

function gameMenuDelete() {
  const menu = state.gameMenu;
  if (menu?.section === 'saves') deleteSelectedSave(menu, renderGameMenu);
  const collectionId = selectedGameMenuCollection();
  if (collectionId) gameMenuDeleteCollection(collectionId);
}

function renameSelectedCollection() {
  const collectionId = selectedGameMenuCollection();
  if (collectionId) renameCollectionEntry(collectionId);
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
  const launch = runtime ? launchCoreFor(systemId, game.romPath) : null;
  const core = launch?.core || launch?.param || null;
  const bios = !info.bios
    ? 'BIOS NOT NEEDED'
    : state.biosSystemId === systemId && state.biosStatus === 'present'
      ? `BIOS ${state.biosFileName || info.bios.file}${state.biosUrl?.startsWith('/api/bios/pack/') ? ' (ASSEMBLED FROM games/bios/)' : ''}`
      : `BIOS ${info.bios.file}: ${state.biosStatus === 'checking' ? 'CHECKING' : 'MISSING'}`;
  appendDiagnosticSection(root, 'EMULATION', runtime ? [
    `CORE ${core || info.core}${launch?.chosen ? ' (CHOSEN)' : ''} · EMULATORJS ${runtime.version} (${runtime.runtime === 'local' ? 'INSTALLED RUNTIME' : 'CDN'})`,
    bios,
  ] : ['NO EMULATORJS CORE FOR THIS SYSTEM']);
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
  const facts = [getSystemInfo(menu.systemId).label, year === '—' ? null : year, gameGenreText(menu.game)].filter(Boolean);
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
    if (section.id === 'ingame') item.appendChild(screenNode('span', 'es-screen-count', String((state.saves.battery || []).length)));
    if (section.id === 'settings') item.appendChild(screenNode('span', 'es-screen-count', String(gameMenuSettingsRows(menu).length)));
    if (section.id === 'versions') item.appendChild(screenNode('span', 'es-screen-count', String(versionsOf(menu.game).length)));
    if (section.id === 'list' && activeFilterCount()) item.appendChild(screenNode('span', 'es-screen-count', String(activeFilterCount())));
    if (section.id === 'collections' && menu.game) {
      const member = state.customCollections.doc.collections
        .filter((collection) => LobbyCustomCollections.hasGame(collection, menu.game.systemId, menu.game.romPath)).length;
      item.appendChild(screenNode('span', 'es-screen-count', String(member)));
    }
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
  // A section that went away (VERSIONS after grouping was turned off).
  const sections = gameMenuSections(menu);
  if (!sections.some((section) => section.id === menu.section)) {
    menu.section = sections[0].id;
    menu.row = 0;
  }
  const body = screenNode('div', 'es-screen-body');
  body.appendChild(renderGameMenuSections(menu));
  if (GAME_MENU_ROW_SECTIONS.includes(menu.section)) {
    const rows = gameMenuRows(menu);
    menu.row = Math.max(0, Math.min(menu.row, rows.length - 1));
    const list = screenNode('ul', 'es-screen-rows');
    list.setAttribute('role', 'listbox');
    list.setAttribute('aria-label', { list: 'List', ingame: 'In-game saves', collections: 'Collections', versions: 'Versions' }[menu.section] || 'Game settings');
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
