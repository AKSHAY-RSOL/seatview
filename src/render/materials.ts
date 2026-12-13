// Materials. Leather uses a procedural normal map generated in code (docs/ASSETS.md: none).

import {
  Color,
  DataTexture,
  DoubleSide,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  RepeatWrapping,
  RGBAFormat,
  UnsignedByteType,
  Vector2,
} from 'three';
import { leatherNormalMap } from './leather.ts';

const NORMAL_SIZE = 256;

export function leatherNormalTexture(): DataTexture {
  const t = new DataTexture(leatherNormalMap(NORMAL_SIZE), NORMAL_SIZE, NORMAL_SIZE, RGBAFormat, UnsignedByteType);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.repeat.set(3, 3);
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

export interface SeatMaterials {
  available: MeshPhysicalMaterial;
  bestseller: MeshPhysicalMaterial;
  selected: MeshPhysicalMaterial;
  taken: MeshPhysicalMaterial;
  unknown: MeshPhysicalMaterial;
  heat: MeshStandardMaterial;
  head: MeshStandardMaterial;
}

function leather(normal: DataTexture, colour: string, sheen: string): MeshPhysicalMaterial {
  return new MeshPhysicalMaterial({
    color: new Color(colour),
    roughness: 0.55,
    metalness: 0,
    normalMap: normal,
    normalScale: new Vector2(0.6, 0.6),
    clearcoat: 0.35,
    clearcoatRoughness: 0.4,
    sheen: 0.6,
    sheenColor: new Color(sheen),
    sheenRoughness: 0.5,
  });
}

/** Frosted, see-through look for seats you can't book ("blurred", as requested). */
function frosted(colour: string): MeshPhysicalMaterial {
  return new MeshPhysicalMaterial({
    color: new Color(colour),
    roughness: 0.9,
    metalness: 0,
    transmission: 0.85,
    thickness: 0.3,
    transparent: true,
    opacity: 0.22,
    depthWrite: false,
    side: DoubleSide,
  });
}

export function createSeatMaterials(): SeatMaterials {
  const normal = leatherNormalTexture();
  return {
    // White base: each seat's class colour comes in as an instance colour (classes.ts).
    available: leather(normal, '#ffffff', '#8e8480'),
    bestseller: leather(normal, '#7a4a12', '#f2c04a'),
    selected: leather(normal, '#1f7a3a', '#9ee6a8'),
    taken: frosted('#c9d2dc'),
    unknown: frosted('#e0c98a'),
    // Heat map: plain white base (no sheen) so the per-instance colour reads true.
    heat: new MeshStandardMaterial({ color: new Color('#ffffff'), roughness: 0.75, metalness: 0 }),
    head: new MeshStandardMaterial({ color: new Color('#2c3138'), roughness: 0.8, transparent: true, opacity: 0.85 }),
  };
}
