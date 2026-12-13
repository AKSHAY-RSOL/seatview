// Text labels (seat numbers, row letters): one InstancedMesh of glyph quads sampling a
// runtime glyph atlas. Each label is a billboard: it always faces the camera, so it reads
// the right way round from the front of the hall, the back, or the side. Labels fade with
// distance (simple LOD) so the view stays readable.

import {
  CanvasTexture,
  Color,
  LinearFilter,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  PlaneGeometry,
  ShaderMaterial,
  type Texture,
} from 'three';
import { ATLAS_CELL, ATLAS_COLS, ATLAS_ROWS, type Atlas, layoutLabel } from './atlas.ts';

export interface LabelSpec {
  text: string;
  /** Label centre in world space. */
  position: [number, number, number];
  /** Glyph height in metres. */
  size: number;
}

export interface LabelStyle {
  colour: string;
  /** Fully visible closer than this many metres, hidden beyond `fadeFar`. */
  fadeNear: number;
  fadeFar: number;
  /** Hidden closer than `hideNear[0]` metres, fully visible beyond `hideNear[1]` (so a
   *  label right next to the camera doesn't fill the view). */
  hideNear: [number, number];
  /** Fade by on-screen glyph height (CSS px): hidden below [0], fully visible above [1].
   *  Text too small to read is noise, so it isn't drawn. */
  minPx: [number, number];
}

/** Row letters fade out far away, as multiples of the room depth. Seat numbers have no
 *  distance fade: they fade by on-screen size instead (SEAT_LABEL_MIN_PX). */
export const ROW_LABEL_FADE = { near: 2.5, far: 4.0 };
/** Metres: labels closer than this to the camera fade out. */
export const LABEL_HIDE_NEAR: [number, number] = [0.6, 1.5];
/** Use as fadeNear/fadeFar for "no distance fade" (finite: GLSL floats have no infinity). */
export const NO_FADE = { near: 1e9, far: 2e9 };
/** Seat numbers appear only once their glyphs are at least this tall on screen (CSS px). */
export const SEAT_LABEL_MIN_PX: [number, number] = [10, 13];
/** Row letters stay visible down to a smaller size (they are few and far apart). */
export const ROW_LABEL_MIN_PX: [number, number] = [5, 7];
/** Dark halo around each glyph so it reads on red leather and frosted seats alike. */
const HALO_COLOUR = '#08090b';
/** Halo radius in atlas texels, and the extra quad width it needs (in glyph heights). */
const HALO_TEXELS = 3.0;
const HALO_PAD = 0.12;

const vertex = /* glsl */ `
  attribute vec2 aCell;
  attribute float aWidth;
  attribute float aDx;
  attribute float aSize;
  uniform float uFadeNear;
  uniform float uFadeFar;
  uniform vec2 uHideNear;
  uniform vec2 uMinPx;
  uniform float uPxPerUnit;
  varying vec2 vUv;
  varying vec4 vCell;
  varying float vFade;
  void main() {
    vec2 grid = vec2(${ATLAS_COLS.toFixed(1)}, ${ATLAS_ROWS.toFixed(1)});
    vec2 cell = vec2(aCell.x, ${ATLAS_ROWS.toFixed(1)} - 1.0 - aCell.y);
    float w = aWidth + ${(2 * HALO_PAD).toFixed(3)};
    vec2 local = vec2((uv.x - 0.5) * w + 0.5, uv.y);
    vUv = (cell + local) / grid;
    vCell = vec4(cell / grid, (cell + 1.0) / grid);
    // Billboard: the instance matrix holds only the label centre; glyph corners are laid
    // out in view space, so the text always faces the camera and is never mirrored.
    vec4 centre = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
    vec4 view = viewMatrix * centre;
    view.xy += vec2(aDx + position.x * w, position.y) * aSize;
    float d = distance(centre.xyz, cameraPosition);
    float px = aSize * uPxPerUnit / max(1e-3, -view.z);
    vFade = (1.0 - smoothstep(uFadeNear, uFadeFar, d)) * smoothstep(uHideNear.x, uHideNear.y, d) * smoothstep(uMinPx.x, uMinPx.y, px);
    gl_Position = projectionMatrix * view;
  }
`;

const fragment = /* glsl */ `
  uniform sampler2D uAtlas;
  uniform vec3 uColor;
  uniform vec3 uHalo;
  uniform vec2 uTexel;
  varying vec2 vUv;
  varying vec4 vCell;
  varying float vFade;
  float ink(vec2 p) {
    // Stay inside this glyph's atlas cell so neighbours never bleed in.
    if (p.x < vCell.x || p.y < vCell.y || p.x > vCell.z || p.y > vCell.w) return 0.0;
    return texture2D(uAtlas, p).a;
  }
  void main() {
    float a = ink(vUv);
    vec2 r = uTexel * ${HALO_TEXELS.toFixed(1)};
    float h = max(max(max(ink(vUv + vec2(r.x, 0.0)), ink(vUv - vec2(r.x, 0.0))), max(ink(vUv + vec2(0.0, r.y)), ink(vUv - vec2(0.0, r.y)))),
                  max(max(ink(vUv + r * 0.7071), ink(vUv - r * 0.7071)), max(ink(vUv + vec2(r.x, -r.y) * 0.7071), ink(vUv + vec2(-r.x, r.y) * 0.7071))));
    float alpha = max(a, h * 0.9) * vFade;
    if (alpha < 0.02) discard;
    gl_FragColor = vec4(mix(uHalo, uColor, a), alpha);
  }
`;

/** One glyph instance: which atlas cell, where along its label, and the label it belongs to. */
export interface GlyphInstance {
  label: number;
  col: number;
  row: number;
  /** Glyph centre offset from the label centre, in glyph heights. */
  dx: number;
  advance: number;
}

export function labelGlyphs(specs: LabelSpec[], atlas: Pick<Atlas, 'glyphs'>): GlyphInstance[] {
  return specs.flatMap((s, label) => layoutLabel(s.text, atlas).map((g) => ({ label, ...g })));
}

/** `atlasTexture` must be the texture of the canvas `drawAtlas` drew `atlas` on. */
export function createLabelMesh(specs: LabelSpec[], atlas: Atlas, atlasTexture: Texture, style: LabelStyle): InstancedMesh {
  const glyphs = labelGlyphs(specs, atlas);
  const n = glyphs.length;
  const geo = new PlaneGeometry(1, 1);
  const cells = new Float32Array(n * 2);
  const widths = new Float32Array(n);
  const dxs = new Float32Array(n);
  const sizes = new Float32Array(n);
  const mat = new ShaderMaterial({
    vertexShader: vertex,
    fragmentShader: fragment,
    uniforms: {
      uAtlas: { value: atlasTexture },
      uColor: { value: new Color(style.colour) },
      uFadeNear: { value: style.fadeNear },
      uFadeFar: { value: style.fadeFar },
      uHideNear: { value: style.hideNear },
      uMinPx: { value: style.minPx },
      uPxPerUnit: { value: 1000 },
      uHalo: { value: new Color(HALO_COLOUR) },
      uTexel: { value: [1 / (ATLAS_COLS * ATLAS_CELL), 1 / (ATLAS_ROWS * ATLAS_CELL)] },
    },
    transparent: true,
    depthWrite: false,
  });
  const mesh = new InstancedMesh(geo, mat, Math.max(1, n));
  mesh.count = n;
  // On-screen pixels per world unit at distance 1, for the size-based fade.
  mesh.onBeforeRender = (renderer, _scene, camera) => {
    const h = renderer.domElement.clientHeight || renderer.domElement.height;
    mat.uniforms.uPxPerUnit!.value = (h / 2) * camera.projectionMatrix.elements[5]!;
  };
  const m = new Matrix4();
  glyphs.forEach((g, i) => {
    const s = specs[g.label]!;
    m.makeTranslation(...s.position);
    mesh.setMatrixAt(i, m);
    cells[i * 2] = g.col;
    cells[i * 2 + 1] = g.row;
    widths[i] = g.advance;
    dxs[i] = g.dx;
    sizes[i] = s.size;
  });
  geo.setAttribute('aCell', new InstancedBufferAttribute(cells, 2));
  geo.setAttribute('aWidth', new InstancedBufferAttribute(widths, 1));
  geo.setAttribute('aDx', new InstancedBufferAttribute(dxs, 1));
  geo.setAttribute('aSize', new InstancedBufferAttribute(sizes, 1));
  mesh.instanceMatrix.needsUpdate = true;
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;
  return mesh;
}

/** Texture for an atlas canvas: no mipmaps (glyphs are drawn at one size). */
export function atlasTexture(canvas: HTMLCanvasElement | OffscreenCanvas): CanvasTexture {
  const tex = new CanvasTexture(canvas as HTMLCanvasElement);
  tex.minFilter = LinearFilter;
  tex.generateMipmaps = false;
  return tex;
}
