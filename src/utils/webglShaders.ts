export interface ShaderPreset {
  id: string;
  name: string;
  description: string;
  fragmentSource: string;
}

export const VELOX_VERTEX_SHADER = `
attribute vec2 aPosition;
attribute vec2 aTexCoord;
varying vec2 vUv;
void main() {
  vUv = aTexCoord;
  gl_Position = vec4(aPosition, 0.0, 1.0);
}
`;

const COLOR_PIPELINE_GLSL = `
vec3 applyVeloxColor(vec3 col) {
  col = col * uBrightness;
  col = (col - 0.5) * uContrast + 0.5;
  float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = mix(vec3(luma), col, uSaturation);
  col = max(col, vec3(0.0));
  col = pow(col, vec3(1.0 / max(uGamma, 0.1)));
  return clamp(col, 0.0, 1.0);
}
`;

export const STARTER_SHADER_PRESETS: ShaderPreset[] = [
  {
    id: 'crisp-unsharp',
    name: 'Crisp Unsharp',
    description: 'Subtle edge sharpening & micro-contrast boost',
    fragmentSource: `precision mediump float;
uniform sampler2D uTexture;
uniform vec2 uResolution;
uniform float uTime;
uniform float uBrightness;
uniform float uContrast;
uniform float uSaturation;
uniform float uGamma;
varying vec2 vUv;
${COLOR_PIPELINE_GLSL}
void main() {
  vec2 px = 1.0 / max(uResolution, vec2(1.0));
  vec3 c = texture2D(uTexture, vUv).rgb;
  vec3 n = texture2D(uTexture, vUv + vec2(0.0, px.y)).rgb;
  vec3 s = texture2D(uTexture, vUv - vec2(0.0, px.y)).rgb;
  vec3 e = texture2D(uTexture, vUv + vec2(px.x, 0.0)).rgb;
  vec3 w = texture2D(uTexture, vUv - vec2(px.x, 0.0)).rgb;
  vec3 sharp = c + (c * 4.0 - n - s - e - w) * 0.22;
  gl_FragColor = vec4(applyVeloxColor(sharp), 1.0);
}`,
  },
  {
    id: 'film-grain',
    name: 'Cinema Grain',
    description: 'Gentle 35mm organic grain & soft vignette',
    fragmentSource: `precision mediump float;
uniform sampler2D uTexture;
uniform vec2 uResolution;
uniform float uTime;
uniform float uBrightness;
uniform float uContrast;
uniform float uSaturation;
uniform float uGamma;
varying vec2 vUv;
${COLOR_PIPELINE_GLSL}
float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}
void main() {
  vec3 col = texture2D(uTexture, vUv).rgb;
  float grain = (hash(vUv * uResolution + fract(uTime) * 100.0) - 0.5) * 0.055;
  vec2 centered = vUv - 0.5;
  float vig = 1.0 - dot(centered, centered) * 0.45;
  col = applyVeloxColor(col + grain) * vig;
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`,
  },
  {
    id: 'retro-crt',
    name: 'Warm CRT',
    description: 'Soft scanlines & subtle warm phosphor tone',
    fragmentSource: `precision mediump float;
uniform sampler2D uTexture;
uniform vec2 uResolution;
uniform float uTime;
uniform float uBrightness;
uniform float uContrast;
uniform float uSaturation;
uniform float uGamma;
varying vec2 vUv;
${COLOR_PIPELINE_GLSL}
void main() {
  vec3 col = texture2D(uTexture, vUv).rgb;
  col = applyVeloxColor(col);
  float scan = 0.92 + 0.08 * sin(vUv.y * uResolution.y * 1.6);
  col *= vec3(1.04, 1.0, 0.94) * scan;
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`,
  },
];

export const MAX_SHADER_BYTES = 32_768;

export function validateShaderSource(raw: string): { ok: true; source: string } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: false, error: 'Shader source is empty.' };
  }
  if (trimmed.length > MAX_SHADER_BYTES) {
    return { ok: false, error: 'Shader file exceeds 32 KB limit.' };
  }
  if (!trimmed.includes('gl_FragColor') && !trimmed.includes('fragColor')) {
    return {
      ok: false,
      error: 'Fragment shader must write to gl_FragColor (WebGL1 GLSL format).',
    };
  }
  if (!trimmed.includes('void main')) {
    return { ok: false, error: 'Fragment shader must include void main().' };
  }
  return { ok: true, source: trimmed };
}
