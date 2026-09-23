// Console frames (optional frame pack, system/data/frames.json): a photo of
// a console, its pads and a TV, drawn around the game with the TV enlarged.
// The photo is one flat picture, so it is drawn as layers of the same image
// (nothing is edited):
//
//   patch   behind  mirrored pieces of the TV that fill the holes left where
//                   objects stood in front of it
//   tv      behind  the TV box, scaled up about its bottom centre, with the
//                   objects in front of it cut out
//   screen          the game (not a layer: the host places the iframe there)
//   glass   over    the picture's own screen glass, faint, over the game:
//                   its reflections keep the game from looking pasted on
//   front   before  everything else at its original size: console, pads,
//                   accessories, and the parts of them that overlap the TV
//
// Geometry is in image pixels: tv [x, y, w, h], screen [x, y, w, h],
// content [x, y, w, h] (the visible picture), occluders (polygons
// [[x, y], …] of objects in front of the TV) and remove (boxes of objects
// left out, e.g. cartridges that would stand in front of the screen).
(function exposeConsoleFrames(root, factory) {
  'use strict';

  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.LobbyConsoleFrames = api;
}(typeof globalThis !== 'undefined' ? globalThis : this, function createConsoleFramesApi() {
  'use strict';

  const DEFAULT_SCALE = 1.7;
  // The frame's own TV is cut out this much wider than its box, so no
  // anti-aliased edge of it is left inside the enlarged screen.
  const TV_CUT_MARGIN = 3;
  // A handheld is shown at its photographed size: it is its own frame.
  const HANDHELD_SCALE = 1;

  function bbox(points) {
    const xs = points.map(([x]) => x);
    const ys = points.map(([, y]) => y);
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)];
  }

  function intersect(a, b) {
    const x0 = Math.max(a[0], b[0]);
    const y0 = Math.max(a[1], b[1]);
    const x1 = Math.min(a[0] + a[2], b[0] + b[2]);
    const y1 = Math.min(a[1] + a[3], b[1] + b[3]);
    return x1 > x0 && y1 > y0 ? [x0, y0, x1 - x0, y1 - y0] : null;
  }

  function round(value) {
    return Math.round(value * 100) / 100;
  }

  // An SVG alpha mask over a box: the box with `holes` removed (their union:
  // overlapping holes stay holes) and `shapes` added back. Coordinates are
  // box-relative.
  function maskUrl(box, { holes = [], shapes = [] }) {
    const [bx, by, bw, bh] = box;
    const pts = (points) => points.map(([x, y]) => `${round(x - bx)},${round(y - by)}`).join(' ');
    const polygons = (list, fill) => list.map((points) => `<polygon fill='${fill}' points='${pts(points)}'/>`).join('');
    const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 ${bw} ${bh}' preserveAspectRatio='none'>` +
      `<mask id='m' maskUnits='userSpaceOnUse' x='0' y='0' width='${bw}' height='${bh}'>` +
      `<rect width='${bw}' height='${bh}' fill='#fff'/>${polygons(holes, '#000')}</mask>` +
      `<rect width='${bw}' height='${bh}' fill='#fff' mask='url(#m)'/>${polygons(shapes, '#fff')}` +
      '</svg>';
    return `url("data:image/svg+xml;utf8,${encodeURIComponent(svg)}")`;
  }

  function covers(outer, inner) {
    return inner[0] >= outer[0] && inner[1] >= outer[1] &&
      inner[0] + inner[2] <= outer[0] + outer[2] && inner[1] + inner[3] <= outer[1] + outer[3];
  }

  function grow([x, y, w, h], by) {
    return [x - by, y - by, w + 2 * by, h + 2 * by];
  }

  function rectPoints([x, y, w, h]) {
    return [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
  }

  // Returns { canvas, screen, layers: [{ kind, image, src, dest, mirror, mask, cut }] }
  // with every box in image pixels; the canvas is the union of the scaled TV
  // and the rest of the picture. `image` says which picture a layer shows:
  // 'frame', or 'tv' when the TV comes from another frame (options.tvFrame,
  // e.g. the NES TV for every system). A borrowed TV keeps its own size (its
  // frame's scale), stands where the frame's own TV stood (bottom centres
  // aligned) and is never smaller than the own TV, which it replaces.
  // `mask` is the CSS mask of a layer; `cut` the same as polygons in image
  // pixels ({ holes, shapes }), for tools that draw frames themselves.
  function layout(frame, { tvFrame = null } = {}) {
    const source = tvFrame && tvFrame !== frame ? tvFrame : frame;
    const borrowed = source !== frame;
    const scaleOf = (entry) => {
      if (Number.isFinite(entry.scale) && entry.scale > 0) return entry.scale;
      return entry.handheld ? HANDHELD_SCALE : DEFAULT_SCALE;
    };
    const [tx, ty, tw, th] = source.tv;
    const [fx, fy, fw, fh] = frame.tv;
    const scale = borrowed ? Math.max(scaleOf(source), fw / tw, fh / th) : scaleOf(frame);
    const fromX = tx + tw / 2;
    const fromY = ty + th;
    const toX = fx + fw / 2;
    const toY = fy + fh;
    const place = ([x, y, w, h]) => [toX + (x - fromX) * scale, toY + (y - fromY) * scale, w * scale, h * scale];
    const image = borrowed ? 'tv' : 'frame';
    // An occluder is a polygon, or { points, patch: [x, y] } when the
    // mirrored side of the TV is covered too and the hole is filled from
    // another place instead.
    const occludersOf = (entry) => (Array.isArray(entry.occluders) ? entry.occluders : [])
      .map((item) => (Array.isArray(item) ? { points: item, patch: null } : item));
    const sourceOccluders = occludersOf(source);
    const sourcePolygons = sourceOccluders.map((entry) => entry.points);
    const tvDest = place(source.tv);

    const layers = [];
    for (const { points, patch } of sourceOccluders) {
      const hole = intersect(bbox(points), source.tv);
      if (!hole) continue;
      if (patch) {
        layers.push({ kind: 'patch', image, src: [patch[0], patch[1], hole[2], hole[3]], dest: place(hole), mirror: false, mask: null, cut: null });
        continue;
      }
      // The same band on the opposite side of the TV, mirrored.
      const mirroredX = tx + tx + tw - (hole[0] + hole[2]);
      layers.push({ kind: 'patch', image, src: [mirroredX, hole[1], hole[2], hole[3]], dest: place(hole), mirror: true, mask: null, cut: null });
    }
    const tvCut = sourcePolygons.length ? { holes: sourcePolygons, shapes: [] } : null;
    layers.push({
      kind: 'tv', image, src: [...source.tv], dest: tvDest, mirror: false,
      mask: tvCut ? maskUrl(source.tv, tvCut) : null, cut: tvCut,
    });
    const screen = place(source.screen);
    layers.push({ kind: 'glass', image, src: [...source.screen], dest: screen, mirror: false, mask: null, cut: null });
    // A handheld frame is the device itself (content = TV box), so there is
    // nothing left to draw in front of the screen.
    if (!covers(frame.tv, frame.content)) {
      const frontCut = {
        holes: [rectPoints(grow(frame.tv, TV_CUT_MARGIN)), ...(Array.isArray(frame.remove) ? frame.remove : []).map(rectPoints)],
        shapes: occludersOf(frame).map((entry) => entry.points),
      };
      layers.push({
        kind: 'front',
        image: 'frame',
        src: [...frame.content],
        dest: [...frame.content],
        mirror: false,
        mask: maskUrl(frame.content, frontCut),
        cut: frontCut,
      });
    }

    // Parts of the picture drawn in front of the game, e.g. the DS hinge over
    // the gap the core leaves between the two screens.
    for (const box of Array.isArray(frame.overlays) ? frame.overlays : []) {
      layers.push({ kind: 'front', image: 'frame', src: [...box], dest: place(box), mirror: false, mask: null, cut: null });
    }

    const boxes = [tvDest, frame.content];
    const x0 = Math.min(...boxes.map((b) => b[0]));
    const y0 = Math.min(...boxes.map((b) => b[1]));
    const x1 = Math.max(...boxes.map((b) => b[0] + b[2]));
    const y1 = Math.max(...boxes.map((b) => b[1] + b[3]));
    return { canvas: [x0, y0, x1 - x0, y1 - y0], screen, layers };
  }

  // The frame whose TV a shared-TV choice uses. `tvAlias` points a choice at
  // another picture of the same television with less standing in front of it
  // (what is in front is cut out of a borrowed TV and would be exposed).
  function tvFrameFor(manifest, choice) {
    const alias = manifest?.tvAlias?.[choice] || choice;
    return frameFor(manifest, alias);
  }

  // The frame for a Lobby240p folder ID, or null.
  function frameFor(manifest, systemId) {
    if (!manifest || typeof manifest.frames !== 'object') return null;
    for (const [key, frame] of Object.entries(manifest.frames)) {
      if (key === systemId || (Array.isArray(frame.systems) && frame.systems.includes(systemId))) return { key, ...frame };
    }
    return null;
  }

  return Object.freeze({ DEFAULT_SCALE, layout, frameFor, tvFrameFor, maskUrl });
}));
