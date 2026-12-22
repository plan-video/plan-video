/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// lookUp (see icc-link.ts) on the graphics card, for looks redrawn on every frame of a drag. Good to within a level
// or two of lookUp, which draws the thumbnail that's kept.

import { SIDE } from "@/lib/icc-link";

const VERTEX = `#version 300 es
out vec2 at;
void main() {
  at = vec2(gl_VertexID == 1 ? 2.0 : 0.0, gl_VertexID == 2 ? 2.0 : 0.0);
  gl_Position = vec4(at * 2.0 - 1.0, 0.0, 1.0);
}`;
const FRAGMENT = `#version 300 es
precision highp float;
precision highp sampler3D;
uniform sampler2D picture;
uniform sampler3D look;
uniform float opacity;
in vec2 at;
out vec4 color;
void main() {
  vec4 from = texture(picture, vec2(at.x, 1.0 - at.y));
  vec3 to = texture(look, (from.bgr * ${SIDE - 1}.0 + 0.5) / ${SIDE}.0).rgb;
  color = vec4(mix(from.rgb, to, opacity) * from.a, from.a);
}`;

type Card = { gl: WebGL2RenderingContext; canvas: HTMLCanvasElement; opacity: WebGLUniformLocation | null; looks: WeakMap<Float32Array, WebGLTexture> };
let card: Card | null | undefined;

function cardOf(): Card | null {
  if (card !== undefined && !card?.gl.isContextLost()) return card;
  const canvas = document.createElement("canvas");
  // Without a real graphics card, lookUp on just the part that changed is quicker.
  const gl = canvas.getContext("webgl2", { failIfMajorPerformanceCaveat: true, antialias: false, depth: false });
  if (!gl) return (card = null);
  const program = gl.createProgram();
  for (const [kind, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
    const shader = gl.createShader(kind);
    if (!shader) return (card = null);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return (card = null);
  gl.useProgram(program);
  gl.uniform1i(gl.getUniformLocation(program, "picture"), 0);
  gl.uniform1i(gl.getUniformLocation(program, "look"), 1);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  for (const side of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, side, gl.CLAMP_TO_EDGE);
  for (const size of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, size, gl.NEAREST);
  return (card = { gl, canvas, opacity: gl.getUniformLocation(program, "opacity"), looks: new WeakMap() });
}

/** `picture` through a lookupTable, mixed in by `opacity`, on a canvas good until the next call; null without a graphics card. */
export function lookUpOnCard(picture: HTMLCanvasElement, table: Float32Array, opacity: number): HTMLCanvasElement | null {
  const found = cardOf();
  if (!found) return null;
  const { gl, canvas, looks } = found;
  if (canvas.width !== picture.width || canvas.height !== picture.height) [canvas.width, canvas.height] = [picture.width, picture.height];
  gl.viewport(0, 0, canvas.width, canvas.height);
  gl.activeTexture(gl.TEXTURE1);
  let look = looks.get(table);
  if (look) gl.bindTexture(gl.TEXTURE_3D, look);
  else {
    looks.set(table, (look = gl.createTexture()));
    gl.bindTexture(gl.TEXTURE_3D, look);
    for (const side of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(gl.TEXTURE_3D, side, gl.CLAMP_TO_EDGE);
    for (const size of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_3D, size, gl.LINEAR);
    gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGB16F, SIDE, SIDE, SIDE, 0, gl.RGB, gl.FLOAT, table);
  }
  gl.activeTexture(gl.TEXTURE0);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, picture);
  gl.uniform1f(found.opacity, opacity);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  return gl.isContextLost() ? null : canvas;
}
