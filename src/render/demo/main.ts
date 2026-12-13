// Panel preview: the real side-panel UI fed with fixture layouts instead of a BookMyShow tab.
// URL switches for headless checks:
//   ?f=<layout>&pov=<seatId|best>&heat=1&k=<group size>&cam=front|back|side&bench=1
//   &state=<panel state, e.g. screen-side>&w=<panel width px>
import type { CanonicalLayout } from '../../core/schema.ts';
import { PanelApp, type PanelState } from '../../ui/panel.ts';
import type { Settings } from '../../ui/settings.ts';
import { buildRenderModel } from '../model.ts';
import layoutsJson from './layouts.json';

const layouts = layoutsJson as unknown as Record<string, CanonicalLayout>;
const params = new URLSearchParams(location.search);
const select = document.querySelector<HTMLSelectElement>('#layout')!;
const status = document.querySelector<HTMLSpanElement>('#status')!;
for (const name of Object.keys(layouts)) select.add(new Option(name, name));
select.value = params.get('f') ?? Object.keys(layouts)[0]!;
if (params.get('w')) document.documentElement.style.setProperty('--panel-w', `${Number(params.get('w'))}px`);

const KEY = 'seatview-demo-settings';
const overrides: Partial<Settings> = {
  ...(params.get('heat') ? { heat: params.get('heat') === '1' } : {}),
  ...(params.get('k') ? { groupSize: Number(params.get('k')) } : {}),
};
const panel = new PanelApp(document.querySelector('#panel')!, {
  store: {
    load: async () => ({ ...JSON.parse(localStorage.getItem(KEY) ?? '{}'), ...overrides }),
    save: async (s) => localStorage.setItem(KEY, JSON.stringify(s)),
  },
  highlight: (ids) => (status.textContent = `Would outline on BookMyShow: ${ids.join(', ')}`),
  answerScreenSide: (side) => {
    status.textContent = `Screen side answered: ${side}`;
    show(select.value);
  },
  saveSnapshot: () => (status.textContent = 'Snapshot saving works only on a BookMyShow tab.'),
});
const view = panel.renderer;
let first = true;

function show(name: string): void {
  panel.setLayout(layouts[name]!);
}

document.addEventListener('svp-ranked', (e) => {
  const res = (e as CustomEvent).detail as { ok: boolean; elapsedMs: number; result: { seats: { id: string }[] } };
  status.textContent = `Ranked ${res.result.seats.length} seats in ${Math.round(res.elapsedMs)} ms`;
  document.body.dataset.rankMs = String(Math.round(res.elapsedMs));
  if (!first) return;
  first = false;
  const pov = params.get('pov') === 'best' ? res.result.seats[0]?.id : params.get('pov');
  if (pov) panel.select([pov]);
  const cam = params.get('cam');
  if (cam) {
    // Fixed viewpoints for screenshots: from in front of the screen, from the back, from the side.
    const m = buildRenderModel(layouts[select.value]!);
    const D = m.roomDepth;
    const pos = { front: [m.halfWidth * 0.3, 6, -6], back: [0, 6, D + 5], side: [m.halfWidth + 6, 5, D * 0.5] }[cam] ?? [0, 6, D + 5];
    view.camera.position.set(pos[0]!, pos[1]!, pos[2]!);
    view.camera.lookAt(0, 1, D * 0.55);
    view.renderNow();
  }
  setTimeout(() => {
    const s = view.stats();
    document.body.dataset.ready = '1';
    document.body.dataset.drawCalls = String(s.drawCalls);
    document.body.dataset.triangles = String(s.triangles);
    if (params.get('bench') === '1') bench();
  }, 900);
});

/** Orbit for 120 real frames (requestAnimationFrame, so vsync-limited like real use). */
function bench(): void {
  const cam = view.camera;
  const start = cam.position.clone();
  const r = Math.hypot(start.x, start.z);
  const frames = 120;
  let i = 0;
  let t0 = 0;
  const step = (t: number) => {
    if (i === 0) t0 = t;
    const a = (i / frames) * 0.8 - 0.4;
    cam.position.set(Math.sin(a) * r, start.y, Math.cos(a) * r);
    cam.lookAt(0, 0, r * 0.4);
    view.renderNow();
    if (++i <= frames) requestAnimationFrame(step);
    else {
      const ms = (t - t0) / frames;
      cam.position.copy(start);
      view.requestRender();
      const s = view.stats();
      document.body.dataset.frameMs = ms.toFixed(1);
      status.textContent = `${ms.toFixed(1)} ms/frame ≈ ${Math.round(1000 / ms)} fps, ${s.drawCalls} draw calls, ${s.triangles} triangles`;
    }
  };
  requestAnimationFrame(step);
}
document.querySelector('#measure')!.addEventListener('click', bench);
select.addEventListener('change', () => show(select.value));

void panel.init().then(() => {
  const state = params.get('state') as PanelState['kind'] | null;
  if (state && state !== 'ready') {
    panel.setState(state === 'error' ? { kind: 'error', message: 'Example error message.' } : ({ kind: state } as PanelState));
    document.body.dataset.ready = '1';
  } else show(select.value);
});
(window as unknown as { sv: unknown }).sv = panel;
