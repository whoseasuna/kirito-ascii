import { MONOSPACE_FONT_STACK } from "./asciiCore";
import { hexToRgbNormalized } from "./renderer";
import type { AsciiFrameData } from "./types";

const VERTEX_SHADER = `#version 300 es
precision highp float;
layout(location = 0) in vec2 aPos;
out vec2 vUv;
void main() {
  vUv = vec2((aPos.x + 1.0) * 0.5, 1.0 - (aPos.y + 1.0) * 0.5);
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`;

const FRAGMENT_SHADER = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;

uniform sampler2D uAtlas;
uniform sampler2D uGrid;
uniform vec2 uGridSize;
uniform float uAtlasCols;
uniform float uAtlasRows;
uniform float uFontScale;
uniform int uColorMode; // 0=mono, 1=gray, 2=color
uniform vec3 uFgColor;
uniform vec3 uBgColor;

void main() {
  vec2 cellPos = vUv * uGridSize;
  vec2 cellIdx = floor(clamp(cellPos, vec2(0.0), uGridSize - 1.0));
  vec2 cellUv = fract(cellPos);

  vec2 gridSampleUv = (cellIdx + 0.5) / uGridSize;
  vec4 cellData = texture(uGrid, gridSampleUv);

  float glyphIndex = floor(cellData.a * 255.0 + 0.5);
  float ax = mod(glyphIndex, uAtlasCols);
  float ay = floor(glyphIndex / uAtlasCols);

  // Scale UV inside cell around center to honor fontSizeScale
  vec2 centered = (cellUv - 0.5) / max(0.4, uFontScale) + 0.5;
  float alpha = 0.0;
  if (centered.x >= 0.0 && centered.x <= 1.0 && centered.y >= 0.0 && centered.y <= 1.0) {
    vec2 atlasUv = vec2(
      (ax + centered.x) / uAtlasCols,
      (ay + centered.y) / uAtlasRows
    );
    alpha = texture(uAtlas, atlasUv).r;
  }

  vec3 fg = uFgColor;
  if (uColorMode == 1) {
    float g = cellData.r;
    fg = vec3(g, g, g);
  } else if (uColorMode == 2) {
    fg = cellData.rgb;
  }

  outColor = vec4(mix(uBgColor, fg, alpha), 1.0);
}
`;

function compileShader(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) throw new Error("Failed to allocate WebGL shader");
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const msg = gl.getShaderInfoLog(shader) ?? "Shader compile failed";
    gl.deleteShader(shader);
    throw new Error(msg);
  }
  return shader;
}

/**
 * Hardware-accelerated WebGL2 ASCII glyph-atlas renderer.
 * Renders an entire frame of up to 360x220 glyphs in a single draw call.
 */
export class WebGL2AsciiRenderer {
  private gl: WebGL2RenderingContext | null = null;
  private program: WebGLProgram | null = null;
  private vao: WebGLVertexArrayObject | null = null;
  private vbo: WebGLBuffer | null = null;
  private atlasTex: WebGLTexture | null = null;
  private gridTex: WebGLTexture | null = null;
  private canvas: HTMLCanvasElement;
  private handleLostBound: ((e: Event) => void) | null = null;

  private lastRamp = "";
  private atlasCols = 1;
  private atlasRows = 1;
  private gridCols = 0;
  private gridRows = 0;
  private uploadBuffer = new Uint8Array(0);
  private lost = false;

  private uniforms: {
    uAtlas: WebGLUniformLocation | null;
    uGrid: WebGLUniformLocation | null;
    uGridSize: WebGLUniformLocation | null;
    uAtlasCols: WebGLUniformLocation | null;
    uAtlasRows: WebGLUniformLocation | null;
    uFontScale: WebGLUniformLocation | null;
    uColorMode: WebGLUniformLocation | null;
    uFgColor: WebGLUniformLocation | null;
    uBgColor: WebGLUniformLocation | null;
  } = {
    uAtlas: null,
    uGrid: null,
    uGridSize: null,
    uAtlasCols: null,
    uAtlasRows: null,
    uFontScale: null,
    uColorMode: null,
    uFgColor: null,
    uBgColor: null,
  };

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.init();
  }

  private init(): void {
    const gl = this.canvas.getContext("webgl2", {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: true,
      powerPreference: "high-performance",
    });

    if (!gl) {
      this.lost = true;
      return;
    }

    this.gl = gl;

    const handleLost = (e: Event) => {
      e.preventDefault();
      this.lost = true;
    };
    this.handleLostBound = handleLost;
    this.canvas.addEventListener("webglcontextlost", handleLost);

    try {
      const vs = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER);
      const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER);
      const program = gl.createProgram();
      if (!program) throw new Error("Failed to create WebGL2 program");
      gl.attachShader(program, vs);
      gl.attachShader(program, fs);
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
        throw new Error(gl.getProgramInfoLog(program) ?? "Link error");
      }
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      this.program = program;

      this.uniforms = {
        uAtlas: gl.getUniformLocation(program, "uAtlas"),
        uGrid: gl.getUniformLocation(program, "uGrid"),
        uGridSize: gl.getUniformLocation(program, "uGridSize"),
        uAtlasCols: gl.getUniformLocation(program, "uAtlasCols"),
        uAtlasRows: gl.getUniformLocation(program, "uAtlasRows"),
        uFontScale: gl.getUniformLocation(program, "uFontScale"),
        uColorMode: gl.getUniformLocation(program, "uColorMode"),
        uFgColor: gl.getUniformLocation(program, "uFgColor"),
        uBgColor: gl.getUniformLocation(program, "uBgColor"),
      };

      const vao = gl.createVertexArray();
      gl.bindVertexArray(vao);
      const vbo = gl.createBuffer();
      this.vbo = vbo;
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      gl.bufferData(
        gl.ARRAY_BUFFER,
        new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
        gl.STATIC_DRAW
      );
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      gl.bindVertexArray(null);
      this.vao = vao;

      this.atlasTex = gl.createTexture();
      this.gridTex = gl.createTexture();

      gl.bindTexture(gl.TEXTURE_2D, this.gridTex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    } catch {
      this.lost = true;
    }
  }

  get isAvailable(): boolean {
    return Boolean(this.gl && this.program && !this.lost && this.canvas.isConnected);
  }

  get targetCanvas(): HTMLCanvasElement {
    return this.canvas;
  }

  private buildAtlas(ramp: string, charAspect: number): void {
    const gl = this.gl;
    if (!gl || !this.atlasTex) return;

    const chars = Array.from(ramp).slice(0, 255);
    const count = Math.max(1, chars.length);
    const atlasCols = Math.min(16, count);
    const atlasRows = Math.ceil(count / atlasCols);

    const cellH = 48;
    const cellW = Math.max(24, Math.round(cellH * charAspect));

    const atlasCanvas = document.createElement("canvas");
    atlasCanvas.width = atlasCols * cellW;
    atlasCanvas.height = atlasRows * cellH;
    const ctx = atlasCanvas.getContext("2d");
    if (!ctx) return;

    ctx.fillStyle = "#000000";
    ctx.fillRect(0, 0, atlasCanvas.width, atlasCanvas.height);
    ctx.fillStyle = "#ffffff";
    ctx.font = `${cellH * 0.94}px ${MONOSPACE_FONT_STACK}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    for (let i = 0; i < count; i++) {
      const col = i % atlasCols;
      const row = Math.floor(i / atlasCols);
      const ch = chars[i] ?? " ";
      ctx.fillText(ch, (col + 0.5) * cellW, (row + 0.52) * cellH);
    }

    gl.bindTexture(gl.TEXTURE_2D, this.atlasTex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, atlasCanvas);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    this.atlasCols = atlasCols;
    this.atlasRows = atlasRows;
    this.lastRamp = ramp;
  }

  render(
    frame: AsciiFrameData,
    targetWidth: number,
    targetHeight: number,
    charAspect: number,
    dpr = 1
  ): number {
    if (!this.isAvailable || !this.gl || !this.program || !this.vao) return 0;
    const t0 = performance.now();
    const gl = this.gl;

    const pixelW = Math.max(1, Math.round(targetWidth * dpr));
    const pixelH = Math.max(1, Math.round(targetHeight * dpr));
    if (this.canvas.width !== pixelW || this.canvas.height !== pixelH) {
      this.canvas.width = pixelW;
      this.canvas.height = pixelH;
    }

    if (this.lastRamp !== frame.ramp) {
      this.buildAtlas(frame.ramp, charAspect);
    }

    const total = frame.cols * frame.rows;
    if (this.uploadBuffer.length < total * 4) {
      this.uploadBuffer = new Uint8Array(total * 4);
    }

    const maxGlyph = Math.min(254, Math.max(0, Array.from(frame.ramp).length - 1));
    for (let i = 0; i < total; i++) {
      const o = i * 4;
      const c = i * 3;
      this.uploadBuffer[o] = frame.colorRGB[c] ?? 255;
      this.uploadBuffer[o + 1] = frame.colorRGB[c + 1] ?? 255;
      this.uploadBuffer[o + 2] = frame.colorRGB[c + 2] ?? 255;
      const gi = frame.charIndices[i] ?? 0;
      this.uploadBuffer[o + 3] = gi > maxGlyph ? maxGlyph : gi;
    }

    gl.bindTexture(gl.TEXTURE_2D, this.gridTex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    if (this.gridCols !== frame.cols || this.gridRows !== frame.rows) {
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA,
        frame.cols,
        frame.rows,
        0,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        this.uploadBuffer.subarray(0, total * 4)
      );
      this.gridCols = frame.cols;
      this.gridRows = frame.rows;
    } else {
      gl.texSubImage2D(
        gl.TEXTURE_2D,
        0,
        0,
        0,
        frame.cols,
        frame.rows,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        this.uploadBuffer.subarray(0, total * 4)
      );
    }

    gl.viewport(0, 0, pixelW, pixelH);
    gl.useProgram(this.program);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.atlasTex);
    gl.uniform1i(this.uniforms.uAtlas, 0);

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.gridTex);
    gl.uniform1i(this.uniforms.uGrid, 1);

    gl.uniform2f(this.uniforms.uGridSize, frame.cols, frame.rows);
    gl.uniform1f(this.uniforms.uAtlasCols, this.atlasCols);
    gl.uniform1f(this.uniforms.uAtlasRows, this.atlasRows);
    gl.uniform1f(this.uniforms.uFontScale, frame.fontSizeScale);
    gl.uniform1i(
      this.uniforms.uColorMode,
      frame.colorMode === "color" ? 2 : frame.colorMode === "grayscale" ? 1 : 0
    );

    const [fgR, fgG, fgB] = hexToRgbNormalized(frame.foregroundColor);
    const [bgR, bgG, bgB] = hexToRgbNormalized(frame.backgroundColor);
    gl.uniform3f(this.uniforms.uFgColor, fgR, fgG, fgB);
    gl.uniform3f(this.uniforms.uBgColor, bgR, bgG, bgB);

    gl.bindVertexArray(this.vao);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
    gl.bindVertexArray(null);

    return performance.now() - t0;
  }

  dispose(): void {
    if (this.handleLostBound) {
      this.canvas.removeEventListener("webglcontextlost", this.handleLostBound);
      this.handleLostBound = null;
    }
    const gl = this.gl;
    if (!gl) return;
    if (this.atlasTex) gl.deleteTexture(this.atlasTex);
    if (this.gridTex) gl.deleteTexture(this.gridTex);
    if (this.vbo) gl.deleteBuffer(this.vbo);
    if (this.vao) gl.deleteVertexArray(this.vao);
    if (this.program) gl.deleteProgram(this.program);
    const lose = gl.getExtension("WEBGL_lose_context");
    lose?.loseContext();
    this.gl = null;
    this.lost = true;
  }
}
