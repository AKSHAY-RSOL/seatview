// three.js scene graph built from a RenderModel. No WebGL needed (testable in Node);
// src/render/renderer.ts adds the WebGLRenderer, camera, controls and HUD.

import {
  BoxGeometry,
  type BufferGeometry,
  CapsuleGeometry,
  Color,
  DataTexture,
  DirectionalLight,
  Group,
  HemisphereLight,
  InstancedMesh,
  type Material,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  Quaternion,
  type ShaderMaterial,
  RGBAFormat,
  SRGBColorSpace,
  CylinderGeometry,
  AdditiveBlending,
  Texture,
  Vector3,
  DoubleSide,
  EdgesGeometry,
  LineBasicMaterial,
  LineSegments,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Atlas } from './atlas.ts';
import { heatColour } from './heat.ts';
import { LABEL_HIDE_NEAR, type LabelSpec, NO_FADE, ROW_LABEL_FADE, ROW_LABEL_MIN_PX, SEAT_LABEL_MIN_PX, createLabelMesh } from './labels.ts';
import type { SeatMaterials } from './materials.ts';
import type { RenderModel, RenderSeat } from './model.ts';
import { SEAT_BACK_TOP, SEAT_BACK_Z, reclinerSeat, standardSeat } from './seat-models.ts';

export type Look = 'available' | 'bestseller' | 'selected' | 'taken' | 'unknown';
const LOOKS: Look[] = ['available', 'bestseller', 'selected', 'taken', 'unknown'];
/** Looks that can be clicked (bookable seats). */
export const PICKABLE_LOOKS: Look[] = ['available', 'bestseller', 'selected'];

export function lookOf(s: Pick<RenderSeat, 'status' | 'bestseller'>): Look {
  if (s.status === 'selected') return 'selected';
  if (s.status === 'available') return s.bestseller ? 'bestseller' : 'available';
  if (s.status === 'unknown') return 'unknown';
  return 'taken'; // sold, blocked
}

const HEAD_RADIUS = 0.09;
const HEAD_LENGTH = 0.1;
const LABEL_SIZE = 0.16;
const HOVER_COLOUR = '#e5b454';
/** Depth of the hover box (front of the cushion to the back), metres. */
const HOVER_DEPTH = { standard: 0.68, recliner: 1.3 };
const LABEL_LIFT = 0.06; // seat number sits this far above the seat back
const LABEL_COLOUR = '#f4efe6';
const ROW_LABEL_SIZE = 0.38;
const ROW_LABEL_GAP = 0.45; // from the outer edge of the end seat to the letter's centre
const ROW_LABEL_COLOUR = '#ffcf70';
/** Screen see-through when the camera is behind it (in front of the hall looking back at
 *  the seats): opaque with the camera on the audience side, fading to SCREEN_BEHIND_OPACITY
 *  once the camera is SCREEN_FADE_DEPTH metres behind the screen plane. */
export const SCREEN_BEHIND_OPACITY = 0.25;
export const SCREEN_FADE_DEPTH = 1.0;

/** Screen opacity for a camera at depth `cameraZ` (the screen plane is z = 0, seats at z > 0). */
export function screenOpacity(cameraZ: number): number {
  const t = Math.min(1, Math.max(0, -cameraZ / SCREEN_FADE_DEPTH));
  return 1 - t * (1 - SCREEN_BEHIND_OPACITY);
}
const SCREEN_FRAME = 0.12; // metres of dark frame around the image
const GLOW_SCALE = 1.35;

export interface SeatScene {
  group: Group;
  pickables: InstancedMesh[];
  /** Every seat mesh (bookable or not), for hover. */
  seatMeshes: InstancedMesh[];
  /** Outline one seat (hover), or none. */
  setHover(seat: RenderSeat | null): void;
  seatAt(mesh: InstancedMesh, instanceId: number): RenderSeat | undefined;
  /** Seat ids per look (instance order). */
  buckets: Map<string, { mesh: InstancedMesh; seats: RenderSeat[]; look: Look }>;
  heads: InstancedMesh;
  labels: InstancedMesh | null;
  /** Row letters at both ends of every row. */
  rowLabels: InstancedMesh | null;
  screenCentre: Vector3;
  /** Make the screen see-through when the camera looks at the hall from behind it. */
  updateScreenFade(cameraZ: number): void;
  setHeat(pTop5: Map<string, number> | null): void;
  showHeads(on: boolean, inFrontOfRow?: number): void;
  dispose(): void;
}

export interface SceneOptions {
  materials: SeatMaterials;
  /** Runtime glyph atlas for seat numbers and row letters (omit to draw no text). The
   *  texture is owned by the caller so it survives scene rebuilds. */
  labelAtlas?: { atlas: Atlas; texture: Texture };
  /** Poster image already in memory (never fetched; BookMyShow pages had none). */
  poster?: Texture;
}

/** Scale and offset so an image of aspect `img` fits inside a screen of aspect `screen` (letterbox). */
export function letterbox(img: number, screen: number): { sx: number; sy: number } {
  return img > screen ? { sx: 1, sy: screen / img } : { sx: img / screen, sy: 1 };
}

/** Radial falloff texture for the screen glow, generated in code. */
function glowTexture(size = 64): DataTexture {
  const d = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) / size - 0.5;
      const v = (y + 0.5) / size - 0.5;
      const r = Math.min(1, Math.hypot(u * 1.2, v * 1.6) * 2);
      const a = Math.round(Math.pow(1 - r, 2) * 255);
      const i = (y * size + x) * 4;
      d[i] = 170;
      d[i + 1] = 200;
      d[i + 2] = 255;
      d[i + 3] = a;
    }
  }
  const t = new DataTexture(d, size, size, RGBAFormat);
  t.needsUpdate = true;
  return t;
}

export function buildSeatScene(model: RenderModel, opts: SceneOptions): SeatScene {
  const group = new Group();
  group.name = 'seatview';
  const disposables: { dispose(): void }[] = [];
  const own = <T extends { dispose(): void }>(x: T): T => {
    disposables.push(x);
    return x;
  };

  // Lights (the renderer adds a generated environment for reflections).
  group.add(new HemisphereLight(0xbfd4ff, 0x1a1410, 0.6));
  const key = new DirectionalLight(0xffffff, 1.2);
  key.position.set(0, 12, model.roomDepth + 6);
  group.add(key);

  // Seats: one InstancedMesh per (model, look).
  const geos = { standard: own(standardSeat(0.55)), recliner: own(reclinerSeat(0.8)) };
  const buckets = new Map<string, { mesh: InstancedMesh; seats: RenderSeat[]; look: Look }>();
  const m = new Matrix4();
  const pos = new Vector3();
  const quat = new Quaternion();
  const scale = new Vector3();
  for (const kind of ['standard', 'recliner'] as const) {
    for (const look of LOOKS) {
      const seats = model.seats.filter((s) => (s.recliner ? 'recliner' : 'standard') === kind && lookOf(s) === look);
      if (seats.length === 0) continue;
      const mesh = new InstancedMesh(geos[kind], opts.materials[look], seats.length);
      mesh.name = `seats:${kind}:${look}`;
      const base = kind === 'recliner' ? 0.8 : 0.55;
      seats.forEach((s, i) => {
        pos.set(s.x, s.floorY, s.z);
        scale.set(s.width / base, 1, 1);
        m.compose(pos, quat, scale);
        mesh.setMatrixAt(i, m);
      });
      mesh.instanceMatrix.needsUpdate = true;
      if (look === 'available') paintClasses(mesh, seats, model);
      mesh.computeBoundingSphere();
      if (look === 'taken' || look === 'unknown') mesh.renderOrder = 1;
      group.add(mesh);
      buckets.set(mesh.name, { mesh, seats, look });
    }
  }
  const pickables = [...buckets.values()].filter((b) => PICKABLE_LOOKS.includes(b.look)).map((b) => b.mesh);
  const seatMeshes = [...buckets.values()].map((b) => b.mesh);

  // Hover outline: a box of edges around one seat, drawn on top.
  const hover = new LineSegments(own(new EdgesGeometry(own(new BoxGeometry(1, 1, 1)))), own(new LineBasicMaterial({ color: new Color(HOVER_COLOUR), depthTest: false, transparent: true })));
  hover.name = 'hover';
  hover.visible = false;
  hover.renderOrder = 3;
  group.add(hover);
  const meshSeats = new Map<InstancedMesh, RenderSeat[]>([...buckets.values()].map((b) => [b.mesh, b.seats]));

  // Heads on seats someone else holds (sold/blocked/unknown): shown in POV mode.
  const takenSeats = model.seats.filter((s) => lookOf(s) === 'taken' || lookOf(s) === 'unknown');
  const headGeo = own(new CapsuleGeometry(HEAD_RADIUS, HEAD_LENGTH, 4, 10));
  const heads = new InstancedMesh(headGeo, opts.materials.head, Math.max(1, takenSeats.length));
  heads.name = 'heads';
  heads.count = takenSeats.length;
  takenSeats.forEach((s, i) => {
    m.makeTranslation(s.x, s.eyeY + HEAD_LENGTH / 2, s.z + 0.04);
    heads.setMatrixAt(i, m);
  });
  heads.instanceMatrix.needsUpdate = true;
  heads.visible = false;
  group.add(heads);

  // Floor: base slab plus one riser per row segment, reaching forward to the row in front.
  const floorW = 2 * model.halfWidth + 2;
  const baseMat = own(new MeshStandardMaterial({ color: new Color('#15171c'), roughness: 0.95 }));
  const base = new Mesh(own(new PlaneGeometry(floorW, model.roomDepth + 4)), baseMat);
  base.rotation.x = -Math.PI / 2;
  base.position.set(0, 0, model.roomDepth / 2);
  base.name = 'floor';
  group.add(base);
  const riserParts: BufferGeometry[] = [];
  model.rows.forEach((row, i) => {
    if (row.floorY <= 0.001) return;
    const prev = model.rows[i - 1];
    const front = prev ? prev.z + prev.pitch / 2 : row.z - row.pitch / 2;
    const back = row.z + row.pitch / 2;
    for (const seg of row.segments) {
      const g = new BoxGeometry(seg.x1 - seg.x0, row.floorY, back - front);
      g.translate((seg.x0 + seg.x1) / 2, row.floorY / 2, (front + back) / 2);
      riserParts.push(g);
    }
  });
  if (riserParts.length) {
    const risers = new Mesh(own(mergeGeometries(riserParts, false)!), own(new MeshStandardMaterial({ color: new Color('#262a33'), roughness: 0.9 })));
    risers.name = 'risers';
    riserParts.forEach((g) => g.dispose());
    group.add(risers);
  }

  // Screen: neutral frame (or a poster already in memory), slightly curved only if tagged.
  const sc = model.screen;
  const screenCentre = new Vector3(0, sc.bottom + sc.height / 2, 0);
  // Always in the transparent pass so its opacity can change without a shader rebuild.
  const screenMat = own(new MeshBasicMaterial({ color: new Color('#9aa0a8'), side: DoubleSide, transparent: true }));
  if (opts.poster) {
    const img = opts.poster.image as { width: number; height: number } | undefined;
    if (img?.width && img.height) {
      const lb = letterbox(img.width / img.height, sc.width / sc.height);
      opts.poster.repeat.set(1 / lb.sx, 1 / lb.sy);
      opts.poster.offset.set((1 - 1 / lb.sx) / 2, (1 - 1 / lb.sy) / 2);
    }
    screenMat.map = opts.poster;
    screenMat.color.set('#ffffff');
  }
  let screenGeo: BufferGeometry;
  if (sc.curved) {
    const theta = sc.width / sc.curveRadius;
    screenGeo = new CylinderGeometry(sc.curveRadius, sc.curveRadius, sc.height, 48, 1, true, Math.PI - theta / 2, theta);
    screenGeo.translate(0, 0, sc.curveRadius);
  } else {
    screenGeo = new PlaneGeometry(sc.width, sc.height);
  }
  const screen = new Mesh(own(screenGeo), screenMat);
  screen.position.copy(screenCentre);
  screen.name = 'screen';
  group.add(screen);
  const frame = new Mesh(own(new PlaneGeometry(sc.width + 2 * SCREEN_FRAME, sc.height + 2 * SCREEN_FRAME)), own(new MeshBasicMaterial({ color: new Color('#050608') })));
  frame.position.set(0, screenCentre.y, -0.02);
  frame.name = 'screen-frame';
  group.add(frame);
  const glowTex = own(glowTexture());
  const glow = new Mesh(
    own(new PlaneGeometry(sc.width * GLOW_SCALE, sc.height * GLOW_SCALE * 1.4)),
    own(new MeshBasicMaterial({ map: glowTex, transparent: true, opacity: 0.35, blending: AdditiveBlending, depthWrite: false })),
  );
  glow.position.set(0, screenCentre.y, -0.05);
  glow.name = 'screen-glow';
  group.add(glow);

  // Labels: seat numbers on bookable seats, row letters at both ends of every row.
  let labels: InstancedMesh | null = null;
  let rowLabels: InstancedMesh | null = null;
  if (opts.labelAtlas) {
    const { atlas, texture } = opts.labelAtlas;
    const D = model.roomDepth;
    const specs: LabelSpec[] = model.seats
      .filter((s) => PICKABLE_LOOKS.includes(lookOf(s)))
      .map((s) => {
        const kind = s.recliner ? 'recliner' : 'standard';
        return { text: s.label, position: [s.x, s.floorY + SEAT_BACK_TOP[kind] + LABEL_LIFT, s.z + SEAT_BACK_Z[kind]], size: LABEL_SIZE };
      });
    labels = createLabelMesh(specs, atlas, texture, { colour: LABEL_COLOUR, fadeNear: NO_FADE.near, fadeFar: NO_FADE.far, hideNear: LABEL_HIDE_NEAR, minPx: SEAT_LABEL_MIN_PX });
    labels.name = 'labels';
    const rowSpecs = rowLabelSpecs(model);
    rowLabels = createLabelMesh(rowSpecs, atlas, texture, { colour: ROW_LABEL_COLOUR, fadeNear: ROW_LABEL_FADE.near * D, fadeFar: ROW_LABEL_FADE.far * D, hideNear: LABEL_HIDE_NEAR, minPx: ROW_LABEL_MIN_PX });
    rowLabels.name = 'row-labels';
    for (const mesh of [labels, rowLabels]) {
      own(mesh.geometry);
      own(mesh.material as ShaderMaterial);
      group.add(mesh);
    }
  }

  const originals = new Map<InstancedMesh, Material>([...buckets.values()].map((b) => [b.mesh, b.mesh.material as Material]));
  const colour = new Color();

  return {
    group,
    pickables,
    buckets,
    heads,
    labels,
    rowLabels,
    screenCentre,
    updateScreenFade(cameraZ) {
      const o = screenOpacity(cameraZ);
      screenMat.opacity = o;
      // A see-through screen must not hide the labels drawn after it.
      screenMat.depthWrite = o >= 1;
    },
    seatAt: (mesh, id) => meshSeats.get(mesh)?.[id],
    seatMeshes,
    setHover(seat) {
      hover.visible = !!seat;
      if (!seat) return;
      const kind = seat.recliner ? 'recliner' : 'standard';
      const h = SEAT_BACK_TOP[kind];
      const d = HOVER_DEPTH[kind];
      hover.scale.set(seat.width * 0.96, h, d);
      hover.position.set(seat.x, seat.floorY + h / 2, seat.z + SEAT_BACK_Z[kind] - d / 2 + 0.06);
    },
    setHeat(pTop5) {
      for (const b of buckets.values()) {
        if (!PICKABLE_LOOKS.includes(b.look)) continue;
        if (!pTop5) {
          b.mesh.material = originals.get(b.mesh)!;
          if (b.look === 'available') paintClasses(b.mesh, b.seats, model);
          else b.mesh.instanceColor = null; // back to the plain leather colour
          continue;
        }
        b.mesh.material = opts.materials.heat;
        b.seats.forEach((s, i) => {
          const [r, g, bl] = heatColour(pTop5.get(s.id) ?? 0);
          b.mesh.setColorAt(i, colour.setRGB(r, g, bl, SRGBColorSpace));
        });
        if (b.mesh.instanceColor) b.mesh.instanceColor.needsUpdate = true;
      }
    },
    showHeads(on, inFrontOfRow) {
      heads.visible = on;
      if (!on) return;
      // Only rows in front of the viewer matter; hide the rest by collapsing them.
      takenSeats.forEach((s, i) => {
        const visible = inFrontOfRow === undefined || s.gridRow < inFrontOfRow;
        m.makeTranslation(s.x, s.eyeY + HEAD_LENGTH / 2, s.z + 0.04);
        if (!visible) m.scale(new Vector3(0, 0, 0));
        heads.setMatrixAt(i, m);
      });
      heads.instanceMatrix.needsUpdate = true;
    },
    dispose() {
      for (const b of buckets.values()) b.mesh.dispose();
      heads.dispose();
      labels?.dispose();
      rowLabels?.dispose();
      disposables.forEach((d) => d.dispose());
    },
  };
}

/** Row letters just outside both ends of each row, at seat-back height. */
export function rowLabelSpecs(model: Pick<RenderModel, 'rowEnds'>): LabelSpec[] {
  return model.rowEnds.flatMap((r) => {
    const y = r.floorY + SEAT_BACK_TOP[r.recliner ? 'recliner' : 'standard'];
    return [
      { text: r.label, position: [r.xLeft - ROW_LABEL_GAP, y, r.z] as [number, number, number], size: ROW_LABEL_SIZE },
      { text: r.label, position: [r.xRight + ROW_LABEL_GAP, y, r.z] as [number, number, number], size: ROW_LABEL_SIZE },
    ];
  });
}

/** Available seats take their class's leather colour (the material itself is white). */
function paintClasses(mesh: InstancedMesh, seats: RenderSeat[], model: Pick<RenderModel, 'classes'>): void {
  const c = new Color();
  seats.forEach((s, i) => mesh.setColorAt(i, c.set(model.classes[s.classIndex]?.colour.leather ?? '#7a1d26')));
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
}
