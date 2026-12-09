// object-limbs: an object (an envelope) with puzzle tabs, a face on a lid that opens,
// and a secret inside that rises out of its mouth. Parametric: width, height, the bottom notch,
// the cross lines and the inner secret (and its size) are body parameters in mascot.json.
// No arms: the tabs are part of the envelope's outline and never move. A raised "arm" channel
// (wave, hop…) flattens its tab into the side edge and raises that side's top corner into a
// rounded finger, part of the lid's outline.
import type { Anatomy, Built } from '../../kit/character.js';
import { browSet, eyeModel, faceInks, mouthSet, type BrowSet, type EyeSet, type MouthSet } from '../../kit/faces/index.js';
import { markParts, renderMarks } from '../../kit/faces/marks.js';
import { DEFAULT_FORM, isDefaultForm, scales, snapTo, type Form } from '../../kit/form.js';
import { blendPaths, mapPoints, parse, toD, type PathSpec, type Seg } from '../../kit/morph.js';
import { lerp, wave } from '../../kit/motion.js';
import type { Part, Shape } from '../../kit/rig.js';
import type { Painter } from '../../kit/style.js';
import type { AnatomyContract, MascotSpec } from '../../kit/spec.js';
import type { ActionSpec } from '../../kit/timeline.js';

type P = [number, number];
const det = (s: Shape): Shape => ({ ...s, kind: 'detail' });
const r = (n: number) => Math.round(n * 100) / 100;

// A puzzle tab as a stretch of the pocket's side edge: x outwards from the edge, y from the
// middle of the side, walked top to bottom. The knob grows out of the edge through a narrow neck,
// with no straight wrist. Same commands with a thumb, so it morphs (thumbs-up).
const TAB_REST = parse('M0 -7C4 -7 1 -16 12 -16C14 -16 18 -16 20 -16C27 -16 32 -9 32 0C32 9 26 16 16 16C5 16 4 7 0 7');
const TAB_THUMB = parse('M0 -7C4 -7 1 -16 12 -16C9 -36 16 -40 20 -16C27 -16 32 -9 32 0C32 9 26 16 16 16C5 16 4 7 0 7');
/** Half the tab's neck, where it leaves the edge. */
const TAB_NECK = 7;

/** The same open path walked the other way (M, L and C only). */
function reverseOpen(spec: PathSpec): Seg[] {
  const ends: P[] = [];
  for (const sg of spec) if (sg[0] !== 'Z') ends.push([sg[sg.length - 2] as number, sg[sg.length - 1] as number]);
  const out: Seg[] = [['M', ends[ends.length - 1][0], ends[ends.length - 1][1]]];
  for (let i = spec.length - 1; i >= 1; i--) {
    const sg = spec[i], to = ends[i - 1];
    if (sg[0] === 'C') out.push(['C', sg[3], sg[4], sg[1], sg[2], to[0], to[1]]);
    else out.push(['L', to[0], to[1]]);
  }
  return out;
}

/**
 * The tab's stretch of edge in pocket coordinates, flattened into the edge by `flat` (1 = gone).
 * side 1: the right edge, walked down; side -1: the left edge, walked up.
 */
function tabEdge(thumb: number, flat: number, ts: number, x0: number, midY: number, side: 1 | -1): string {
  const f = 1 - flat;
  let spec: PathSpec = mapPoints(blendPaths(TAB_REST, [[TAB_THUMB, thumb]]), (_, x, y) => [x0 + side * x * f * ts, midY + y * ts]);
  if (side < 0) spec = reverseOpen(spec);
  return toD(spec).replace(/^M/, 'L');
}

const K = 0.5523;
const ellipse = (a: number, b: number) =>
  parse(`M0 ${-b}C${K * a} ${-b} ${a} ${-K * b} ${a} 0C${a} ${K * b} ${K * a} ${b} 0 ${b}C${-K * a} ${b} ${-a} ${K * b} ${-a} 0C${-a} ${-K * b} ${-K * a} ${-b} 0 ${-b}Z`);
const EYE = ellipse(6, 9);
const EYE_SHUT = ellipse(6.5, 1.3);
const EYE_HAPPY = parse('M0 -5C4.5 -5 7.5 -1 7.5 3C6 3 4 -1.5 0 -1.5C-4 -1.5 -6 3 -7.5 3C-7.5 -1 -4.5 -5 0 -5Z');
const INNER = 'M-16 -12L-5 -12C-8 -26 8 -26 5 -12L16 -12L16 2L22 2C28 2 28 12 22 12L16 12L16 16L-16 16L-16 12L-22 12C-28 12 -28 2 -22 2L-16 2Z';
// A raised arm: the lid's top corner rises into a rounded finger, part of the lid's own outline
// (so it shares the envelope's edge: no joint, no seam). Local to the corner, x outwards from the
// side edge, y up from the top edge (negative). Always the same commands, so it can be set every
// frame and boil.
/** Width of the finger and its height when fully raised, at tab scale 1. */
const FINGER_W = 24, FINGER_H = 30;
/** Paper takes a moment to lift: the finger grows at most this fast (whole finger per ms). */
const RAISE_RATE = 1 / 140;
/** The tab flattens at most this fast (whole tab per ms), so a fast raise does not pop. */
const FLAT_RATE = 1 / 120;
const raiseState = new WeakMap<object, { t: number; R: number; L: number; fR: number; fL: number }>();
interface Finger { inner: P; innerTop: P; c1: P; c2: P; mid: P; c3: P; c4: P; outerTop: P; lean: P }
/** The finger raised to u (0 = flat into the top edge, 1 = fully up), rocked outwards by rock°. */
export function finger(u: number, rock: number, ts: number): Finger {
  const fw = FINGER_W * ts, h = FINGER_H * ts * u;
  const rx = fw / 2, ry = Math.min(rx, h), cx = -rx;
  const a = (rock * Math.PI) / 180, ca = Math.cos(a), sa = Math.sin(a);
  // the finger rocks from the middle of its base; its base stays on the top edge
  const rot = (x: number, y: number): P => [cx + (x - cx) * ca - y * sa, (x - cx) * sa + y * ca];
  const yt = -h + ry;
  const innerTop = rot(-fw, yt), outerTop = rot(0, yt);
  // toward which the rounded outer corner of a form turns: along the top edge at rest, up the finger raised
  const e = Math.min(1, h / rx);
  return {
    inner: [-fw, 0], innerTop,
    c1: rot(-fw, yt - K * ry), c2: rot(cx - K * rx, -h), mid: rot(cx, -h),
    c3: rot(cx + K * rx, -h), c4: rot(0, yt - K * ry), outerTop,
    lean: [lerp(-fw, outerTop[0], e), lerp(0, outerTop[1], e)],
  };
}

/** How far the secret reaches above (its knob) and below its origin, at size 1. */
const INNER_UP = 23, INNER_DOWN = 16;
/** The secret's path at size s: the path is scaled, not the group, so its outline keeps its width. */
const innerPath = (s: number) => INNER.replace(/-?\d+(\.\d+)?/g, (n) => String(r(Number(n) * s)));

export const contract: AnatomyContract = {
  name: 'object-limbs',
  channels: [
    'body.x', 'body.y', 'body.sx', 'body.sy', 'body.rot',
    'armR.rot', 'armR.long', 'armR.thumb', 'armL.rot', 'armL.long', 'armL.thumb',
    'look.x', 'look.y', 'look.w', 'eyes.open', 'eyes.happy', 'eyes.scale',
    'lid', 'inner', 'inner.look', 'face.blush',
  ],
  palette: ['ink', 'body', 'inside', 'accent', 'cheek', 'prop', 'glow', 'eye', 'line'],
  required: ['body'],
  contrastPairs: [['eye', 'body']],
  body: { width: 'number', height: 'number', notch: 'number', crossLines: 'boolean', inner: 'boolean', innerScale: 'number', line: 'number' },
  builtins: ['wave', 'hop', 'look-around', 'stretch', 'notice', 'surprise'],
};

const ENV1 = (ms: number): [number, number][] => [[0, 1], [ms, 1]];

/** Built-in actions every object-limbs mascot gets. Raise an arm with a negative `rot`. */
export const builtins: ActionSpec[] = [
  {
    name: 'wave', duration: 2600, weight: 3,
    tracks: [
      { ch: 'armR.rot', keys: [[0, -100], [2600, -100]], osc: { amp: 20, period: 560 } },
      { ch: 'eyes.happy', keys: [[0, 0.7], [2600, 0.7]] },
      { ch: 'body.rot', keys: [[0, -2.5], [2600, -2.5]] },
      { ch: 'look.x', op: 'set', keys: [[0, 0.2], [2600, 0.2]] },
      { ch: 'look.y', op: 'set', keys: [[0, -0.1], [2600, -0.1]] },
      { ch: 'look.w', keys: ENV1(2600) },
    ],
  },
  {
    name: 'hop', duration: 1700, weight: 2,
    jumps: [{ at: 300, air: 420, height: 24 }],
    tracks: [
      { ch: 'armR.rot', env: false, keys: [[0, 0], [250, 0], [400, -85], [700, -85], [1000, 0], [1700, 0]] },
      { ch: 'armL.rot', env: false, keys: [[0, 0], [250, 0], [400, -85], [700, -85], [1000, 0], [1700, 0]] },
      { ch: 'eyes.happy', keys: ENV1(1700) },
      { ch: 'prop.sparkles', op: 'set', curve: 'linear', keys: [[0, -1], [299, -1], [300, 0], [1300, 1], [1301, -1], [1700, -1]] },
    ],
  },
  {
    name: 'look-around', duration: 2600, weight: 3,
    tracks: [
      { ch: 'look.x', op: 'set', keys: [[0, 0], [400, -1], [1100, -1], [1500, 1], [2200, 1], [2600, 0]] },
      { ch: 'look.y', op: 'set', keys: [[0, 0.1], [2600, 0.1]] },
      { ch: 'look.w', keys: ENV1(2600) },
      { ch: 'eyes.open', op: 'min', keys: [[0, 1], [250, 0.75], [2350, 0.75], [2600, 1]] },
      { ch: 'body.rot', keys: [[0, 0], [400, -2], [1100, -2], [1500, 2], [2200, 2], [2600, 0]] },
    ],
  },
  {
    name: 'stretch', duration: 2400, weight: 1.5,
    tracks: [
      { ch: 'body.sy', op: 'mul', keys: [[0, 1], [600, 1.12], [1500, 1.12], [1800, 0.964], [2100, 1.012], [2400, 1]] },
      { ch: 'body.sx', op: 'mul', keys: [[0, 1], [600, 0.93], [1500, 0.93], [1800, 1.021], [2100, 0.993], [2400, 1]] },
      { ch: 'armR.rot', keys: [[0, 0], [600, -80], [1500, -80], [1800, 0], [2400, 0]] },
      { ch: 'armL.rot', keys: [[0, 0], [600, -80], [1500, -80], [1800, 0], [2400, 0]] },
      { ch: 'eyes.open', op: 'min', keys: [[0, 1], [600, 0.1], [1500, 0.1], [1800, 1], [2400, 1]] },
      { ch: 'body.rot', osc: { amp: 2, period: 1200, window: [300, 1600] } },
    ],
  },
  {
    name: 'notice', duration: 1900,
    jumps: [{ at: 250, air: 260, height: 8 }],
    tracks: [
      { ch: 'eyes.scale', op: 'mul', keys: [[0, 1], [250, 1.28], [500, 1], [1900, 1]] },
      { ch: 'armR.rot', keys: [[0, 0], [500, 0], [800, -95], [1900, -95]], osc: { amp: 18, period: 500, window: [500, 1900] } },
      { ch: 'eyes.happy', keys: [[0, 0], [450, 0], [700, 1], [1900, 1]] },
    ],
  },
  {
    name: 'surprise', duration: 1500,
    jumps: [{ at: 120, air: 380, height: 30, startle: true }],
    tracks: [
      { ch: 'eyes.scale', op: 'mul', keys: [[0, 1], [450, 1.45], [900, 1], [1500, 1]] },
      { ch: 'armR.rot', keys: [[0, 0], [60, 0], [200, -115], [600, -115], [1000, 0], [1500, 0]] },
      { ch: 'armL.rot', keys: [[0, 0], [60, 0], [200, -115], [600, -115], [1000, 0], [1500, 0]] },
    ],
  },
];

/** Numbers for a form; the default form gives exactly the authored ones. */
interface Geo {
  custom: boolean;
  W: number; H: number; hw: number; top: number; bot: number; vy: number; flapH: number; midY: number; k: number;
  notch: number;
  /** Corner radius of the envelope (0 = sharp, as authored). */
  rc: number;
  vbW: number; rootX: number; rootY: number; vbTop: number;
  /** Scale of the tabs and the fingers (they only shrink with a smaller envelope). */
  ts: number;
  /** Scale of the face features (the envelope is all head). */
  F: number;
}

function geometry(spec: MascotSpec, form: Form): Geo {
  const b = spec.body ?? {};
  const Wa = (b.width as number) ?? 148, Ha = (b.height as number) ?? 96;
  const notchA = (b.notch as number) ?? 17;
  const custom = !isDefaultForm(form);
  // The viewBox (and so every prop anchor) stays the authored one in every form.
  const vbW = Wa + 112, rootX = vbW / 2, rootY = 184;
  const topA = -8 - Ha, flapA = Ha * 0.583;
  const vbTop = Math.floor(rootY + topA - flapA - 60);
  if (!custom) {
    const W = Wa, H = Ha, hw = W / 2, top = -8 - H, bot = -8, vy = top + H * 0.583, flapH = vy - top;
    return {
      custom, W, H, hw, top, bot, vy, flapH, midY: (top + bot) / 2 - 2, k: W / 148, notch: notchA, rc: 0,
      vbW, rootX, rootY, vbTop, ts: 1, F: 1,
    };
  }
  const S = scales(form);
  const g = (v: number) => snapTo(form, v);
  // The envelope fits inside its authored box (so props never land on it): a taller aspect
  // narrows it, a flatter one lowers it. A bigger head shows as bigger features and shorter arms.
  const s = Math.min(1, S.head);
  const hw = g((Wa * s) / Math.max(1, S.aspect) / 2), W = 2 * hw;
  const H = g(Ha * s * Math.min(1, S.aspect));
  const top = -8 - H, bot = -8, vy = top + g(H * 0.583), flapH = vy - top;
  const midY = g((top + bot) / 2 - 2);
  const rc = form.corners > 0.5 ? (form.corners - 0.5) * 2 * Math.min(hw, H) * 0.22 : 0;
  const F = S.head;
  // The tabs keep their authored shape in every form; they only shrink with a smaller envelope.
  const ts = Math.min(1, W / Wa);
  return {
    custom, W, H, hw, top, bot, vy, flapH, midY, k: W / 148, notch: g(notchA * Math.min(1, W / Wa)), rc,
    vbW, rootX, rootY, vbTop, ts, F,
  };
}

interface Instance {
  geo: Geo; eyes: EyeSet; brows: BrowSet; mouth: MouthSet; marks: Form['marks'];
}
const instances = new WeakMap<Painter, Instance>();
/** Where the secret sits hidden (inner = 0) and fully out (inner = 1), and its size. */
interface Secret { rest: number; out: number; size: number }
const secrets = new WeakMap<Painter, Secret>();

const pt = (p: P) => `${r(p[0])} ${r(p[1])}`;
const toward = (a: P, b: P, dist: number): P => {
  const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1;
  const s = Math.min(dist, l / 2) / l;
  return [a[0] + dx * s, a[1] + dy * s];
};
/** The corner at p between prev and next, rounded by rad. */
const corner = (prev: P, p: P, next: P, rad: number) => (rad > 0 ? `L${pt(toward(p, prev, rad))}Q${pt(p)} ${pt(toward(p, next, rad))}` : `L${pt(p)}`);

/** A flap-shaped triangle with its top edge at y0 and rounded top corners. */
function tri(G: Geo, y0: number): string {
  const a: P = [-G.hw, y0], b: P = [G.hw, y0], c: P = [0, y0 + G.flapH];
  return `M0 ${r(y0)}${corner(a, b, c, G.rc)}${corner(b, c, a, 0)}${corner(c, a, b, G.rc)}Z`;
}

/**
 * The pocket (the envelope's front), its outer corners rounded by G.rc, with the two tabs as part
 * of its side edges. Always the same commands for one geometry, so it can be set every frame.
 */
function pocketPath(G: Geo, notchD: string, tabR: string, tabL: string): string {
  const { hw, top, bot, vy, rc } = G;
  const TL: P = [-hw, top], V: P = [0, vy], TR: P = [hw, top], BR: P = [hw, bot], BL: P = [-hw, bot];
  return `M${pt([-hw, G.midY + TAB_NECK * G.ts])}${tabL}${corner(BL, TL, V, rc)}${corner(TL, V, TR, 0)}${corner(V, TR, BR, rc)}${tabR}${corner(TR, BR, BL, rc)}${notchD}${corner(BR, BL, TL, rc)}Z`;
}
/**
 * The front lid (a flap from its top edge at y 0 down to its tip), its top corners rounded by
 * G.rc, each corner rising into a finger. Always the same commands for one geometry.
 */
export function lidPath(G: Pick<Geo, 'hw' | 'flapH' | 'rc'>, fR: Finger, fL: Finger): string {
  const { hw, flapH, rc } = G;
  const R = (q: P): P => [hw + q[0], q[1]], L = (q: P): P => [-hw - q[0], q[1]];
  const TR: P = [hw, 0], TL: P = [-hw, 0], tip: P = [0, flapH];
  const c = (a: P, b: P, d: P) => `C${pt(a)} ${pt(b)} ${pt(d)}`;
  return `M0 0L${pt(R(fR.inner))}L${pt(R(fR.innerTop))}${c(R(fR.c1), R(fR.c2), R(fR.mid))}${c(R(fR.c3), R(fR.c4), R(fR.outerTop))}`
    + `${corner(R(fR.lean), TR, tip, rc)}${corner(TR, tip, TL, 0)}${corner(tip, TL, L(fL.lean), rc)}`
    + `L${pt(L(fL.outerTop))}${c(L(fL.c4), L(fL.c3), L(fL.mid))}${c(L(fL.c2), L(fL.c1), L(fL.innerTop))}L${pt(L(fL.inner))}Z`;
}
/** Per mascot instance: the pocket for a pose of the tabs, and the lid for a pose of the fingers. */
const pockets = new WeakMap<Painter, { at: (thR: number, flR: number, thL: number, flL: number) => Seg[]; lid: (uR: number, rR: number, uL: number, rL: number) => Seg[] }>();

function build(spec: MascotSpec, paint: Painter, form: Form = DEFAULT_FORM): Built {
  const b = spec.body ?? {};
  const G = geometry(spec, form);
  const { W, H, notch, hw, top, bot, vy, flapH, midY, k, vbW, rootX, rootY, vbTop } = G;
  const line = ((b.line as number) ?? 5.5) / 5.5;
  const cross = b.crossLines !== false, hasInner = b.inner !== false;
  const notchD = notch > 0 ? `L${r(notch)} ${bot}C${r(notch)} ${r(bot - notch * 1.35)} ${r(-notch)} ${r(bot - notch * 1.35)} ${r(-notch)} ${bot}` : '';
  const pocketAt = (thR: number, flR: number, thL: number, flL: number) =>
    parse(pocketPath(G, notchD, tabEdge(thR, flR, G.ts, hw, midY, 1), tabEdge(thL, flL, G.ts, -hw, midY, -1)));
  const lidAt = (uR: number, rR: number, uL: number, rL: number) => parse(lidPath(G, finger(uR, rR, G.ts), finger(uL, rL, G.ts)));
  pockets.set(paint, { at: pocketAt, lid: lidAt });
  const pocket = toD(pocketAt(0, 0, 0, 0));
  const flap = G.custom ? tri(G, 0) : `M${-hw} 0L${hw} 0L0 ${r(flapH)}Z`;
  const lidFront = toD(lidAt(0, 0, 0, 0));
  const back = G.custom ? tri(G, top) : `M${-hw} ${top}L${hw} ${top}L0 ${r(vy)}Z`;
  const cx = hw * 0.35, cy = top + flapH * (1 - cx / hw);
  const root = (children: Part[]): Part => ({ id: 'root', at: [rootX, rootY], children });
  const ink = paint.outline(line);
  const lw = paint.lineWidth(5.5 * line);
  const eye = (side: 'L' | 'R'): Part => ({
    id: `eye${side}`, at: [side === 'L' ? -13 * k : 13 * k, 0], shapes: [
      det({ pathRef: `eye${side}`, fill: paint.flat('eye') }),
      ...(paint.shine ? [det({ el: { tag: 'circle', attrs: { cx: -1.8, cy: -3.4, r: 2, fill: paint.flat('shine') } }, ref: 'shine' })] : []),
    ],
  });

  // Face. The default form keeps the authored eyes; a form brings its eye, mouth and brow models.
  let eyesPart: Part = { id: 'eyes', at: [0, r(flapH * 0.34)], children: [eye('L'), eye('R')] };
  const lidExtra: Part[] = [];
  let marks: { face: Part[]; behind: Part[] } = { face: [], behind: [] };
  const crossFrom = (p: P, to: P) => (G.custom && G.rc ? toward(p, to, G.rc * 0.4) : p);
  if (G.custom) {
    const fs = G.F * form.face.scale;
    const eyes = eyeModel(form.eyes).make(6 * fs, 9 * fs, paint);
    const brows = browSet(form.brows, eyes.rx, eyes.ry, faceInks(paint).line);
    const ms = G.F * form.face.mouth;
    const mouth = mouthSet(form.mouth, ms);
    const g = (v: number) => snapTo(form, v);
    const eyeX = g(13 * form.face.spacing * Math.max(k, fs ** 0.6));
    // The eyes sit on the lid; big eyes (and brows) are pushed down so they stay on it.
    const room = form.brows === 'none' ? eyes.ry * 1.2 + 2 : eyes.ry * 1.75 + 3;
    const eyeY = g(Math.max(room, flapH * 0.34 + form.face.y * 9 * fs));
    const mouthY = g(Math.min(flapH - 9 * ms, eyeY + eyes.ry + 5 * ms));
    const browParts = (['L', 'R'] as const).map((sd) => brows.part(sd, [(sd === 'L' ? -1 : 1) * eyeX, -eyes.ry * 1.38 - 1.5])).filter((x): x is Part => !!x);
    eyesPart = { id: 'eyes', at: [0, eyeY], children: [eyes.part('L', [-eyeX, 0]), eyes.part('R', [eyeX, 0]), ...browParts] };
    lidExtra.push(mouth.part([0, mouthY], paint.flat('eye')));
    marks = markParts(form.marks, {
      sweat: [hw * 0.84, top + H * 0.2, 4.6 * G.F],
      cheeks: [[r(-hw * 0.6), r(bot - H * 0.333)], [r(hw * 0.6), r(bot - H * 0.333)]],
      speed: [hw * 0.55, bot + 6],
    }, paint);
    instances.set(paint, { geo: G, eyes, brows, mouth, marks: form.marks });
  }

  // The secret rises out of the mouth: hidden with its knob just under the V of the pocket,
  // fully out with its base on the top edge. A clip at the V keeps it from showing anywhere
  // below the mouth (through the bottom notch, or under the pocket's edges).
  const ss = (b.innerScale as number) ?? 1;
  const ol = 5.5 * line * 0.64;
  secrets.set(paint, { rest: vy + INNER_UP * ss + ol, out: top - INNER_DOWN * ss - ol / 2, size: ss });
  const e = (cx: number, cy: number, rx: number, ry: number, fill: string, ref: string) =>
    det({ el: { tag: 'ellipse', attrs: { cx: r(cx * ss), cy: r(cy * ss), rx: r(rx * ss), ry: r(ry * ss), fill } }, ref });
  const big = ss > 1.2;
  const innerShapes: Shape[] = big
    ? [
      { d: innerPath(ss), fill: paint.fill('accent'), ref: 'inner' },
      e(-12, 3.5, 3, 1.7, paint.flat('cheek'), 'innerEye'),
      e(12, 3.5, 3, 1.7, paint.flat('cheek'), 'innerEye'),
      e(-6.5, -3, 3.2, 4.6, paint.flat('eye'), 'innerEye'),
      e(6.5, -3, 3.2, 4.6, paint.flat('eye'), 'innerEye'),
      ...(paint.shine ? [e(-7.4, -4.6, 1.1, 1.1, paint.flat('shine'), 'innerEye'), e(5.6, -4.6, 1.1, 1.1, paint.flat('shine'), 'innerEye')] : []),
    ]
    : [
      { d: innerPath(ss), fill: paint.fill('accent'), ref: 'inner' },
      e(-6, 1, 3, 4.5, paint.flat('eye'), 'innerEye'),
      e(6, 1, 3, 4.5, paint.flat('eye'), 'innerEye'),
    ];

  return {
    viewBox: `0 ${vbTop} ${vbW} ${220 - vbTop}`,
    rootAt: [rootX, rootY],
    stage: [rootX, rootY + top / 2, W * 0.62],
    label: `${spec.title} mascot`,
    layers: [
      { outline: null, root: { id: 'shadow', at: [rootX, rootY + 4], shapes: [det({ el: { tag: 'ellipse', attrs: { rx: hw - 2, ry: 6, fill: paint.shadow } }, ref: 'shadow' })] } },
      ...(marks.behind.length ? [{ outline: null, root: root(marks.behind) }] : []),
      {
        outline: ink,
        root: root([
          { shapes: [{ d: back, fill: paint.fill('inside') }] },
          { id: 'lidB', at: [0, top], shapes: [{ d: flap, fill: paint.fill('inside') }] },
        ]),
      },
      ...(hasInner ? [{
        outline: paint.outline(line * 0.64),
        root: root([{
          clipRect: [-vbW, r(vy - 2 * vbW), 2 * vbW, 2 * vbW],
          children: [{ id: 'inner', children: [{ id: 'innerBody', shapes: innerShapes }] }],
        }]),
      }] : []),
      {
        outline: ink,
        root: root([
          {
            data: { body: '' },
            shapes: [
              // the tabs are part of this outline: no joint, nothing behind
              { pathRef: 'pocket', d: pocket, fill: paint.fill('body') },
              ...(cross ? [
                det({ d: `M${G.custom ? pt(crossFrom([-hw, bot], [-cx, cy])) : `${-hw} ${bot}`}L${r(-cx)} ${r(cy)}`, stroke: paint.flat('line'), width: lw }),
                det({ d: `M${G.custom ? pt(crossFrom([hw, bot], [cx, cy])) : `${hw} ${bot}`}L${r(cx)} ${r(cy)}`, stroke: paint.flat('line'), width: lw }),
              ] : []),
              det({ el: { tag: 'ellipse', attrs: { cx: r(-hw * 0.6), cy: r(bot - H * 0.333), rx: 9, ry: 5, fill: paint.flat('cheek') } }, ref: 'blush' }),
              det({ el: { tag: 'ellipse', attrs: { cx: r(hw * 0.6), cy: r(bot - H * 0.333), rx: 9, ry: 5, fill: paint.flat('cheek') } }, ref: 'blush' }),
            ],
          },
        ]),
      },
      {
        outline: ink,
        root: root([{
          id: 'lidF', at: [0, top], shapes: [
            { pathRef: 'lid', d: lidFront, fill: paint.fill('body') },
            // without an outline the lid's edges would vanish into the pocket: draw them
            ...(ink ? [] : [det({
              d: G.custom
                ? `M${pt(toward([-hw, 0], [0, flapH], G.rc))}L0 ${r(flapH)}L${pt(toward([hw, 0], [0, flapH], G.rc))}`
                : `M${-hw} 0L0 ${r(flapH)}L${hw} 0`,
              stroke: paint.flat('line'), width: lw,
            })]),
          ],
          children: [eyesPart, ...lidExtra],
        }]),
      },
      ...(marks.face.length ? [{ outline: null, root: root(marks.face) }] : []),
    ],
  };
}

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const smooth = (t: number) => t * t * (3 - 2 * t);

export const objectLimbs: Anatomy = {
  contract,
  usesForm: true,
  defaults: {
    'body.x': 0, 'body.y': 0, 'body.sx': 1, 'body.sy': 1, 'body.rot': 0,
    'armR.rot': 0, 'armR.long': 0, 'armR.thumb': 0, 'armL.rot': 0, 'armL.long': 0, 'armL.thumb': 0,
    'look.x': 0, 'look.y': 0, 'look.w': 0, 'eyes.open': 1, 'eyes.happy': 0, 'eyes.scale': 1,
    lid: 1, inner: 0, 'inner.look': 0, 'face.blush': 0,
  },
  builtins,
  springs: {
    'armR.rot': { freq: 3.2, damping: 0.42 },
    'armL.rot': { freq: 3.0, damping: 0.42 },
    'inner.look': { freq: 3, damping: 0.6 },
  },
  build,
  idle(p, t) {
    const br = wave(t, 2600);
    p['body.sy'] = 1 + 0.018 * br;
    p['body.sx'] = 1 - 0.008 * br;
    p['body.rot'] = 1.2 * wave(t, 5200, 0.1);
  },
  render(rig, p, gaze, t, paint) {
    const I = instances.get(paint);
    const G = I?.geo;
    rig.set('root', { x: p['body.x'], y: p['body.y'], rot: p['body.rot'], sx: p['body.sx'], sy: p['body.sy'] });
    const y = p['body.y'];
    rig.set('shadow', { sx: 1 + y * 0.006, sy: 1 + y * 0.006 });
    rig.attr('shadow', 'opacity', 1 + y * 0.012);

    // No arms. The tabs never move: raising an "arm" channel flattens that tab into the side edge
    // and raises the lid's top corner into a finger, part of the lid's outline. A small raise
    // (heart, below about 0.3) or a lowered one (shy, sleepy) changes nothing.
    const pk = pockets.get(paint);
    let st = raiseState.get(rig);
    if (!st) raiseState.set(rig, (st = { t, R: 0, L: 0, fR: 0, fL: 0 }));
    const dt = t - st.t;
    st.t = t;
    // a jump in time (a reset, a seek) snaps; otherwise follow at most at `rate`
    const follow = (prev: number, target: number, rate: number) =>
      dt <= 0 || dt > 250 ? target : prev + Math.max(-dt * rate, Math.min(dt * rate, target - prev));
    const raise = (id: 'R' | 'L', rot: number): [number, number] => {
      const lift = clamp01(-rot / 95);
      const fk = id === 'R' ? 'fR' : 'fL';
      st[fk] = follow(st[fk], smooth(clamp01((lift - 0.3) / 0.25)), FLAT_RATE);
      st[id] = follow(st[id], smooth(clamp01((lift - 0.3) / 0.55)), RAISE_RATE);
      // past fully up, the extra (wave's swing) rocks the finger outwards
      return [st[id], Math.min(8, Math.max(0, -rot - 95) * 0.4)];
    };
    const [uR, rR] = raise('R', p['armR.rot']);
    const [uL, rL] = raise('L', p['armL.rot']);
    // armX.long is kept as a channel so older actions stay valid; it has no effect.
    if (pk) {
      rig.path('pocket', pk.at(p['armR.thumb'], st.fR, p['armL.thumb'], st.fL));
      rig.path('lid', pk.lid(uR, rR, uL, rL));
    }

    rig.set('lidF', { sy: Math.max(p.lid, 0.001) });
    rig.set('lidB', { sy: Math.min(p.lid, -0.001) });
    rig.set('eyes', { x: gaze.x * 5, y: gaze.y * 4 });
    const happy = Math.min(1, p['eyes.happy']);
    const shut = 1 - Math.max(0, Math.min(1, p['eyes.open']));
    if (I) {
      I.eyes.render(rig, p, gaze);
      I.brows.render(rig, p);
      // No mouth channels: the mouth smiles with the happy eyes and opens when they go wide.
      I.mouth.render(rig, { 'mouth.open': clamp01((p['eyes.scale'] - 1) * 2.2), 'mouth.smile': clamp01(happy) });
      renderMarks(rig, p, I.marks, Math.max(0, -y));
    } else {
      const eye = blendPaths(EYE, [[EYE_SHUT, shut * (1 - happy)], [EYE_HAPPY, happy]]);
      rig.path('eyeL', eye);
      rig.path('eyeR', eye);
      rig.set('eyeL', { sx: p['eyes.scale'], sy: p['eyes.scale'] });
      rig.set('eyeR', { sx: p['eyes.scale'], sy: p['eyes.scale'] });
    }

    const inner = p.inner;
    const sec = secrets.get(paint) ?? { rest: -22, out: -122, size: 1 };
    rig.set('inner', { y: lerp(sec.rest, sec.out, inner) });
    rig.attr('inner', 'opacity', inner > 0.02 ? 1 : 0);
    rig.attr('innerEye', 'opacity', inner > 0.02 ? 1 : 0);
    rig.set('innerBody', { x: p['inner.look'] * 4 * sec.size, rot: p['inner.look'] * 6 });
    rig.attr('blush', 'opacity', Math.max(paint.cheekRest, Math.min(1, p['face.blush']) * 0.9));
    if (!I) rig.attr('shine', 'opacity', happy > 0.3 || shut > 0.5 ? 0 : 1);
  },
};
