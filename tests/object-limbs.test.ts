import { describe, expect, it } from 'vitest';
import { finger, lidPath } from '../anatomies/object-limbs/index';
import { parse, toD } from '../kit/morph';

const commands = (d: string) => parse(d).map((s) => s[0]).join('');

describe('object-limbs lid', () => {
  const sharp = { hw: 74, flapH: 56, rc: 0 };
  const round = { hw: 70, flapH: 52, rc: 6 };
  const down = finger(0, 0, 1);

  it('is the plain flap when both fingers are down', () => {
    const d = toD(parse(lidPath(sharp, down, down)));
    const xs = parse(d).flatMap((s) => (s[0] === 'Z' ? [] : [s[s.length - 2] as number]));
    const ys = parse(d).flatMap((s) => (s[0] === 'Z' ? [] : [s[s.length - 1] as number]));
    expect(Math.min(...xs)).toBe(-74);
    expect(Math.max(...xs)).toBe(74);
    expect(Math.min(...ys)).toBe(0);
    expect(Math.max(...ys)).toBe(56);
  });

  it('keeps the same commands in every pose, so it can be set every frame', () => {
    for (const G of [sharp, round]) {
      const rest = commands(lidPath(G, down, down));
      for (const [u, rock] of [[0.3, 0], [1, 0], [1, 8]] as const) {
        expect(commands(lidPath(G, finger(u, rock, 1), down))).toBe(rest);
        expect(commands(lidPath(G, down, finger(u, rock, 0.8)))).toBe(rest);
      }
    }
  });

  it('raises the finger above the top edge, on the side edge', () => {
    const up = parse(lidPath(sharp, finger(1, 0, 1), down));
    const pts = up.flatMap((s) => (s[0] === 'Z' ? [] : [[s[s.length - 2], s[s.length - 1]] as [number, number]]));
    const top = Math.min(...pts.map((p) => p[1]));
    expect(top).toBe(-30);
    expect(pts.some(([x, y]) => x === 74 && y < -10)).toBe(true);
  });
});
