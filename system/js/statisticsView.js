// STATISTICS (Phase 7.3b): a full-width section of the settings screen,
// like LIBRARY HEALTH, built when it first opens (once per opening of the
// screen; settingsScreen.js owns the async run). The numbers come from
// libraryStatistics.js; this file collects the inputs and draws them.

const MONTH_NAMES = Object.freeze([
  'JANUARY', 'FEBRUARY', 'MARCH', 'APRIL', 'MAY', 'JUNE',
  'JULY', 'AUGUST', 'SEPTEMBER', 'OCTOBER', 'NOVEMBER', 'DECEMBER',
]);

function monthLabel(key) {
  const [year, month] = String(key).split('-');
  return `${MONTH_NAMES[Number(month) - 1] || month} ${year}`;
}

// Loads every playable system (for the library's size and the games'
// names) and derives the report.
async function collectStatistics(now = Date.now()) {
  const games = await playableLibraryGames();
  return LobbyLibraryStatistics.deriveStatistics(libraryRecords(), games, now);
}

function timeAndPlays(seconds, plays) {
  return `${formatPlayTime(seconds)} · ${countOf(plays, 'PLAY')}`;
}

// Systems by play time, with a bar for each (CSS; the pixel font has no
// block characters). Systems played only in popups have plays, no time.
function appendSystemBars(root, systems) {
  const section = document.createElement('section');
  section.className = 'es-diagnostic-section';
  const title = document.createElement('h3');
  title.className = 'es-diagnostic-heading';
  title.textContent = 'SYSTEMS';
  section.appendChild(title);
  const most = Math.max(1, ...systems.map((system) => system.seconds));
  for (const system of systems) {
    const row = document.createElement('div');
    row.className = 'es-stat-row';
    const label = document.createElement('span');
    label.className = 'es-stat-label';
    label.textContent = getSystemInfo(system.systemId).label.toUpperCase();
    const bar = document.createElement('span');
    bar.className = 'es-stat-bar';
    const fill = document.createElement('span');
    fill.className = 'es-stat-fill';
    fill.style.width = `${Math.round((system.seconds / most) * 100)}%`;
    bar.appendChild(fill);
    const value = document.createElement('span');
    value.className = 'es-stat-value';
    value.textContent = timeAndPlays(system.seconds, system.plays);
    row.appendChild(label);
    row.appendChild(bar);
    row.appendChild(value);
    section.appendChild(row);
  }
  root.appendChild(section);
}

function gameLine(entry, index, value) {
  return `${index + 1}. ${entry.name.toUpperCase()} · ${systemTag(entry.systemId)} · ${value}`;
}

function renderStatistics(report) {
  const root = document.createElement('div');
  root.className = 'es-diagnostics';
  const { totals, library, months } = report;
  appendDiagnosticSection(root, 'TOTALS', totals.plays === 0 ? ['NO PLAYS YET — LAUNCH A GAME FIRST.'] : [
    `PLAY TIME ${timeAndPlays(totals.seconds, totals.plays)}`,
    `${library.played} OF ${countOf(library.games, 'GAME')} PLAYED · ${library.neverPlayed} NEVER PLAYED`,
    countOf(totals.favorites, 'FAVORITE'),
  ], ['PLAY TIME COUNTS THE IN-PAGE PLAYER; POPUP PLAY COUNTS AS PLAYS ONLY.']);
  appendDiagnosticSection(root, 'MONTHS', [
    `THIS MONTH (${monthLabel(months.thisMonth.key)}): ${timeAndPlays(months.thisMonth.seconds, months.thisMonth.plays)}`,
    `LAST MONTH (${monthLabel(months.lastMonth.key)}): ${timeAndPlays(months.lastMonth.seconds, months.lastMonth.plays)}`,
  ], [months.since
    ? `MONTHLY TOTALS SINCE ${monthLabel(months.since)}.`
    : 'MONTHLY TOTALS START WITH YOUR NEXT GAME.']);
  if (report.systems.length) appendSystemBars(root, report.systems);
  if (report.topByTime.length) {
    appendDiagnosticSection(root, 'MOST PLAY TIME', [],
      report.topByTime.map((entry, index) => gameLine(entry, index, formatPlayTime(entry.seconds))));
  }
  if (report.topByPlays.length) {
    appendDiagnosticSection(root, 'MOST PLAYED', [],
      report.topByPlays.map((entry, index) => gameLine(entry, index, countOf(entry.plays, 'PLAY'))));
  }
  return root;
}
