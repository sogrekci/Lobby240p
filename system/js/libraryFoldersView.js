// SETTINGS → LIBRARY FOLDERS (1.1): the library folder (a folder of games
// outside Lobby240p, such as a USB stick) and folders of single systems,
// whatever their names. A folder is chosen with a browser that works with
// the mouse, the keyboard or a gamepad alone: the server lists the places
// to start from and the folders inside a folder (/api/folders,
// folderBrowser.js), folder names only. Choosing one saves library.folder
// (at the global level, or at a system's level) and reads the library
// again. Lobby240p only reads the chosen folders.
//
// The section's own modes: list (what is chosen), browse (the folder
// browser), pick (which system a folder is) and edit (change or remove).
// BACK goes up a mode before it closes SETTINGS. THIS SYSTEM has the same
// modes for its own folder; another level starts at its list.
//
// SETTINGS → CHEATS (1.2) chooses its CHEATS FOLDER (cheats.folder) with the
// same browser; each of the two sections keeps its own state.

const LIBRARY_FOLDER_SETTING = 'library.folder';
const CHEATS_FOLDER_SETTING = 'cheats.folder';

// The state of LIBRARY FOLDERS ('folders') or CHEATS ('cheatFolders'); what
// the user does is always in the section shown.
function shownFoldersKey() {
  return state.settingsScreen?.section === 'cheats' ? 'cheatFolders' : 'folders';
}

function libraryFoldersView(key = shownFoldersKey()) {
  const screen = state.settingsScreen;
  if (!screen[key]) {
    screen[key] = { level: screen.level, mode: 'list', info: null, loading: false, failed: false, target: null, at: null, listing: null, error: null, busy: false, opening: 0, reading: 0 };
  }
  return screen[key];
}

function folderName(dir) {
  return String(dir).replace(/[\\/]+$/, '').split(/[\\/]/).pop() || dir;
}

function folderSystemLabel(id) {
  return getSystemInfo(id).label.toUpperCase();
}

// The places, what is chosen and the systems to choose from; read when the
// section is first shown and after every change (the server looks again).
async function loadLibraryFolders(view = libraryFoldersView()) {
  const screen = state.settingsScreen;
  const reading = ++view.reading; // an older answer may come after a newer one
  view.loading = true;
  try {
    const [info, cheats] = await Promise.all([
      fetch('/api/folders').then((response) => readJsonResponse(response, 'Library folders')),
      view === screen.cheatFolders ? readCheatsFolder() : null,
    ]);
    if (reading !== view.reading) return;
    if (!Array.isArray(info?.places) || !Array.isArray(info.systems) || !info.chosen?.systems) {
      throw new Error('Library folders: unexpected answer');
    }
    // What the section shows, the carousel behind it shows too, also when
    // SETTINGS was closed meanwhile.
    noticeChosenFolders(info.chosen);
    if (state.settingsScreen !== screen) return;
    view.info = info;
    view.cheats = cheats;
    view.failed = false;
    await loadSystemLabels([...info.systems, ...(cheats?.systems || []).map(({ id }) => id)]);
  } catch (error) {
    console.error('Library folders could not be read:', error);
    if (reading === view.reading) view.failed = true;
  } finally {
    if (reading === view.reading) view.loading = false;
    refreshSettingsScreen();
  }
}

// Opens a folder in the browser; `select` names the folder to put the
// selection on (the one just left with UP). Only the last one asked for is
// shown: folders answer in any order, and one left meanwhile not at all.
async function openLibraryFolder(dir, { select = null } = {}) {
  const view = libraryFoldersView();
  const screen = state.settingsScreen;
  const opening = ++view.opening;
  const left = () => state.settingsScreen !== screen || view.opening !== opening;
  view.error = null;
  try {
    const response = await fetch(`/api/folders?path=${encodeURIComponent(dir)}${view.target === 'cheats' ? '&for=cheats' : ''}`);
    const listing = await response.json().catch(() => ({}));
    if (left()) return;
    if (!response.ok) {
      view.error = listing.code === 'not-allowed'
        ? `${dir} may not be read. On a Mac, System Settings → Privacy & Security → Files and Folders can allow it.`
        : listing.code === 'no-answer' ? `${dir} does not answer: a network drive that is not connected?` : `${dir} is not there any more.`;
      return;
    }
    view.at = listing.path;
    view.listing = listing;
    const index = select ? listing.folders.indexOf(select) : -1;
    screen.row = index >= 0 ? index + 2 : 0;
  } catch (error) {
    console.error('Folder could not be read:', error);
    if (!left()) view.error = 'The folder could not be read. Check the server, then try again.';
  } finally {
    if (!left()) refreshSettingsScreen();
  }
}

function startLibraryFolderBrowser(target) {
  const view = libraryFoldersView();
  view.opening += 1;
  view.mode = 'browse';
  view.target = target;
  view.at = null;
  view.listing = null;
  view.error = null;
  state.settingsScreen.row = 0;
  renderSettingsScreen();
}

function setLibraryFoldersMode(mode, props = {}) {
  const view = libraryFoldersView();
  Object.assign(view, { mode, error: null, opening: view.opening + 1 }, props);
  state.settingsScreen.row = 0;
  renderSettingsScreen();
}

// BACK / B / Esc: up a folder, back to the places, back to the list.
// False when the list is shown (SETTINGS closes).
function libraryFoldersBack() {
  const view = state.settingsScreen?.[shownFoldersKey()];
  if (!view || view.mode === 'list') return false;
  view.opening += 1; // a folder still being opened is not shown any more
  if (view.mode === 'browse' && view.listing) {
    if (view.listing.parent) openLibraryFolder(view.listing.parent, { select: folderName(view.at) });
    else {
      const place = view.at;
      view.at = null;
      view.listing = null;
      view.error = null;
      const index = (view.info?.places || []).findIndex((entry) => entry.path === place);
      state.settingsScreen.row = Math.max(0, index);
      renderSettingsScreen();
    }
    return true;
  }
  if (view.mode === 'pick') {
    view.mode = 'browse';
    state.settingsScreen.row = 0;
    renderSettingsScreen();
    return true;
  }
  backToLibraryFolderList(view.target);
  return true;
}

// Back to the list, on the row of the folder that was being changed.
function backToLibraryFolderList(target = null) {
  setLibraryFoldersMode('list');
  state.settingsScreen.row = libraryFolderListRow(target);
  renderSettingsScreen();
}

// The list's row of a folder (the library folder's when it has none; THIS
// SYSTEM has one row).
function libraryFolderListRow(target) {
  if (target === 'installed') return 1; // below the CHEATS FOLDER
  if (target === 'cheats' || libraryFoldersView().level === 'system') return 0;
  const rows = libraryFolderListRows(libraryFoldersView());
  const label = target && target !== 'library' ? `${target.toUpperCase()} FOLDER` : 'LIBRARY FOLDER';
  const index = rows.findIndex((row) => row.label === label);
  return index >= 0 ? index : Math.max(0, rows.findIndex((row) => row.label === 'LIBRARY FOLDER'));
}

// Saves the folder (null removes it) and reads the library again, also when
// SETTINGS is closed meanwhile.
async function saveLibraryFolder(target, dir) {
  const screen = state.settingsScreen;
  const view = libraryFoldersView();
  const scope = target === 'library'
    ? { level: 'global', systemId: null, gamePath: null }
    : { level: 'system', systemId: target, gamePath: null };
  view.mode = 'list';
  view.opening += 1;
  view.busy = true;
  screen.row = 0;
  await saveSettingChange(scope, LIBRARY_FOLDER_SETTING, dir);
  // The games of a system may now come from another folder.
  for (const id of Object.keys(state.cache)) delete state.cache[id];
  await loadLibraryFolders(view);
  view.busy = false;
  if (state.settingsScreen === screen && currentSettingsSection()?.id === 'library-folders' && view.mode === 'list') {
    screen.row = libraryFolderListRow(target);
  }
  await init();
  refreshSettingsScreen();
}

// The state of the chosen CHEATS FOLDER (cheatLibrary.js), null for none.
async function readCheatsFolder() {
  const answer = await readJsonResponse(await fetch('/api/cheats'), 'Cheats folder');
  applyCheatInstall(answer);
  const { folder } = answer;
  if (folder === null) return null;
  if (!validChosenFolder(folder) || !Array.isArray(folder.systems)) throw new Error('Cheats folder: unexpected answer');
  return folder;
}

// Saves the CHEATS FOLDER (null removes it). The library stays as it is.
async function saveCheatsFolder(dir) {
  const view = libraryFoldersView('cheatFolders');
  setLibraryFoldersMode('list', { busy: true });
  await saveSettingChange({ level: 'global', systemId: null, gamePath: null }, CHEATS_FOLDER_SETTING, dir);
  await loadLibraryFolders(view);
  view.busy = false;
  refreshSettingsScreen();
}

// LOOK AGAIN in the section: the rows say what is there now, and the
// library behind SETTINGS is read again.
async function lookAgainFromSettings(view) {
  if (view.busy) return;
  view.busy = true;
  refreshSettingsScreen();
  await loadLibraryFolders(view);
  view.busy = false;
  refreshSettingsScreen();
  await lookAgain();
}

// ---------- describing folders ----------

// What is wrong with a chosen folder (libraryFolders.js), in short.
const FOLDER_ERROR_LABELS = Object.freeze({ missing: 'NOT CONNECTED', refused: 'NOT USED', unreadable: 'NOT READABLE' });

function folderState(folder) {
  if (!folder) return { value: 'NONE', tone: 'dim' };
  if (folder.available) return { value: folderName(folder.configured), tone: 'ok' };
  return { value: FOLDER_ERROR_LABELS[folder.error] || FOLDER_ERROR_LABELS.missing, tone: 'warn' };
}

// The folder is there, but its contents may not be listed.
function unreadableFolderText(dir) {
  return `${dir} is there, but may not be read. On a Mac, System Settings → Privacy & Security → Files and Folders can allow it; then LOOK AGAIN.`;
}

function refusedFolderText(dir) {
  return `${dir} is in Lobby240p's own folder or holds it, so it is not read: Lobby240p's settings and saves are never offered as games. Choose games/ or another folder.`;
}

function refusedCheatsFolderText(dir) {
  return `${dir} is Lobby240p's own folder, so no cheats are read from it. Choose another folder, or one in games/.`;
}

// What Lobby240p would find in the folder shown: { text, tone }.
function describeBrowsedFolder(listing, target) {
  const { about } = listing;
  const labels = (ids) => ids.map(folderSystemLabel).join(', ');
  if (about.lobby240p === 'own' && target === 'cheats') return { text: refusedCheatsFolderText(listing.path), tone: 'warn' };
  if (about.lobby240p === 'own') {
    return { text: 'This is Lobby240p\'s own folder: its settings and saves are never offered as games. Open games/ or choose another folder.', tone: 'warn' };
  }
  if (about.lobby240p === 'contains' && !holdsManySystems(target)) {
    return { text: 'Lobby240p is inside this folder, so it cannot be one system\'s folder. Open the folder of the games.', tone: 'warn' };
  }
  if (!keepsFolderName(listing.path)) {
    return { text: 'This folder\'s name ends with a space, which the settings file cannot keep. Rename it, or choose another folder.', tone: 'warn' };
  }
  if (target === 'cheats') {
    const inside = cheatsInFolderText(about.cheats);
    return inside ? { text: `${inside}.`, tone: 'ok' }
      : { text: 'No cheat files that Lobby240p knows here. They are in folders named as in RetroArch (Nintendo - Game Boy…), or .ini files of arcade games.', tone: 'hint' };
  }
  if (target === 'library') {
    if (about.systems.length) {
      const where = about.roms ? `In roms/${about.bios ? ', with bios/ beside it' : ''}` : 'Here';
      return { text: `${where}: ${about.systems.length} system ${about.systems.length === 1 ? 'folder' : 'folders'} (${labels(about.systems)}).`, tone: 'ok' };
    }
    if (listing.folders.length) {
      return { text: 'No folders named after a system (snes, megadrive…) here, so as the library folder it would show nothing. A folder of one system is chosen with ADD A FOLDER FOR ONE SYSTEM.', tone: 'hint' };
    }
    return { text: 'This folder is empty.', tone: 'hint' };
  }
  if (about.files) return { text: `${about.files} ${about.files === 1 ? 'file' : 'files'} directly in this folder.`, tone: 'ok' };
  return { text: 'No files directly in this folder; open a folder below.', tone: 'hint' };
}

// The library folder and the cheats folder may hold Lobby240p's own folder (a
// stick with both); a system's folder may not.
function holdsManySystems(target) {
  return target === 'library' || target === 'cheats';
}

// "Cheats for 18,558 console games and versions (13 systems) and 3,413 arcade
// games", or ''.
function cheatsInFolderText(found) {
  const number = (count) => count.toLocaleString('en-US');
  const systems = found?.systems || [];
  const games = systems.reduce((sum, { files }) => sum + files, 0);
  const parts = [];
  if (games) parts.push(`${number(games)} console games and versions (${systems.length === 1 ? folderSystemLabel(systems[0].id) : `${systems.length} systems`})`);
  if (found?.arcade) parts.push(`${number(found.arcade)} arcade games`);
  return parts.length ? `Cheats for ${parts.join(' and ')}` : '';
}

// A value in lobby240p.conf has no spaces at its end: such a path would name
// another folder.
function keepsFolderName(dir) {
  return dir.trim() === dir;
}

function libraryFolderUsable(listing, target) {
  const { lobby240p } = listing.about;
  return keepsFolderName(listing.path) && lobby240p !== 'own' && !(lobby240p === 'contains' && !holdsManySystems(target));
}

function folderTargetName(target) {
  if (target === 'cheats') return 'THE CHEATS FOLDER';
  if (target === 'library') return 'THE LIBRARY FOLDER';
  if (target === 'system') return 'A FOLDER FOR ONE SYSTEM';
  return `THE ${folderSystemLabel(target)} FOLDER`;
}

function folderAction(props) {
  return { type: 'action', value: 'ENTER', ...props };
}

// ---------- rows ----------

// Before the folders are read, or when they could not be.
function unreadLibraryFoldersRow(view, label) {
  return folderAction({
    label,
    value: view.failed ? 'NOT READ' : '…',
    help: view.failed ? 'The library folders could not be read. Check the server, then ENTER.' : 'Reading…',
    run: () => { if (!view.loading) loadLibraryFolders(view); },
  });
}

function libraryFolderListRows(view) {
  const { info } = view;
  if (!info) return [unreadLibraryFoldersRow(view, 'LIBRARY FOLDER')];
  const rows = [];
  const library = info.chosen.library;
  const shown = folderState(library);
  // LOOK AGAIN heads the list once a folder is chosen.
  const chosen = [library, ...Object.values(info.chosen.systems)].filter(Boolean);
  if (chosen.length) {
    const out = chosen.filter((folder) => !folder.available);
    const gone = out.length;
    const same = out.every((folder) => folder.error === out[0].error);
    rows.push(folderAction({
      label: 'LOOK AGAIN',
      value: view.busy ? '…' : gone ? `${gone} ${same ? folderState(out[0]).value : 'NOT READ'}` : 'ALL HERE',
      className: gone ? 'is-folder-warn' : 'is-folder-ok',
      help: 'Looks for the chosen folders again and reads the library again: after plugging a drive in or taking it out.',
      run: () => lookAgainFromSettings(view),
    }));
  }
  let libraryHelp = 'Games outside the Lobby240p folder, played where they are: a USB stick, another drive or folder, with roms/ and bios/ inside or the system folders themselves. Lobby240p only reads it. ENTER chooses the folder.';
  if (library && library.available) {
    const systems = library.systems.length ? `${library.systems.length} systems (${library.systems.map(folderSystemLabel).join(', ')})` : 'no system folders';
    libraryHelp = `${library.configured}: ${systems}${library.hasBios ? ', and bios/' : ''}. A system found here replaces the same system in games/roms/. ENTER changes or removes it.`;
  } else if (library?.error === 'refused') libraryHelp = refusedFolderText(library.configured);
  else if (library?.error === 'unreadable') libraryHelp = unreadableFolderText(library.configured);
  else if (library) libraryHelp = `${library.configured} is not there: plug the drive in, then LOOK AGAIN. Its systems are left out until then; their Favorites, history and saves are kept.`;
  rows.push(folderAction({
    label: 'LIBRARY FOLDER',
    value: view.busy ? '…' : shown.value,
    className: `is-folder-${shown.tone}`,
    help: libraryHelp,
    run: () => (library ? setLibraryFoldersMode('edit', { target: 'library' }) : startLibraryFolderBrowser('library')),
  }));
  for (const [id, folder] of Object.entries(info.chosen.systems).sort(([a], [b]) => a.localeCompare(b))) {
    const own = folderState(folder);
    let help = `${folderSystemLabel(id)} games are read from ${folder.configured}. A system's own folder goes before the library folder and games/roms/. ENTER changes or removes it.`;
    if (folder.error === 'refused') help = refusedFolderText(folder.configured);
    else if (folder.error === 'unreadable') help = unreadableFolderText(folder.configured);
    else if (!folder.available) help = `${folder.configured} is not there: plug the drive in, then LOOK AGAIN. ${folderSystemLabel(id)} is left out until then; its Favorites, history and saves are kept.`;
    rows.push(folderAction({
      label: `${id.toUpperCase()} FOLDER`,
      value: own.value,
      className: `is-folder-${own.tone}`,
      help,
      run: () => setLibraryFoldersMode('edit', { target: id }),
    }));
  }
  rows.push(folderAction({
    label: 'ADD A FOLDER FOR ONE SYSTEM',
    help: 'For the folder of one system, whatever its name ("Nintendo - SNES (Set) - [Scraped]"): first the folder, then which system it is. It replaces that system in the library folder and in games/roms/.',
    run: () => startLibraryFolderBrowser('system'),
  }));
  return rows;
}

// THIS SYSTEM: one row for the system's own folder.
function libraryFolderSystemRows(view, context) {
  const id = context.systemId;
  const { info } = view;
  if (!id) return [];
  if (!info) return [unreadLibraryFoldersRow(view, `${id.toUpperCase()} FOLDER`)];
  const folder = info.chosen.systems[id] || null;
  const fromLibrary = !folder && info.chosen.library?.available && info.chosen.library.systems.includes(id);
  const label = folderSystemLabel(id);
  const own = folder ? folderState(folder) : { value: fromLibrary ? 'LIBRARY FOLDER' : 'GAMES/ROMS', tone: 'dim' };
  let help = `${label} games are read from ${fromLibrary ? `the library folder (${info.chosen.library.configured})` : `games/roms/${id}`}. ENTER chooses a folder of its own, whatever its name; it replaces that one.`;
  if (folder) help = `${label} games are read from ${folder.configured}. ENTER changes or removes it.`;
  if (folder?.error === 'refused') help = refusedFolderText(folder.configured);
  else if (folder?.error === 'unreadable') help = unreadableFolderText(folder.configured);
  else if (folder && !folder.available) help = `${folder.configured} is not there: plug the drive in, then LOOK AGAIN on its card or in GLOBAL.`;
  return [folderAction({
    label: `${id.toUpperCase()} FOLDER`,
    value: own.value,
    className: `is-folder-${own.tone}`,
    help,
    run: () => (folder ? setLibraryFoldersMode('edit', { target: id }) : startLibraryFolderBrowser(id)),
  })];
}

function libraryFolderBrowseRows(view) {
  const { listing, target } = view;
  if (!listing) {
    const places = view.info?.places || [];
    return [
      ...places.map((place) => folderAction({
        label: place.label,
        value: 'OPEN',
        className: 'is-folder-place',
        help: view.error || place.path,
        run: () => openLibraryFolder(place.path),
      })),
      folderAction({
        label: 'CANCEL',
        value: 'BACK',
        help: `Back to ${target === 'cheats' ? 'CHEATS' : 'LIBRARY FOLDERS'}; nothing changes.`,
        run: () => setLibraryFoldersMode('list'),
      }),
    ];
  }
  const here = describeBrowsedFolder(listing, target);
  const usable = libraryFolderUsable(listing, target);
  const more = listing.more ? ` ${listing.more} more folders are not listed.` : '';
  // USE names the folder open now: a folder below is chosen by opening it
  // first, and its row says so.
  const name = listing.path === '/' ? listing.place || '/' : `${folderName(listing.path)}/`;
  const rows = [folderAction({
    label: `USE ${name}`,
    value: usable ? 'ENTER' : 'NOT HERE',
    className: usable ? 'is-folder-use' : 'is-folder-use-not',
    help: `${here.text}${more} USE chooses ${name}, the folder open now; a folder below is chosen after opening it.`,
    path: listing.path,
    tone: here.tone,
    error: view.error,
    run: () => {
      if (!usable) return;
      if (target === 'library') saveLibraryFolder('library', listing.path);
      else if (target === 'cheats') saveCheatsFolder(listing.path);
      else if (target === 'system') setLibraryFoldersMode('pick', { suggested: listing.about.suggested });
      else saveLibraryFolder(target, listing.path);
    },
  })];
  rows.push(folderAction({
    label: '‹ UP',
    value: 'BACK',
    help: listing.parent ? `Back to ${listing.parent}.` : 'Back to the places.',
    error: view.error,
    run: libraryFoldersBack,
  }));
  for (const name of listing.folders) {
    rows.push(folderAction({
      label: `${name}/`,
      value: 'OPEN',
      className: 'is-folder-name',
      help: `Opens ${name}/; USE ${name}/ then chooses it.`,
      error: view.error,
      run: () => openLibraryFolder(`${listing.path.replace(/[\\/]+$/, '')}${listing.path.includes('\\') ? '\\' : '/'}${name}`),
    }));
  }
  return rows;
}

function libraryFolderPickRows(view) {
  const { listing, suggested, info } = view;
  const detected = state.detectedSystems.map((system) => system.id);
  const ids = [...new Set([suggested, ...detected, ...(info?.systems || [])].filter(Boolean))];
  return ids.map((id) => {
    const label = folderSystemLabel(id);
    const replaces = info?.chosen.systems[id] ? `the folder chosen before (${info.chosen.systems[id].configured})` : `${label} in the library folder and in games/roms/`;
    return folderAction({
      label,
      value: id === suggested ? 'SUGGESTED' : 'ENTER',
      className: id === suggested ? 'is-folder-suggested' : '',
      help: `${folderName(listing.path)} becomes ${label} (folder id ${id}).${id === suggested ? ' Suggested by the folder\'s name.' : ''} It replaces ${replaces}.`,
      run: () => saveLibraryFolder(id, listing.path),
    });
  });
}

function libraryFolderEditRows(view) {
  const { target, info } = view;
  const folder = target === 'library' ? info?.chosen.library : info?.chosen.systems[target];
  if (!folder) return [folderAction({ label: 'CANCEL', value: 'BACK', help: 'Nothing changes.', run: () => setLibraryFoldersMode('list') })];
  const label = target === 'library' ? 'the library folder' : folderSystemLabel(target);
  return [
    folderAction({
      label: 'CHOOSE ANOTHER FOLDER',
      help: `Now ${folder.configured}.`,
      run: () => startLibraryFolderBrowser(target),
    }),
    folderAction({
      label: 'REMOVE',
      className: 'is-folder-warn',
      help: target === 'library'
        ? `Its systems leave the list; games/roms/ stays. Nothing is deleted from ${folder.configured}, and Favorites, history and saves are kept for when it comes back.`
        : `${label} games come from the library folder or games/roms/ again. Nothing is deleted from ${folder.configured}.`,
      run: () => saveLibraryFolder(target, null),
    }),
    folderAction({ label: 'CANCEL', value: 'BACK', help: 'Nothing changes.', run: () => backToLibraryFolderList(target) }),
  ];
}

// ---------- SETTINGS → CHEATS ----------

function cheatsFolderEditRows(view) {
  const folder = view.cheats;
  const cancel = folderAction({ label: 'CANCEL', value: 'BACK', help: 'Nothing changes.', run: () => backToLibraryFolderList('cheats') });
  if (!folder) return [cancel];
  return [
    ...(folder.available ? [] : [folderAction({
      label: 'LOOK AGAIN',
      help: `Looks for ${folder.configured} again: after plugging its drive in.`,
      run: () => {
        setLibraryFoldersMode('list');
        loadLibraryFolders(view);
      },
    })]),
    folderAction({ label: 'CHOOSE ANOTHER FOLDER', help: `Now ${folder.configured}.`, run: () => startLibraryFolderBrowser('cheats') }),
    folderAction({
      label: 'REMOVE',
      className: 'is-folder-warn',
      help: `Lobby240p reads no cheats from it any more. Nothing is deleted from ${folder.configured}.`,
      run: () => saveCheatsFolder(null),
    }),
    cancel,
  ];
}

function cheatsFolderRow(view) {
  if (!view.info) return unreadLibraryFoldersRow(view, 'CHEATS FOLDER');
  const folder = view.cheats;
  const shown = folderState(folder);
  let help = 'A folder of .cht and .ini files you already have, such as RetroArch\'s cheats folder. It is only read, and it goes before installed cheats. ENTER chooses it.';
  if (folder?.available) help = `${folder.configured}: ${cheatsInFolderText(folder) || 'no cheat files that Lobby240p knows'}. ENTER changes or removes it.`;
  else if (folder?.error === 'refused') help = refusedCheatsFolderText(folder.configured);
  else if (folder?.error === 'unreadable') help = unreadableFolderText(folder.configured);
  else if (folder) help = `${folder.configured} is not there: plug the drive in, then ENTER and LOOK AGAIN.`;
  return folderAction({
    label: 'CHEATS FOLDER',
    value: view.busy || view.loading ? '…' : shown.value,
    className: `is-folder-${shown.tone}`,
    help,
    run: () => {
      if (view.busy || view.loading) return;
      if (folder) setLibraryFoldersMode('edit', { target: 'cheats' });
      else startLibraryFolderBrowser('cheats');
    },
  });
}

function cheatsRows(level) {
  if (level !== 'global' || !state.settingsScreen) return [];
  const view = libraryFoldersView('cheatFolders');
  readFoldersWhenShown(view, 'cheats');
  if (view.mode === 'browse') return libraryFolderBrowseRows(view);
  if (view.mode === 'edit') return view.target === 'installed' ? cheatInstallEditRows() : cheatsFolderEditRows(view);
  return view.info ? [cheatsFolderRow(view), cheatInstallRow()] : [cheatsFolderRow(view)];
}

function cheatsBanner() {
  const view = state.settingsScreen?.cheatFolders;
  if (view?.mode === 'browse') return folderBrowserBanner(view);
  if (view?.mode === 'edit' && view.target === 'installed') return { title: 'INSTALLED CHEATS', text: 'For the console and the arcade games.' };
  if (view?.mode === 'edit') return { title: 'CHEATS FOLDER', text: view.cheats?.configured || '' };
  return { title: 'CHEATS IN THE PAUSE MENU', text: 'Cheats come from files. Use a folder you have, or install them. They are off at every start.' };
}

// ---------- SETTINGS → LIBRARY FOLDERS ----------

// Read when the section is open, not when SETTINGS asks every section whether
// it has rows: looking at the drives can be slow.
function readFoldersWhenShown(view, section) {
  if (state.settingsScreen.section !== section || view.info || view.loading || view.failed) return;
  view.loading = true;
  Promise.resolve().then(() => loadLibraryFolders(view));
}

function folderBrowserBanner(view) {
  return { title: `CHOOSING ${folderTargetName(view.target)}`, text: view.listing ? `NOW IN: ${view.listing.path}` : 'HOME OR A DRIVE' };
}

function libraryFolderRows(level, context) {
  if (level === 'game' || !state.settingsScreen) return [];
  const view = libraryFoldersView('folders');
  if (view.level !== level) Object.assign(view, { level, mode: 'list', error: null, opening: view.opening + 1 });
  readFoldersWhenShown(view, 'library-folders');
  if (view.mode === 'browse') return libraryFolderBrowseRows(view);
  if (view.mode === 'pick') return libraryFolderPickRows(view);
  if (view.mode === 'edit') return libraryFolderEditRows(view);
  return level === 'system' ? libraryFolderSystemRows(view, context) : libraryFolderListRows(view);
}

// The line above the rows while choosing: what is chosen, and where.
function libraryFolderBanner(level) {
  const view = state.settingsScreen?.folders;
  if (level === 'game' || !view || view.mode === 'list') return null;
  if (view.mode === 'browse') return folderBrowserBanner(view);
  if (view.mode === 'pick') return { title: 'WHICH SYSTEM IS IT?', text: `${folderName(view.listing.path)}/` };
  const folder = view.target === 'library' ? view.info?.chosen.library : view.info?.chosen.systems[view.target];
  return { title: view.target === 'library' ? 'LIBRARY FOLDER' : `${view.target.toUpperCase()} FOLDER`, text: folder?.configured || '' };
}

// ---------- the launcher: folders that are not there ----------
//
// A chosen folder that is not there (a stick that is not plugged in) is no
// empty library and no missing games: it stays in the carousel as a card
// of its own, its logo dimmed, with LOOK AGAIN (click, Enter or A). The
// card of a system's own folder takes the system's place; a missing
// library folder is one LIBRARY FOLDER card, since which systems it holds
// cannot be known. Favorites, history, settings and saves of its games are
// not touched: nothing is written about them.

// The reserved prefix: no system folder can be named so (collectionCards.js).
const LIBRARY_FOLDER_CARD_ID = 'auto-library-folder';
const GONE_FOLDER_ERRORS = Object.freeze(Object.keys(FOLDER_ERROR_LABELS));
const PLAY_BUTTON_LABEL = el.playBtn.textContent;

function validChosenFolder(folder) {
  return !!folder && typeof folder === 'object' && typeof folder.configured === 'string' && typeof folder.available === 'boolean';
}

// What is chosen ({ library, systems }), or null when the server could not
// say; asking also makes the server look at the folders again.
async function readChosenFolders() {
  try {
    const response = await fetch('/api/folders?chosen');
    if (!response.ok) return null;
    const chosen = (await response.json())?.chosen;
    if (!chosen || typeof chosen !== 'object' || !chosen.systems || typeof chosen.systems !== 'object') return null;
    if (chosen.library !== null && !validChosenFolder(chosen.library)) return null;
    const systems = Object.fromEntries(Object.entries(chosen.systems).filter(([, folder]) => validChosenFolder(folder)));
    return { library: chosen.library, systems };
  } catch (error) {
    console.error('The chosen folders could not be read:', error);
    return null;
  }
}

// The cards: a system the server names with a folder error, and the
// library folder when it is not there.
function goneFolderCards(detectedSystems, chosen) {
  const cards = detectedSystems
    .filter((system) => GONE_FOLDER_ERRORS.includes(system.folder))
    .map((system) => ({ id: system.id, gone: 'system', error: system.folder, configured: chosen?.systems[system.id]?.configured || system.path || null }));
  const library = chosen?.library;
  if (library && !library.available) {
    setFallbackSystemLabel(LIBRARY_FOLDER_CARD_ID, 'Library Folder');
    cards.push({ id: LIBRARY_FOLDER_CARD_ID, gone: 'library', error: GONE_FOLDER_ERRORS.includes(library.error) ? library.error : 'missing', configured: library.configured });
  }
  return cards;
}

// The carousel's systems with the cards in their places: a system's card
// among the systems by its name, the library folder's after them.
function withGoneCards(systems) {
  const byId = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  const systemCards = state.goneCards.filter((card) => card.gone === 'system' && !systems.some((system) => system.id === card.id));
  return [
    ...[...systems, ...systemCards].sort(byId),
    ...state.goneCards.filter((card) => card.gone === 'library'),
  ];
}

// What the card says: { state, heading, text }.
function goneCardText(card) {
  const library = card.gone === 'library';
  const name = library ? 'LIBRARY FOLDER' : `${card.id.toUpperCase()} FOLDER`;
  const where = card.configured || 'its folder';
  const kept = library
    ? 'The systems in it are left out until then; their Favorites, history, settings and saves are kept.'
    : 'Their Favorites, history, settings and saves are kept.';
  if (card.error === 'refused') {
    return {
      state: 'NOT USED',
      heading: `THE ${name} IS NOT USED:`,
      text: `${refusedFolderText(where)} ${isDevicePage() ? 'It is changed on the computer.' : 'SETTINGS → LIBRARY FOLDERS changes it.'} ${kept}`,
    };
  }
  if (card.error === 'unreadable') {
    return {
      state: FOLDER_ERROR_LABELS.unreadable,
      heading: `THE ${name} MAY NOT BE READ:`,
      text: `${unreadableFolderText(where)} ${kept}`,
    };
  }
  return {
    state: 'NOT CONNECTED',
    heading: `THE ${name} IS NOT THERE:`,
    text: library
      ? `Lobby240p reads the library from ${where}, and that folder is not there. Plug the drive in, then LOOK AGAIN. ${kept}`
      : `Lobby240p reads ${getSystemInfo(card.id).label} games from ${where}, and that folder is not there. Plug the drive in, then LOOK AGAIN. ${kept}`,
  };
}

// What a card changed on the shared panels goes back (renderSystem).
function resetGoneCard() {
  el.systemLogo.classList.remove('is-gone');
  el.systemLogoFallback.classList.remove('is-gone');
  el.gameTitle.classList.remove('is-gone');
  el.gameDesc.classList.remove('is-gone');
  el.playBtn.textContent = PLAY_BUTTON_LABEL;
}

// The card itself (renderSystem hands it over). The last selection is left
// as it was: the card is no game to come back to.
function renderGoneCard(index, card) {
  state.currentIndex = index;
  state.biosResults = {};
  const generation = ++state.systemGeneration;
  state.pendingQuery = null;
  hideStatus('system');
  hideStatus('bios');
  clearBiosCheck();
  el.searchInput.value = '';
  el.searchInput.disabled = true;
  state.activeGames = [];
  state.filteredGames = [];
  state.gridColumns = 0;
  state.gridMode = null;
  el.sidebarList.classList.remove('is-grid');
  el.sidebarList.style.gridTemplateColumns = '';
  el.runtimeBadge.hidden = true;
  el.systemLogo.style.backgroundImage = '';
  el.systemLogo.classList.remove('visible');
  clearGamePanel();
  state.activeLoadSource = null;
  state.activeEmptyMessage = '';

  const text = goneCardText(card);
  const info = getSystemInfo(card.id);
  el.systemLogo.setAttribute('aria-label', `${info.label}: ${text.state}`);
  el.systemLogoFallback.textContent = info.label;
  el.systemLogoFallback.classList.toggle('hidden', card.gone !== 'library');
  if (card.gone === 'system') applyThemeAssets(card.id, info, generation);
  el.systemLogo.classList.add('is-gone');
  el.systemLogoFallback.classList.add('is-gone');
  el.biosBadge.textContent = `⚠ ${text.state}`;
  el.biosBadge.hidden = false;

  el.sidebarTitle.textContent = text.state;
  showListMessage('');
  const where = document.createElement('p');
  where.className = 'es-sidebar-hint es-gone-folder';
  const heading = document.createElement('b');
  heading.textContent = text.heading;
  const path = document.createElement('span');
  path.textContent = card.configured || '';
  where.appendChild(heading);
  where.appendChild(path);
  const row = createGameRow('↻ LOOK AGAIN', 0, () => lookAgain());
  row.classList.add('active');
  row.setAttribute('aria-selected', 'true');
  el.sidebarList.appendChild(where);
  el.sidebarList.appendChild(row);
  el.sidebarList.setAttribute('aria-activedescendant', row.id);

  setGameTitle(text.state);
  el.gameTitle.classList.add('is-gone');
  el.gameDesc.classList.add('is-gone');
  el.gameDesc.textContent = text.text;
  el.playBtn.textContent = '↻ LOOK AGAIN';
  el.playBtn.disabled = false;
  el.playBtn.onclick = () => lookAgain();
  renderHelpBar();
}

// What the chosen folders are like, in short: each folder's path and state
// and the library folder's systems.
function chosenFoldersKey(chosen) {
  const one = (folder) => (folder
    ? [folder.configured, folder.available, folder.error || '', ...(Array.isArray(folder.systems) ? folder.systems : [])].join('\u0001')
    : '');
  return JSON.stringify([one(chosen.library), Object.keys(chosen.systems).sort().map((id) => [id, one(chosen.systems[id])])]);
}

// Without LOOK AGAIN: when the chosen folders are read for something else
// (SETTINGS → LIBRARY FOLDERS, LIBRARY HEALTH, a step to another system)
// and are not as at the library's last reading, the library is read again.
// Nothing looks by itself in between. Returns init's promise, or null.
function noticeChosenFolders(chosen) {
  if (!chosen || state.chosenFoldersKey === null || state.initializing || isInlinePlayerActive()) return null;
  if (chosenFoldersKey(chosen) === state.chosenFoldersKey) return null;
  return lookAgain();
}

let chosenFoldersCheck = null;
function checkChosenFolders() {
  if (chosenFoldersCheck || state.chosenFoldersKey === null) return chosenFoldersCheck;
  chosenFoldersCheck = readChosenFolders()
    .then((chosen) => noticeChosenFolders(chosen))
    .finally(() => { chosenFoldersCheck = null; });
  return chosenFoldersCheck;
}

// LOOK AGAIN: the server looks at the folders again (init asks it first)
// and the library is read again; the same card is shown if it is still
// there, the system's games if its folder came back.
function lookAgain() {
  const card = state.systems[state.currentIndex];
  for (const id of Object.keys(state.cache)) delete state.cache[id];
  if (isGoneCard(card)) {
    el.sidebarTitle.textContent = 'LOOKING…';
    showListMessage('<p class="es-sidebar-hint">Looking for the folder…</p>');
  }
  return init({ cardId: card?.id || null });
}

// LIBRARY HEALTH: every chosen folder, its path and its state. folders:
// readChosenFolders()'s answer (null: the server could not say).
function appendLibraryFolderDiagnostics(root, folders) {
  if (!folders) {
    appendDiagnosticSection(root, 'LIBRARY FOLDERS', [toned('THE CHOSEN FOLDERS COULD NOT BE READ — CHECK THE SERVER.', 'error')]);
    return;
  }
  const chosen = [];
  if (folders.library) chosen.push(['LIBRARY FOLDER', folders.library]);
  for (const id of Object.keys(folders.systems).sort((a, b) => a.localeCompare(b))) chosen.push([`${id.toUpperCase()} FOLDER`, folders.systems[id]]);
  if (chosen.length === 0) {
    appendDiagnosticSection(root, 'LIBRARY FOLDERS', ['NO FOLDER CHOSEN — GAMES COME FROM games/roms/']);
    return;
  }
  const countError = (error) => chosen.filter(([, folder]) => !folder.available && folder.error === error).length;
  const refused = countError('refused');
  const unreadable = countError('unreadable');
  const missing = chosen.filter(([, folder]) => !folder.available).length - refused - unreadable;
  const unknown = Array.isArray(folders.library?.unknown) ? folders.library.unknown : [];
  const parts = [countOf(chosen.length, 'CHOSEN FOLDER')];
  if (!missing && !refused && !unreadable) parts.push('ALL CONNECTED');
  if (missing) parts.push(`${missing} NOT CONNECTED — PLUG IT IN, THEN LOOK AGAIN`);
  if (unreadable) parts.push(`${unreadable} NOT READABLE — ALLOW LOBBY240P TO READ IT, THEN LOOK AGAIN`);
  if (refused) parts.push(`${refused} NOT USED`);
  if (unknown.length) parts.push(countOf(unknown.length, 'FOLDER NAME', 'FOLDER NAMES') + ' NOT KNOWN');
  const headline = toned(parts.join(' · '), missing || refused || unreadable || unknown.length ? 'warn' : 'ok');
  const details = chosen.map(([label, folder]) => {
    if (folder.error === 'refused') return toned(`${label}: NOT USED (LOBBY240P'S OWN FOLDER) — ${folder.configured}`, 'error');
    if (folder.error === 'unreadable') return toned(`${label}: NOT READABLE (THE SYSTEM DOES NOT LET LOBBY240P READ IT) — ${folder.configured}`, 'error');
    if (!folder.available) return toned(`${label}: NOT CONNECTED — ${folder.configured}`, 'warn');
    const extra = Array.isArray(folder.systems)
      ? ` · ${countOf(folder.systems.length, 'SYSTEM')}${folder.hasBios ? ' · BIOS/' : ''}`
      : '';
    return toned(`${label}: CONNECTED — ${folder.configured}${extra}`, 'ok');
  });
  // Folders in the library's roms/ that no system is named (roms/gameboy):
  // their games are not played as that system.
  for (const { name, suggested } of unknown) {
    details.push(toned(`roms/${name}: NOT A SYSTEM NAME LOBBY240P KNOWS — ${suggested ? `RENAME IT ${suggested}` : 'SEE SYSTEM FOLDER NAMES IN THE GUIDE'}`, 'warn'));
  }
  if (missing || refused || unreadable) details.push(toned('THEIR FAVORITES, HISTORY, SETTINGS AND SAVES ARE KEPT', 'hint'));
  appendDiagnosticSection(root, 'LIBRARY FOLDERS', [headline], details);
}
