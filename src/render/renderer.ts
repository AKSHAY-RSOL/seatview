// SeatView renderer: WebGL, overview orbit camera, seat POV with tween, heat map, HUD.
// Renders on demand only (no constant loop), pixel ratio capped at 1.5.

import {
  ACESFilmicToneMapping,
  Color,
  type InstancedMesh,
  PerspectiveCamera,
  PMREMGenerator,
  Raycaster,
  Scene,
  Vector2,
  Vector3,
  WebGLRenderer,
} from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { RankResult, SeatStats } from '../core/ranking.ts';
import type { CanonicalLayout } from '../core/schema.ts';
import { ATLAS_CELL, ATLAS_COLS, ATLAS_ROWS, drawAtlas } from './atlas.ts';
import { classLine } from './classes.ts';
import { Hud } from './hud.ts';
import { atlasTexture } from './labels.ts';
import { type SeatMaterials, createSeatMaterials } from './materials.ts';
import { type RenderModel, type RenderSeat, buildRenderModel } from './model.ts';
import { type SeatScene, buildSeatScene, lookOf } from './scene.ts';
import { type CameraPose, POV_TWEEN_MS, type Vec3, tweenPose } from './tween.ts';

export const MAX_PIXEL_RATIO = 1.5;
export const DEFAULT_POV_FOV = 55;
const OVERVIEW_FOV = 50;
/** Overview camera direction from the hall centre: up OVERVIEW_ELEVATION per 1 back. */
const OVERVIEW_ELEVATION = 0.8;
/** Keep the hall inside this share of the view (NDC), leaving room for the overlay. */
const OVERVIEW_MARGIN = 0.9;
/** Orbit limits: never look from straight above or from at/below the floor. */
const ORBIT_MIN_POLAR = (12 * Math.PI) / 180;
const ORBIT_MAX_POLAR = (78 * Math.PI) / 180;
/** Closest zoom (m) and farthest zoom (multiple of the framed overview distance). */
const ORBIT_MIN_DISTANCE = 2;
const ORBIT_MAX_DISTANCE_FACTOR = 1.6;
/** How far (m) the orbit centre may be panned beyond the hall's edges. */
const PAN_SLACK = 2;
const CLICK_MAX_MOVE_PX = 5;
const BACKGROUND = '#0b0d12';
const ENV_INTENSITY = 0.35;

export interface RendererOptions {
  container: HTMLElement;
  povFov?: number;
  /** Called when the user picks a bookable seat in 3D (e.g. to highlight it on BookMyShow). */
  onSeatPick?: (seatId: string) => void;
  /** Called when the user leaves seat view. */
  onExitPov?: () => void;
}

export class SeatViewRenderer {
  readonly renderer: WebGLRenderer;
  readonly camera: PerspectiveCamera;
  private readonly scene = new Scene();
  private readonly controls: OrbitControls;
  private readonly materials: SeatMaterials;
  private readonly hud: Hud;
  private readonly raycaster = new Raycaster();
  private readonly atlas: ReturnType<typeof makeAtlas>;
  private layout: CanonicalLayout | null = null;
  private model: RenderModel | null = null;
  private seats: SeatScene | null = null;
  private rank: RankResult | null = null;
  private heat = false;
  private povSeat: RenderSeat | null = null;
  private overviewPose: CameraPose | null = null;
  private tween: { from: CameraPose; to: CameraPose; start: number; then?: () => void } | null = null;
  private frame = 0;
  private resize: ResizeObserver;
  private down: { x: number; y: number } | null = null;
  /** The user orbited/zoomed since the overview was framed (then resizes don't reframe). */
  private userMoved = false;

  constructor(private readonly opts: RendererOptions) {
    const { container } = opts;
    const doc = container.ownerDocument;
    if (getComputedStyle(container).position === 'static') container.style.position = 'relative';
    this.renderer = new WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(doc.defaultView?.devicePixelRatio ?? 1, MAX_PIXEL_RATIO));
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.touchAction = 'none';
    container.append(this.renderer.domElement);
    this.scene.background = new Color(BACKGROUND);
    const pmrem = new PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = ENV_INTENSITY;
    pmrem.dispose();

    this.camera = new PerspectiveCamera(OVERVIEW_FOV, 1, 0.05, 500);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = false; // damping would need a constant render loop
    this.controls.minPolarAngle = ORBIT_MIN_POLAR;
    this.controls.maxPolarAngle = ORBIT_MAX_POLAR;
    this.controls.minDistance = ORBIT_MIN_DISTANCE;
    this.controls.addEventListener('change', () => {
      this.clampTarget();
      this.requestRender();
    });
    this.controls.addEventListener('start', () => (this.userMoved = true));
    this.materials = createSeatMaterials();
    this.atlas = makeAtlas(doc);
    this.hud = new Hud(container, { onBack: () => this.exitPov() });
    this.hud.showHeatKey(false);

    const el = this.renderer.domElement;
    el.addEventListener('pointerdown', (e) => (this.down = { x: e.clientX, y: e.clientY }));
    el.addEventListener('pointerup', (e) => this.onPointerUp(e));
    el.addEventListener('pointermove', (e) => this.onPointerMove(e));
    el.addEventListener('pointerleave', () => this.setHover(null));
    this.resize = new ResizeObserver(() => this.onResize());
    this.resize.observe(container);
    this.onResize();
  }

  /** Show a layout (new show, or seats changed). Keeps the camera if the hall is the same. */
  setLayout(layout: CanonicalLayout, rank: RankResult | null = this.rank): void {
    const sameHall = this.layout !== null && this.layout.gridRows === layout.gridRows && this.layout.gridCols === layout.gridCols && this.layout.seats.length === layout.seats.length;
    this.layout = layout;
    this.rank = rank;
    this.model = buildRenderModel(layout);
    if (this.seats) {
      this.scene.remove(this.seats.group);
      this.seats.dispose();
    }
    this.seats = buildSeatScene(this.model, { materials: this.materials, labelAtlas: this.atlas });
    this.scene.add(this.seats.group);
    this.applyHeat();
    if (!sameHall || !this.overviewPose) {
      this.userMoved = false;
      this.overviewPose = overviewPose(this.model, this.camera.aspect);
      this.controls.maxDistance = ORBIT_MAX_DISTANCE_FACTOR * poseDistance(this.overviewPose);
      if (!this.povSeat) this.setPose(this.overviewPose);
    }
    if (this.povSeat) {
      const again = this.model.seats.find((s) => s.id === this.povSeat!.id);
      if (again) {
        this.povSeat = again;
        this.seats.showHeads(true, again.gridRow);
        if (this.seats.labels) this.seats.labels.visible = false;
        this.showPovHud(again);
      }
      else this.exitPov();
    }
    this.requestRender();
  }

  setRanking(rank: RankResult | null): void {
    this.rank = rank;
    this.applyHeat();
    if (this.povSeat) this.showPovHud(this.povSeat);
    this.requestRender();
  }

  setHeatmap(on: boolean): void {
    this.heat = on;
    this.applyHeat();
    this.requestRender();
  }

  /** The seat shown in seat view, if any. */
  get povSeatId(): string | null {
    return this.povSeat?.id ?? null;
  }

  /** Fly to a seat's eye position, looking at the screen centre. */
  enterPov(seatId: string): void {
    const seat = this.model?.seats.find((s) => s.id === seatId);
    if (!seat || !this.seats) return;
    this.povSeat = seat;
    this.controls.enabled = false;
    const c = this.seats.screenCentre;
    const to: CameraPose = { position: [seat.x, seat.eyeY, seat.z], target: [c.x, c.y, c.z], fov: this.opts.povFov ?? DEFAULT_POV_FOV };
    this.seats.showHeads(true, seat.gridRow);
    if (this.seats.labels) this.seats.labels.visible = false; // numbers would block the view (row letters stay)
    this.startTween(to);
    this.showPovHud(seat);
    this.hud.showHeatKey(false);
  }

  exitPov(): void {
    if (!this.povSeat || !this.overviewPose) return;
    this.povSeat = null;
    this.seats?.showHeads(false);
    if (this.seats?.labels) this.seats.labels.visible = true;
    this.hud.hideSeat();
    this.hud.showHeatKey(this.heat);
    this.opts.onExitPov?.();
    this.startTween(this.overviewPose, () => {
      this.controls.enabled = true;
    });
  }

  /** Renderer statistics for the performance budget. */
  stats(): { drawCalls: number; triangles: number } {
    return { drawCalls: this.renderer.info.render.calls, triangles: this.renderer.info.render.triangles };
  }

  /** Render one frame now (used by benchmarks). */
  renderNow(): void {
    this.draw();
  }

  dispose(): void {
    cancelAnimationFrame(this.frame);
    this.resize.disconnect();
    this.controls.dispose();
    this.seats?.dispose();
    this.hud.dispose();
    this.atlas.texture.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  // ---- internals ----------------------------------------------------------------------

  requestRender(): void {
    if (this.frame) return;
    this.frame = requestAnimationFrame((t) => {
      this.frame = 0;
      if (this.tween) {
        const { pose, done } = tweenPose(this.tween.from, this.tween.to, t - this.tween.start, POV_TWEEN_MS);
        this.setPose(pose);
        if (done) {
          const then = this.tween.then;
          this.tween = null;
          then?.();
        } else this.requestRender();
      }
      this.draw();
    });
  }

  private draw(): void {
    this.seats?.updateScreenFade(this.camera.position.z);
    this.renderer.render(this.scene, this.camera);
  }

  private startTween(to: CameraPose, then?: () => void): void {
    this.tween = { from: this.currentPose(), to, start: performance.now(), ...(then ? { then } : {}) };
    this.requestRender();
  }

  private currentPose(): CameraPose {
    const p = this.camera.position;
    const t = this.controls.target;
    return { position: [p.x, p.y, p.z], target: [t.x, t.y, t.z], fov: this.camera.fov };
  }

  private setPose(pose: CameraPose): void {
    this.camera.position.set(...pose.position);
    this.controls.target.set(...pose.target);
    this.camera.fov = pose.fov;
    this.camera.updateProjectionMatrix();
    this.camera.lookAt(this.controls.target);
  }

  private applyHeat(): void {
    if (!this.seats) return;
    this.seats.setHeat(this.heat && this.rank ? new Map(this.rank.seats.map((s) => [s.id, s.pTop5])) : null);
    this.hud.showHeatKey(this.heat && !this.povSeat);
  }

  private statsFor(id: string): SeatStats | null {
    return this.rank?.seats.find((s) => s.id === id) ?? null;
  }

  private showPovHud(seat: RenderSeat): void {
    const layoutSeat = this.layout?.seats[seat.index];
    const front = layoutSeat ? this.layout!.seats.find((s) => s.gridRow === seat.gridRow - 1 && s.gridCol === layoutSeat.gridCol) : undefined;
    const frontTaken = !!front && (lookOf({ status: front.status, bestseller: !!front.bestseller }) === 'taken' || front.status === 'unknown');
    const title = layoutSeat ? `Row ${layoutSeat.rowLabel || '?'} · Seat ${layoutSeat.seatNumber || '?'}` : seat.id;
    const cls = this.model?.classes[seat.classIndex];
    this.hud.showSeat({
      title,
      ...(layoutSeat ? { className: layoutSeat.areaName } : {}),
      ...(layoutSeat?.price !== undefined ? { price: layoutSeat.price } : cls?.price !== undefined ? { price: cls.price } : {}),
      ...(cls ? { swatch: cls.colour.swatch } : {}),
      stats: this.statsFor(seat.id),
      frontTaken,
    });
  }

  /** Keep the orbit centre over the hall, so panning can't lose it. */
  private clampTarget(): void {
    if (!this.model || this.povSeat) return;
    const t = this.controls.target;
    const m = this.model;
    const top = Math.max(...m.rows.map((r) => r.floorY), m.screen.bottom + m.screen.height);
    const c = t.clone();
    c.x = Math.min(m.halfWidth + PAN_SLACK, Math.max(-m.halfWidth - PAN_SLACK, c.x));
    c.y = Math.min(top, Math.max(0, c.y));
    c.z = Math.min(m.roomDepth + PAN_SLACK, Math.max(-PAN_SLACK, c.z));
    if (c.equals(t)) return;
    this.camera.position.add(c.clone().sub(t));
    t.copy(c);
  }

  private hoverId: string | null = null;
  private hoverFrame = 0;
  private lastMove: PointerEvent | null = null;

  /** Hover: outline the seat under the pointer and show its name, class and price. */
  private onPointerMove(e: PointerEvent): void {
    if (e.buttons) {
      this.setHover(null);
      return;
    }
    this.lastMove = e;
    if (this.hoverFrame) return;
    this.hoverFrame = requestAnimationFrame(() => {
      this.hoverFrame = 0;
      const ev = this.lastMove;
      if (!ev || !this.seats) return;
      const hit = this.pick(ev, this.seats.seatMeshes);
      const rect = this.renderer.domElement.getBoundingClientRect();
      this.setHover(hit, ev.clientX - rect.left, ev.clientY - rect.top);
    });
  }

  private setHover(seat: RenderSeat | null, x = 0, y = 0): void {
    if (!this.seats) return;
    if (!seat) {
      if (this.hoverId === null) return;
      this.hoverId = null;
      this.seats.setHover(null);
      this.hud.hideTip();
      this.renderer.domElement.style.cursor = '';
      this.requestRender();
      return;
    }
    const ls = this.layout?.seats[seat.index];
    const cls = this.model?.classes[seat.classIndex];
    const title = ls ? `${ls.rowLabel || '?'} ${ls.seatNumber || '?'}` : seat.id;
    const bookable = seat.status === 'available' || seat.status === 'selected';
    const stats = bookable ? this.statsFor(seat.id) : null;
    const status = { available: '', selected: 'your selection', sold: 'sold', blocked: 'not for sale', unknown: 'status unknown' }[seat.status];
    const price = ls?.price ?? cls?.price;
    const parts = [cls ? classLine({ name: cls.name, ...(price !== undefined ? { price } : {}) }) : '', status, stats && stats.pTop5 >= 0.01 ? `top 5 in ${Math.round(stats.pTop5 * 100)}%` : ''].filter(Boolean);
    this.hud.showTip(x, y, title, parts.join(' · '));
    this.renderer.domElement.style.cursor = bookable ? 'pointer' : '';
    if (this.hoverId !== seat.id) {
      this.hoverId = seat.id;
      this.seats.setHover(seat);
      this.requestRender();
    }
  }

  private pick(e: { clientX: number; clientY: number }, meshes: InstancedMesh[]): RenderSeat | null {
    if (!this.seats) return null;
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndc = new Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    const hit = this.raycaster.intersectObjects(meshes, false)[0];
    if (!hit || hit.instanceId === undefined) return null;
    return this.seats.seatAt(hit.object as InstancedMesh, hit.instanceId) ?? null;
  }

  private onPointerUp(e: PointerEvent): void {
    const d = this.down;
    this.down = null;
    if (!d || Math.hypot(e.clientX - d.x, e.clientY - d.y) > CLICK_MAX_MOVE_PX || !this.seats) return;
    const seat = this.pick(e, this.seats.pickables);
    if (!seat) return;
    this.setHover(null);
    this.opts.onSeatPick?.(seat.id);
    this.enterPov(seat.id);
  }


  private onResize(): void {
    const { clientWidth: w, clientHeight: h } = this.opts.container;
    if (!w || !h) return;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    if (this.model) {
      this.overviewPose = overviewPose(this.model, this.camera.aspect);
      this.controls.maxDistance = ORBIT_MAX_DISTANCE_FACTOR * poseDistance(this.overviewPose);
      if (!this.povSeat && !this.tween && !this.userMoved) this.setPose(this.overviewPose);
    }
    this.requestRender();
  }
}

function makeAtlas(doc: Document) {
  const canvas = doc.createElement('canvas');
  canvas.width = ATLAS_COLS * ATLAS_CELL;
  canvas.height = ATLAS_ROWS * ATLAS_CELL;
  const atlas = drawAtlas(canvas.getContext('2d')!);
  return { atlas, texture: atlasTexture(canvas) };
}

const poseDistance = (p: CameraPose): number => Math.hypot(p.position[0] - p.target[0], p.position[1] - p.target[1], p.position[2] - p.target[2]);

/** Above and behind the hall, looking at its middle, as close as the view's aspect allows
 *  while keeping the whole hall and the screen in frame. */
export function overviewPose(model: RenderModel, aspect = 16 / 10): CameraPose {
  const D = model.roomDepth;
  const top = Math.max(...model.rows.map((r) => r.floorY));
  const target = new Vector3(0, model.screen.bottom * 0.5, D * 0.45);
  const dir = new Vector3(0, OVERVIEW_ELEVATION, 1).normalize();
  const yTop = Math.max(top + 1.2, model.screen.bottom + model.screen.height);
  const corners: Vector3[] = [];
  for (const x of [-model.halfWidth, model.halfWidth]) for (const y of [0, yTop]) for (const z of [0, D]) corners.push(new Vector3(x, y, z));
  const cam = new PerspectiveCamera(OVERVIEW_FOV, aspect, 0.05, 1000);
  const fits = (d: number): boolean => {
    cam.position.copy(target).addScaledVector(dir, d);
    cam.lookAt(target);
    cam.updateMatrixWorld();
    return corners.every((c) => {
      const p = c.clone().project(cam);
      return p.z < 1 && Math.abs(p.x) <= OVERVIEW_MARGIN && Math.abs(p.y) <= OVERVIEW_MARGIN;
    });
  };
  let lo = 1;
  let hi = 8 * (D + 2 * model.halfWidth);
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (fits(mid)) hi = mid;
    else lo = mid;
  }
  const p = target.clone().addScaledVector(dir, hi);
  return { position: [p.x, p.y, p.z] as Vec3, target: [target.x, target.y, target.z], fov: OVERVIEW_FOV };
}
