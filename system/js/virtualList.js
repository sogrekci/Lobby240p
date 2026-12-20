// The sidebar's game list as drawn rows (Phase 7.3e). A list of more than
// VIRTUAL_LIST_MIN games is virtual: only the rows in view and a buffer
// either side exist, between two spacers that keep the scroll height, so
// drawing, searching, sorting and filtering cost the same for 40,000 games
// as for 40 (measured 2026-10-02: a 39,600-game grid took 1.3 s to draw and
// 14 s to the first list at start). A smaller list draws every row, as
// before. Rows of a grid hold `columns` tiles; a row's height is measured
// on the first one drawn (the CSS sizes without a layout, e.g. in tests).
//
//   drawGameList(count, columns, render)  render(index) makes row `index`
//   showListMessage(html)                 a hint instead of rows
//   setActiveListRow(index)               the highlighted row (-1: none)
//   scrollListToIndex(index, top)         brings a row into view (at the top)
//   renderListWindow(force)               the rows in view (scroll, resize)

const VIRTUAL_LIST_MIN = 300;
const VIRTUAL_LIST_BUFFER_ROWS = 6;
const LIST_ROW_GAP = 2; // .es-game-row's bottom margin
const LIST_ROW_HEIGHT = 52; // without a layout
const LIST_PADDING_TOP = 12;

const listView = {
  count: 0,
  columns: 1,
  render: null,
  virtual: false,
  rowStep: 0, // a row's height plus the gap below it
  first: 0, // the drawn indexes: first … end - 1
  end: 0,
  nodes: new Map(), // index -> element, virtual lists only
  top: null,
  bottom: null,
  active: -1,
  frame: null,
};

function listRowGap() {
  return listView.columns > 1 ? SEARCH_GRID_GAP : LIST_ROW_GAP;
}

function listSpacer() {
  const spacer = document.createElement('div');
  spacer.className = 'es-list-spacer';
  spacer.setAttribute('aria-hidden', 'true');
  return spacer;
}

function resetListView() {
  if (listView.frame !== null) cancelAnimationFrame(listView.frame);
  Object.assign(listView, {
    count: 0, columns: 1, render: null, virtual: false, rowStep: 0, first: 0, end: 0,
    nodes: new Map(), top: null, bottom: null, active: -1, frame: null,
  });
  el.sidebarList.removeAttribute('aria-activedescendant');
}

// A hint (loading, empty, an error) in place of the rows.
function showListMessage(html = '') {
  resetListView();
  el.sidebarList.innerHTML = html;
}

function drawGameList(count, columns, render) {
  resetListView();
  el.sidebarList.innerHTML = '';
  el.sidebarList.scrollTop = 0;
  Object.assign(listView, { count, columns: Math.max(1, columns || 1), render });
  listView.virtual = count > VIRTUAL_LIST_MIN && el.sidebarList.clientHeight > 0;
  if (!listView.virtual) {
    for (let index = 0; index < count; index++) el.sidebarList.appendChild(render(index));
    listView.end = count;
    return;
  }
  listView.top = el.sidebarList.appendChild(listSpacer());
  listView.bottom = el.sidebarList.appendChild(listSpacer());
  renderListWindow(true);
}

// The height of a row and the gap after it: measured on row 0 when the
// browser lays it out, else from the CSS sizes.
function measureListRow() {
  const probe = listView.render(0);
  el.sidebarList.insertBefore(probe, listView.bottom);
  const height = probe.offsetHeight || 0;
  probe.remove();
  if (height > 0) return height + listRowGap();
  if (listView.columns > 1) {
    const inner = el.sidebarList.clientWidth - SEARCH_GRID_PADDING;
    const tile = (inner - SEARCH_GRID_GAP * (listView.columns - 1)) / listView.columns;
    return tile * 0.75 + SEARCH_GRID_CAPTION + SEARCH_GRID_GAP;
  }
  return LIST_ROW_HEIGHT + LIST_ROW_GAP;
}

function sizeSpacer(spacer, rows) {
  // A grid's spacer spans the columns; the row gap after it counts too.
  const height = rows * listView.rowStep - (listView.columns > 1 ? SEARCH_GRID_GAP : 0);
  spacer.hidden = rows <= 0;
  spacer.style.height = `${Math.max(0, height)}px`;
}

function markListRow(row, active) {
  row.classList.toggle('active', active);
  row.setAttribute('aria-selected', active ? 'true' : 'false');
  if (active) el.sidebarList.setAttribute('aria-activedescendant', row.id);
}

// Draws the rows in view (and the buffer) of a virtual list. Rows that stay
// are kept, so their pictures do not reload while scrolling.
function renderListWindow(force = false) {
  if (!listView.virtual || listView.bottom?.parentElement !== el.sidebarList) return;
  if (!listView.rowStep) listView.rowStep = measureListRow();
  const { columns, count, rowStep } = listView;
  const rows = Math.ceil(count / columns);
  const scrollTop = el.sidebarList.scrollTop || 0;
  const height = el.sidebarList.clientHeight || 0;
  const firstRow = Math.max(0, Math.floor((scrollTop - LIST_PADDING_TOP) / rowStep) - VIRTUAL_LIST_BUFFER_ROWS);
  const lastRow = Math.min(rows - 1, Math.ceil((scrollTop + height) / rowStep) + VIRTUAL_LIST_BUFFER_ROWS);
  const first = firstRow * columns;
  const end = Math.min(count, (lastRow + 1) * columns);
  if (!force && first === listView.first && end === listView.end) return;

  const kept = new Map();
  for (const [index, node] of listView.nodes) {
    if (index >= first && index < end && !force) kept.set(index, node);
    else node.remove();
  }
  // From the end backwards, each new row goes before the next drawn one.
  let anchor = listView.bottom;
  for (let index = end - 1; index >= first; index--) {
    let node = kept.get(index);
    if (!node) {
      node = listView.render(index);
      el.sidebarList.insertBefore(node, anchor);
      kept.set(index, node);
      if (index === listView.active) markListRow(node, true);
    }
    anchor = node;
  }
  Object.assign(listView, { nodes: kept, first, end });
  sizeSpacer(listView.top, firstRow);
  sizeSpacer(listView.bottom, rows - 1 - lastRow);
  if (!kept.has(listView.active)) el.sidebarList.removeAttribute('aria-activedescendant');
}

// Measures the rows again after a resize and keeps the same rows in view:
// Windows' scrollbar appears with the first rows and makes tiles a few
// pixels lower, which adds up to many rows far down a list.
function remeasureListRows() {
  const { rowStep } = listView;
  const rowsAbove = rowStep > 0 ? (el.sidebarList.scrollTop || 0) / rowStep : 0;
  listView.rowStep = 0;
  renderListWindow(true);
  if (rowStep > 0 && listView.rowStep !== rowStep) {
    el.sidebarList.scrollTop = rowsAbove * listView.rowStep;
    renderListWindow();
  }
}

// The element of row `index` when it is drawn.
function listElement(index) {
  if (index < 0) return null;
  if (listView.virtual) return listView.nodes.get(index) || null;
  const row = el.sidebarList.children[index];
  return row?.getAttribute?.('role') === 'option' ? row : null;
}

function setActiveListRow(index) {
  const previous = listElement(listView.active);
  if (previous) markListRow(previous, false);
  listView.active = index;
  const row = listElement(index);
  if (row) markListRow(row, true);
  else el.sidebarList.removeAttribute('aria-activedescendant');
}

// `atTop`: the row goes to the top of the view (the A–Z jump), else it
// moves only as far as needed.
function scrollListToIndex(index, atTop = false) {
  if (index < 0) return;
  if (!listView.virtual) {
    listElement(index)?.scrollIntoView?.({ block: atTop ? 'start' : 'nearest' });
    return;
  }
  const list = el.sidebarList;
  const top = LIST_PADDING_TOP + Math.floor(index / listView.columns) * listView.rowStep;
  const bottom = top + listView.rowStep - listRowGap();
  if (atTop || top < list.scrollTop) list.scrollTop = top - LIST_PADDING_TOP;
  else if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight + LIST_PADDING_TOP;
  renderListWindow();
}

// A page of a virtual list: the rows that fit in view.
function virtualListPageSize() {
  return listView.virtual ? Math.max(1, Math.floor(el.sidebarList.clientHeight / listView.rowStep)) : 0;
}

el.sidebarList.addEventListener('scroll', () => {
  if (!listView.virtual || listView.frame !== null) return;
  listView.frame = requestAnimationFrame(() => {
    listView.frame = null;
    renderListWindow();
  });
});
