import { Scene } from "@babylonjs/core/scene";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import type { BaseTexture } from "@babylonjs/core/Materials/Textures/baseTexture";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { VertexBuffer } from "@babylonjs/core/Buffers/buffer";

// Signs with words on them. Every sign in town uses signMaterial(): it shows its texture as it is (not shaded by the
// sun, so the words stay readable from any side and in any shadow) at a brightness that follows the time of day, so at
// night all signs are equally dim, as if lit by the street lamps, instead of some glowing and some going black.
// Atmosphere.ts calls updateSigns() every frame.

const DAY_LEVEL = 0.92;
const NIGHT_LEVEL = 0.4;

const signTextures: BaseTexture[] = [];

export function signMaterial(scene: Scene, name: string, texture: BaseTexture): StandardMaterial {
  const material = new StandardMaterial(name, scene);
  material.diffuseColor = Color3.Black();
  material.specularColor = Color3.Black();
  material.emissiveTexture = texture;
  material.disableLighting = true;
  texture.level = DAY_LEVEL;
  signTextures.push(texture);
  return material;
}

// night: 0 by day, 1 at night.
export function updateSigns(night: number): void {
  const level = DAY_LEVEL + (NIGHT_LEVEL - DAY_LEVEL) * night;
  for (const texture of signTextures) texture.level = level;
}

export interface SignStyle {
  background: string;
  color: string;
  border?: string;
  arrow?: "left" | "right";
}

interface Cell {
  u0: number;
  v0: number;
  u1: number;
  v1: number;
}

// Many signs in one texture (one material, so they all join into one mesh per district). Each entry gets a cell with
// the shape of its board, so the words are never stretched.
export class SignAtlas {
  readonly material: StandardMaterial;
  private cells = new Map<string, Cell>();
  private static readonly SIZE = 1024;
  private static readonly ROW = 128;

  constructor(
    private scene: Scene,
    name: string,
    entries: { key: string; text: string; width: number; height: number; style: SignStyle }[],
  ) {
    const size = SignAtlas.SIZE;
    const row = SignAtlas.ROW;
    const rows = Math.max(1, Math.ceil(entries.reduce((n, e) => n + Math.min(size, Math.round((row * e.width) / e.height)) + 4, 0) / size) + 1);
    const height = Math.min(1024, 2 ** Math.ceil(Math.log2(rows * row)));
    const texture = new DynamicTexture(`${name}Texture`, { width: size, height }, scene, true);
    const ctx = texture.getContext() as unknown as CanvasRenderingContext2D;
    let x = 0;
    let y = 0;
    for (const e of entries) {
      const w = Math.min(size, Math.round((row * e.width) / e.height));
      if (x + w > size) {
        x = 0;
        y += row;
      }
      drawSign(ctx, x, y, w, row, e.text, e.style);
      // DynamicTexture rows: v = 1 at the top of the canvas
      this.cells.set(e.key, { u0: (x + 1) / size, u1: (x + w - 1) / size, v0: 1 - (y + row - 1) / height, v1: 1 - (y + 1) / height });
      x += w + 4;
    }
    texture.update();
    texture.anisotropicFilteringLevel = 4;
    this.material = signMaterial(scene, `${name}Mat`, texture);
  }

  // A flat board showing one entry. Its front faces -z (read by someone standing south of it, looking north).
  plane(key: string, width: number, height: number): Mesh {
    const cell = this.cells.get(key);
    const plane = MeshBuilder.CreatePlane(`sign_${key}`, { width, height }, this.scene);
    if (cell) {
      const uvs = plane.getVerticesData(VertexBuffer.UVKind) as number[];
      for (let k = 0; k < uvs.length; k += 2) {
        uvs[k] = cell.u0 + uvs[k] * (cell.u1 - cell.u0);
        uvs[k + 1] = cell.v0 + uvs[k + 1] * (cell.v1 - cell.v0);
      }
      plane.setVerticesData(VertexBuffer.UVKind, uvs);
    }
    plane.isPickable = false;
    return plane;
  }
}

// Draws one sign into a canvas cell: background, a border, the words as big as they fit, and an optional arrow.
export function drawSign(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, text: string, style: SignStyle): void {
  ctx.fillStyle = style.background;
  ctx.fillRect(x, y, w, h);
  const pad = Math.round(h * 0.07);
  if (style.border) {
    ctx.strokeStyle = style.border;
    ctx.lineWidth = Math.max(4, Math.round(h * 0.06));
    ctx.strokeRect(x + pad, y + pad, w - pad * 2, h - pad * 2);
  }
  const arrowW = style.arrow ? h * 0.55 : 0;
  const room = w - pad * 4 - arrowW * 1.2;
  let fontSize = Math.floor(h * 0.56);
  ctx.font = `bold ${fontSize}px Arial, "Liberation Sans", sans-serif`;
  while (ctx.measureText(text).width > room && fontSize > 10) {
    fontSize -= 2;
    ctx.font = `bold ${fontSize}px Arial, "Liberation Sans", sans-serif`;
  }
  const textW = ctx.measureText(text).width;
  const total = textW + (style.arrow ? arrowW * 1.2 : 0);
  let left = x + (w - total) / 2;
  const mid = y + h / 2;
  ctx.fillStyle = style.color;
  if (style.arrow === "left") {
    arrow(ctx, left, mid, arrowW, h * 0.42, -1);
    left += arrowW * 1.2;
  }
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(text, left, mid + h * 0.03);
  if (style.arrow === "right") arrow(ctx, left + textW + arrowW * 0.2, mid, arrowW, h * 0.42, 1);
}

// A chunky arrow `w` wide and `h` tall, pointing left (-1) or right (+1), starting at x.
function arrow(ctx: CanvasRenderingContext2D, x: number, mid: number, w: number, h: number, dir: number): void {
  const tip = dir > 0 ? x + w : x;
  const back = dir > 0 ? x : x + w;
  const neck = dir > 0 ? x + w * 0.5 : x + w * 0.5;
  ctx.beginPath();
  ctx.moveTo(tip, mid);
  ctx.lineTo(neck, mid - h / 2);
  ctx.lineTo(neck, mid - h / 5);
  ctx.lineTo(back, mid - h / 5);
  ctx.lineTo(back, mid + h / 5);
  ctx.lineTo(neck, mid + h / 5);
  ctx.lineTo(neck, mid + h / 2);
  ctx.closePath();
  ctx.fill();
}
