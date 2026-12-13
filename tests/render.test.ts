// Renderer pieces that don't need WebGL: model, scene graph, labels layout, HUD text.
import { Color, InstancedMesh, Texture } from 'three';
import { describe, expect, it } from 'vitest';
import { buildGeometry, prepare } from '../src/core/geometry.ts';
import { medianParams } from '../src/core/priors.ts';
import { rankSeats } from '../src/core/ranking.ts';
import { ATLAS_CHARS, type Ctx2DLike, drawAtlas, layoutLabel } from '../src/render/atlas.ts';
import { heatColour } from '../src/render/heat.ts';
import { confidenceChip, distanceText, metricRows, provenanceInfo, screenFillText, upwardText } from '../src/render/hud-text.ts';
import { leatherNormalMap } from '../src/render/leather.ts';
import { createSeatMaterials } from '../src/render/materials.ts';
import { buildRenderModel } from '../src/render/model.ts';
import { labelGlyphs } from '../src/render/labels.ts';
import { SCREEN_BEHIND_OPACITY, buildSeatScene, letterbox, lookOf, rowLabelSpecs, screenOpacity } from '../src/render/scene.ts';
import { easeInOutCubic, tweenPose } from '../src/render/tween.ts';
import { syntheticLayout } from './helpers/synthetic.ts';

const layout = syntheticLayout({
  rows: 6,
  cols: 10,
  aisleCols: [5],
  reclinerRows: [5],
  status: (r, c) => (r === 1 && c === 3 ? 'sold' : r === 2 && c === 4 ? 'unknown' : r === 3 && c === 2 ? 'selected' : 'available'),
});

describe('render model', () => {
  const model = buildRenderModel(layout);
  const g = buildGeometry(prepare(layout), medianParams([]));
  it('puts every seat at its median-sample position', () => {
    model.seats.forEach((s, i) => {
      expect(s.x).toBeCloseTo(g.eyeX[i]!, 12);
      expect(s.z).toBeCloseTo(g.eyeZ[i]!, 12);
      expect(s.eyeY - s.floorY).toBeGreaterThan(1);
    });
    expect(model.seats.filter((s) => s.recliner).every((s) => s.gridRow === 5)).toBe(true);
  });
  it('splits each floor riser at the aisle', () => {
    for (const r of model.rows) {
      expect(r.segments).toHaveLength(2);
      expect(r.segments[0]!.x1).toBeLessThan(r.segments[1]!.x0);
    }
  });
  it('puts each row letter just outside both ends of its row', () => {
    expect(model.rowEnds).toHaveLength(layout.gridRows);
    for (const end of model.rowEnds) {
      const xs = model.seats.filter((s) => s.gridRow === end.gridRow).map((s) => s.x);
      expect(end.label).toBe(layout.rows[end.gridRow]!.label);
      expect(end.xLeft).toBeLessThan(Math.min(...xs));
      expect(end.xRight).toBeGreaterThan(Math.max(...xs));
    }
    const specs = rowLabelSpecs(model);
    expect(specs).toHaveLength(2 * layout.gridRows);
    expect(specs[0]!.position[0]).toBeLessThan(model.rowEnds[0]!.xLeft);
    expect(specs[1]!.position[0]).toBeGreaterThan(model.rowEnds[0]!.xRight);
  });
  it('shows an unread row letter as "?"', () => {
    const blank = { ...layout, rows: layout.rows.map((r) => ({ ...r, label: '' })), seats: layout.seats.map((s) => ({ ...s, rowLabel: '' })) };
    expect(new Set(buildRenderModel(blank).rowEnds.map((r) => r.label))).toEqual(new Set(['?']));
  });
  it('sizes the screen from the geometry and only curves it when tagged', () => {
    expect(model.screen.width).toBeCloseTo(g.screen.width, 12);
    expect(model.screen.curved).toBe(false);
    expect(buildRenderModel({ ...layout, formatTags: ['CURVED SCREEN'] }).screen.curved).toBe(true);
  });
});

describe('scene graph', () => {
  const model = buildRenderModel(layout);
  const scene = buildSeatScene(model, { materials: createSeatMaterials() });
  it('puts every seat in exactly one instanced mesh, by look', () => {
    const total = [...scene.buckets.values()].reduce((a, b) => a + b.mesh.count, 0);
    expect(total).toBe(layout.seats.length);
    for (const b of scene.buckets.values()) for (const s of b.seats) expect(lookOf(s)).toBe(b.look);
  });
  it('lets only bookable seats be picked', () => {
    const picked = scene.pickables.flatMap((m) => [...Array(m.count).keys()].map((i) => scene.seatAt(m, i)!.status));
    expect(new Set(picked)).toEqual(new Set(['available', 'selected']));
  });
  it('has one head per seat someone else holds', () => {
    expect(scene.heads.count).toBe(2); // sold + unknown
    expect(scene.heads.visible).toBe(false);
    scene.showHeads(true, 3);
    expect(scene.heads.visible).toBe(true);
  });
  it('makes the screen see-through only when the camera is behind it', () => {
    expect(screenOpacity(5)).toBe(1);
    expect(screenOpacity(0)).toBe(1);
    expect(screenOpacity(-0.5)).toBeGreaterThan(SCREEN_BEHIND_OPACITY);
    expect(screenOpacity(-0.5)).toBeLessThan(1);
    expect(screenOpacity(-20)).toBeCloseTo(SCREEN_BEHIND_OPACITY, 12);
    const screen = scene.group.getObjectByName('screen') as unknown as { material: { opacity: number; depthWrite: boolean } };
    scene.updateScreenFade(-10);
    expect(screen.material.opacity).toBeCloseTo(SCREEN_BEHIND_OPACITY, 12);
    expect(screen.material.depthWrite).toBe(false);
    scene.updateScreenFade(10);
    expect(screen.material.opacity).toBe(1);
    expect(screen.material.depthWrite).toBe(true);
  });
  it('colours bookable seats by P(top 5) in heat mode and restores them', () => {
    const r = rankSeats(layout, { samples: 32 });
    scene.setHeat(new Map(r.seats.map((s) => [s.id, s.pTop5])));
    const avail = [...scene.buckets.values()].find((b) => b.look === 'available')!.mesh as InstancedMesh;
    expect(avail.instanceColor).not.toBeNull();
    scene.setHeat(null);
    // Back to the class leather colour.
    const c = new Color();
    avail.getColorAt(0, c);
    expect(c.getHexString()).toBe(new Color(model.classes[0]!.colour.leather).getHexString());
    const selected = [...scene.buckets.values()].find((b) => b.look === 'selected')!.mesh;
    expect(selected.instanceColor).toBeNull();
  });
});

describe('labels', () => {
  const fake: Ctx2DLike = {
    font: '',
    fillStyle: '',
    textAlign: 'center',
    textBaseline: 'middle',
    clearRect() {},
    fillText() {},
    measureText: (t: string) => ({ width: t === '1' ? 20 : 36 }),
  };
  const atlas = drawAtlas(fake);
  it('has every character a seat number or row letter needs', () => {
    for (const ch of '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ?') expect(atlas.glyphs.has(ch)).toBe(true);
    expect(atlas.glyphs.size).toBe(ATLAS_CHARS.length);
  });
  it('centres a label on its anchor', () => {
    const g = layoutLabel('12', atlas, 0);
    const left = g[0]!.dx - g[0]!.advance / 2;
    const right = g[1]!.dx + g[1]!.advance / 2;
    expect(left + right).toBeCloseTo(0, 12);
    expect(layoutLabel('é', atlas)[0]).toMatchObject(atlas.glyphs.get('?')!);
  });
  it('builds billboard glyphs: every glyph of a label shares its centre', () => {
    const glyphs = labelGlyphs([{ text: '12', position: [1, 2, 3], size: 0.2 }, { text: 'K', position: [4, 5, 6], size: 0.4 }], atlas);
    expect(glyphs.map((g) => g.label)).toEqual([0, 0, 1]);
    expect(glyphs[0]!.dx).toBeLessThan(0);
    expect(glyphs[1]!.dx).toBeGreaterThan(0);
    expect(glyphs[2]!.dx).toBeCloseTo(0, 12);
  });
  it('adds seat numbers and row letters to the scene when an atlas is given', () => {
    const texture = new Texture();
    const model = buildRenderModel(layout);
    const s = buildSeatScene(model, { materials: createSeatMaterials(), labelAtlas: { atlas, texture } });
    const bookable = model.seats.filter((x) => x.status === 'available' || x.status === 'selected');
    const chars = (t: string[]) => t.reduce((a, x) => a + x.length, 0);
    expect(s.labels!.count).toBe(chars(bookable.map((x) => x.label)));
    expect(s.rowLabels!.count).toBe(2 * chars(model.rowEnds.map((r) => r.label)));
    s.dispose();
  });
});

describe('HUD text and helpers', () => {
  it('always shows a median with a band', () => {
    expect(screenFillText({ p10: 34.2, p50: 38.4, p90: 41.6 })).toBe('Screen fills about 38° of your view (34–42°)');
    expect(distanceText({ p10: 12.3, p50: 14.1, p90: 16.9 })).toBe('About 14 m from the screen (12–17 m)');
    expect(upwardText({ p10: 15, p50: 18, p90: 22 })).toBe('Upward angle to the screen top: 18° (15–22°)');
    expect(confidenceChip({ robust: true, pTop5: 0.6 }).text).toBe('Robust pick');
    expect(confidenceChip({ robust: false, pTop5: 0.1 }).text).toBe('Depends on hall size');
    expect(metricRows({ thetaDeg: { p10: 34.2, p50: 38.4, p90: 41.6 }, distance: { p10: 12.3, p50: 14.1, p90: 16.9 }, upwardDeg: { p10: 15, p50: 18, p90: 22 } })).toEqual([
      expect.objectContaining({ label: 'Screen fills', value: '38°', range: '34–42°' }),
      expect.objectContaining({ label: 'Distance', value: '14 m', range: '12–17 m' }),
      expect.objectContaining({ label: 'Look-up angle', value: '18°', range: '15–22°' }),
    ]);
  });
  it('explains provenance in three groups plus why ranges', () => {
    const info = provenanceInfo();
    expect(info.map((s) => s.title)).toEqual(['From BookMyShow (this page)', 'From cinema design standards', 'Estimated (no source; shown as ranges)', 'Why ranges']);
    expect(info[2]!.items.length).toBeGreaterThan(3);
  });
  it('heat colours run dark to bright', () => {
    const lum = (c: number[]) => 0.3 * c[0]! + 0.6 * c[1]! + 0.1 * c[2]!;
    expect(lum(heatColour(1))).toBeGreaterThan(lum(heatColour(0.5)));
    expect(lum(heatColour(0.5))).toBeGreaterThan(lum(heatColour(0)));
    expect(heatColour(-1)).toEqual(heatColour(0));
  });
  it('tween eases from start to end', () => {
    expect(easeInOutCubic(0)).toBe(0);
    expect(easeInOutCubic(0.5)).toBe(0.5);
    expect(easeInOutCubic(1)).toBe(1);
    const a = { position: [0, 0, 0] as [number, number, number], target: [0, 0, -1] as [number, number, number], fov: 50 };
    const b = { position: [2, 4, 6] as [number, number, number], target: [0, 1, 0] as [number, number, number], fov: 55 };
    expect(tweenPose(a, b, 600).pose).toEqual(b);
    expect(tweenPose(a, b, 600).done).toBe(true);
    expect(tweenPose(a, b, 300).pose.position).toEqual([1, 2, 3]);
  });
  it('letterboxes posters', () => {
    expect(letterbox(2.39, 1.85)).toEqual({ sx: 1, sy: 1.85 / 2.39 });
    expect(letterbox(0.7, 1.85)).toEqual({ sx: 0.7 / 1.85, sy: 1 });
  });
  it('generates a unit-length normal map pointing outwards', () => {
    const d = leatherNormalMap(32);
    for (let i = 0; i < d.length; i += 4) {
      const v = [d[i]!, d[i + 1]!, d[i + 2]!].map((x) => x / 127.5 - 1);
      expect(Math.hypot(...v)).toBeCloseTo(1, 1);
      expect(v[2]).toBeGreaterThan(0.3);
    }
  });
});
