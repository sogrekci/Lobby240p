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
// BACK goes up a mode before it closes SETTINGS.

const LIBRARY_FOLDER_SETTING = 'library.folder';

function libraryFoldersView() {
  const screen = state.settingsScreen;
  if (!screen.folders) {
    screen.folders = { mode: 'list', info: null, loading: false, failed: false, target: null, at: null, listing: null, error: null, busy: false };
  }
  return screen.folders;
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
  view.loading = true;
  try {
    const response = await fetch('/api/folders');
    const info = await readJsonResponse(response, 'Library folders');
    if (!Array.isArray(info?.places) || !Array.isArray(info.systems) || !info.chosen?.systems) {
      throw new Error('Library folders: unexpected answer');
    }
    if (state.settingsScreen !== screen) return;
    view.info = info;
    view.failed = false;
    await loadSystemLabels(info.systems);
  } catch (error) {
    console.error('Library folders could not be read:', error);
    view.failed = true;
  } finally {
    view.loading = false;
    refreshSettingsScreen();
  }
}

// Opens a folder in the browser; `select` names the folder to put the
// selection on (the one just left with UP).
async function openLibraryFolder(dir, { select = null } = {}) {
  const view = libraryFoldersView();
  const screen = state.settingsScreen;
  view.busy = true;
  view.error = null;
  try {
    const response = await fetch(`/api/folders?path=${encodeURIComponent(dir)}`);
    const listing = await response.json().catch(() => ({}));
    if (state.settingsScreen !== screen) return;
    if (!response.ok) {
      view.error = listing.code === 'not-allowed'
        ? `${dir} may not be read. On a Mac, System Settings → Privacy & Security → Files and Folders can allow it.`
        : `${dir} is not there any more.`;
      return;
    }
    view.mode = 'browse';
    view.at = listing.path;
    view.listing = listing;
    const index = select ? listing.folders.indexOf(select) : -1;
    screen.row = index >= 0 ? index + 2 : 0;
  } catch (error) {
    console.error('Folder could not be read:', error);
    view.error = 'The folder could not be read. Check the server, then try again.';
  } finally {
    view.busy = false;
    refreshSettingsScreen();
  }
}

function startLibraryFolderBrowser(target) {
  const view = libraryFoldersView();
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
  Object.assign(view, { mode, error: null }, props);
  state.settingsScreen.row = 0;
  renderSettingsScreen();
}

// BACK / B / Esc: up a folder, back to the places, back to the list.
// False when the list is shown (SETTINGS closes).
function libraryFoldersBack() {
  const view = state.settingsScreen?.folders;
  if (!view || view.mode === 'list') return false;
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
  const view = libraryFoldersView();
  const systems = Object.keys(view.info?.chosen.systems || {}).sort((a, b) => a.localeCompare(b));
  const index = target && target !== 'library' ? systems.indexOf(target) : -1;
  setLibraryFoldersMode('list');
  state.settingsScreen.row = index >= 0 ? index + 1 : 0;
  renderSettingsScreen();
}

// Saves the folder (null removes it) and reads the library again.
async function saveLibraryFolder(target, dir) {
  const view = libraryFoldersView();
  const scope = target === 'library'
    ? { level: 'global', systemId: null, gamePath: null }
    : { level: 'system', systemId: target, gamePath: null };
  view.mode = 'list';
  view.busy = true;
  state.settingsScreen.row = 0;
  await saveSettingChange(scope, LIBRARY_FOLDER_SETTING, dir);
  // The games of a system may now come from another folder.
  for (const id of Object.keys(state.cache)) delete state.cache[id];
  await loadLibraryFolders(view);
  view.busy = false;
  await init();
  refreshSettingsScreen();
}

// ---------- describing folders ----------

function folderState(folder) {
  if (!folder) return { value: 'NONE', tone: 'dim' };
  if (folder.available) return { value: folderName(folder.configured), tone: 'ok' };
  return folder.error === 'refused' ? { value: 'NOT USED', tone: 'warn' } : { value: 'NOT CONNECTED', tone: 'warn' };
}

function refusedFolderText(dir) {
  return `${dir} is in Lobby240p's own folder or holds it, so it is not read: Lobby240p's settings and saves are never offered as games. Choose games/ or another folder.`;
}

// What Lobby240p would find in the folder shown: { text, tone }.
function describeBrowsedFolder(listing, target) {
  const { about } = listing;
  const labels = (ids) => ids.map(folderSystemLabel).join(', ');
  if (about.lobby240p === 'own') {
    return { text: 'This is Lobby240p\'s own folder: its settings and saves are never offered as games. Open games/ or choose another folder.', tone: 'warn' };
  }
  if (about.lobby240p === 'contains' && target !== 'library') {
    return { text: 'Lobby240p is inside this folder, so it cannot be one system\'s folder. Open the folder of the games.', tone: 'warn' };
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

function libraryFolderUsable(listing, target) {
  const { lobby240p } = listing.about;
  return lobby240p !== 'own' && !(lobby240p === 'contains' && target !== 'library');
}

function folderTargetName(target) {
  if (target === 'library') return 'THE LIBRARY FOLDER';
  if (target === 'system') return 'A FOLDER FOR ONE SYSTEM';
  return `THE ${folderSystemLabel(target)} FOLDER`;
}

function folderAction(props) {
  return { type: 'action', value: 'ENTER', ...props };
}

// ---------- rows ----------

function libraryFolderListRows(view) {
  const { info } = view;
  if (!info) {
    return [folderAction({
      label: 'LIBRARY FOLDER',
      value: view.failed ? 'NOT READ' : '…',
      help: view.failed ? 'The library folders could not be read. Check the server, then open this section again.' : 'Reading…',
      run: () => loadLibraryFolders(view),
    })];
  }
  const rows = [];
  const library = info.chosen.library;
  const shown = folderState(library);
  let libraryHelp = 'Games outside the Lobby240p folder, played where they are: a USB stick, another drive or folder, with roms/ and bios/ inside or the system folders themselves. Lobby240p only reads it. ENTER chooses the folder.';
  if (library && library.available) {
    const systems = library.systems.length ? `${library.systems.length} systems (${library.systems.map(folderSystemLabel).join(', ')})` : 'no system folders';
    libraryHelp = `${library.configured}: ${systems}${library.hasBios ? ', and bios/' : ''}. A system found here replaces the same system in games/roms/. ENTER changes or removes it.`;
  } else if (library?.error === 'refused') libraryHelp = refusedFolderText(library.configured);
  else if (library) libraryHelp = `${library.configured} is not there: plug the drive in, then open this section again. Its systems are left out until then; their Favorites, history and saves are kept.`;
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
    else if (!folder.available) help = `${folder.configured} is not there: plug the drive in, then open this section again. ${folderSystemLabel(id)} is left out until then; its Favorites, history and saves are kept.`;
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
  if (!id || !info) return [];
  const folder = info.chosen.systems[id] || null;
  const fromLibrary = !folder && info.chosen.library?.available && info.chosen.library.systems.includes(id);
  const label = folderSystemLabel(id);
  const own = folder ? folderState(folder) : { value: fromLibrary ? 'LIBRARY FOLDER' : 'GAMES/ROMS', tone: 'dim' };
  let help = `${label} games are read from ${fromLibrary ? `the library folder (${info.chosen.library.configured})` : `games/roms/${id}`}. ENTER chooses a folder of its own, whatever its name; it replaces that one.`;
  if (folder) help = `${label} games are read from ${folder.configured}. ENTER changes or removes it.`;
  if (folder?.error === 'refused') help = refusedFolderText(folder.configured);
  else if (folder && !folder.available) help = `${folder.configured} is not there: plug the drive in, then open this section again.`;
  return [folderAction({
    label: `${id.toUpperCase()} FOLDER`,
    value: own.value,
    className: `is-folder-${own.tone}`,
    help,
    run: () => (folder ? setLibraryFoldersMode('edit', { target: id }) : startLibraryFolderBrowser(id)),
  })];
}

function libraryFolderBrowseRows(view) {
  if (!view.listing) {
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
        help: 'Back to LIBRARY FOLDERS; nothing changes.',
        run: () => setLibraryFoldersMode('list'),
      }),
    ];
  }
  const { listing, target } = view;
  const here = describeBrowsedFolder(listing, target);
  const usable = libraryFolderUsable(listing, target);
  const more = listing.more ? ` ${listing.more} more folders are not listed.` : '';
  const rows = [folderAction({
    label: 'USE THIS FOLDER',
    value: usable ? 'ENTER' : 'NOT HERE',
    className: usable ? 'is-folder-use' : 'is-folder-warn',
    help: `${here.text}${more}`,
    path: listing.path,
    tone: here.tone,
    error: view.error,
    run: () => {
      if (!usable) return;
      if (target === 'library') saveLibraryFolder('library', listing.path);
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
      help: 'Opens this folder.',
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

function libraryFolderRows(level, context) {
  if (level === 'game' || !state.settingsScreen) return [];
  const view = libraryFoldersView();
  if (!view.info && !view.loading && !view.failed) {
    view.loading = true;
    Promise.resolve().then(() => loadLibraryFolders(view));
  }
  if (level === 'system') return libraryFolderSystemRows(view, context);
  if (view.mode === 'browse') return libraryFolderBrowseRows(view);
  if (view.mode === 'pick') return libraryFolderPickRows(view);
  if (view.mode === 'edit') return libraryFolderEditRows(view);
  return libraryFolderListRows(view);
}

// The line above the rows while choosing: what is chosen, and where.
function libraryFolderBanner(level) {
  const view = state.settingsScreen?.folders;
  if (level !== 'global' || !view || view.mode === 'list') return null;
  if (view.mode === 'browse') return { title: `CHOOSING ${folderTargetName(view.target)}`, text: view.listing?.path || 'HOME OR A DRIVE' };
  if (view.mode === 'pick') return { title: 'WHICH SYSTEM IS IT?', text: `${folderName(view.listing.path)}/` };
  const folder = view.target === 'library' ? view.info?.chosen.library : view.info?.chosen.systems[view.target];
  return { title: view.target === 'library' ? 'LIBRARY FOLDER' : `${view.target.toUpperCase()} FOLDER`, text: folder?.configured || '' };
}
