import React, { useEffect, useRef } from 'react';
import { VELOX_VERTEX_SHADER } from '../utils/webglShaders';

interface ShaderCanvasOverlayProps {
  active: boolean;
  fragmentSource: string;
  sourceEl: HTMLVideoElement | HTMLCanvasElement | null;
  brightness: number;
  contrast: number;
  saturation: number;
  gamma: number;
  onError: (msg: string) => void;
}

export const ShaderCanvasOverlay: React.FC<ShaderCanvasOverlayProps> = ({
  active,
  fragmentSource,
  sourceEl,
  brightness,
  contrast,
  saturation,
  gamma,
  onError,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const uniformsRef = useRef({ brightness, contrast, saturation, gamma });
  uniformsRef.current = { brightness, contrast, saturation, gamma };
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;

  useEffect(() => {
    if (!active || !fragmentSource.trim() || !sourceEl) {
      return;
    }
    const canvas = canvasRef.current;
    if (!canvas) return;

    const gl = canvas.getContext('webgl', {
      alpha: false,
      antialias: false,
      preserveDrawingBuffer: false,
      powerPreference: 'high-performance',
    });
    if (!gl) {
      onErrorRef.current('WebGL is unavailable in this browser.');
      return;
    }

    const compile = (type: number, src: string): WebGLShader | null => {
      const sh = gl.createShader(type);
      if (!sh) return null;
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
        const log = gl.getShaderInfoLog(sh) || 'Shader compilation failed.';
        gl.deleteShader(sh);
        onErrorRef.current(log.slice(0, 180));
        return null;
      }
      return sh;
    };

    const vs = compile(gl.VERTEX_SHADER, VELOX_VERTEX_SHADER);
    const fs = compile(gl.FRAGMENT_SHADER, fragmentSource);
    if (!vs || !fs) {
      if (vs) gl.deleteShader(vs);
      if (fs) gl.deleteShader(fs);
      return;
    }

    const program = gl.createProgram();
    if (!program) {
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      onErrorRef.current('Could not create WebGL shader program.');
      return;
    }
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);

    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const log = gl.getProgramInfoLog(program) || 'Shader link failed.';
      gl.deleteProgram(program);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      onErrorRef.current(log.slice(0, 180));
      return;
    }

    gl.useProgram(program);

    // Fullscreen quad: position (x,y) + texCoord (u,v) with flipped V for video coordinates
    const quadData = new Float32Array([
      -1, -1, 0, 1,
       1, -1, 1, 1,
      -1,  1, 0, 0,
       1,  1, 1, 0,
    ]);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, quadData, gl.STATIC_DRAW);

    const posLoc = gl.getAttribLocation(program, 'aPosition');
    const uvLoc = gl.getAttribLocation(program, 'aTexCoord');
    if (posLoc >= 0) {
      gl.enableVertexAttribArray(posLoc);
      gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 16, 0);
    }
    if (uvLoc >= 0) {
      gl.enableVertexAttribArray(uvLoc);
      gl.vertexAttribPointer(uvLoc, 2, gl.FLOAT, false, 16, 8);
    }

    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

    const uTex = gl.getUniformLocation(program, 'uTexture');
    const uRes = gl.getUniformLocation(program, 'uResolution');
    const uTime = gl.getUniformLocation(program, 'uTime');
    const uB = gl.getUniformLocation(program, 'uBrightness');
    const uC = gl.getUniformLocation(program, 'uContrast');
    const uS = gl.getUniformLocation(program, 'uSaturation');
    const uG = gl.getUniformLocation(program, 'uGamma');

    onErrorRef.current('');

    let rafId = 0;
    let disposed = false;
    const startMs = performance.now();

    const render = (now: number) => {
      if (disposed) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        rafId = requestAnimationFrame(render);
        return;
      }

      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const targetW = Math.max(1, Math.round(rect.width * dpr));
      const targetH = Math.max(1, Math.round(rect.height * dpr));
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
      gl.viewport(0, 0, targetW, targetH);

      const isVideo = sourceEl instanceof HTMLVideoElement;
      const ready = isVideo ? sourceEl.readyState >= 2 : sourceEl.width > 0 && sourceEl.height > 0;
      if (ready) {
        try {
          gl.bindTexture(gl.TEXTURE_2D, texture);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, sourceEl);
        } catch {
          onErrorRef.current(
            'This remote stream blocks WebGL shader reads (CORS). Use the standard sliders or a local/same-origin video.'
          );
          disposed = true;
          return;
        }

        const u = uniformsRef.current;
        if (uTex) gl.uniform1i(uTex, 0);
        if (uRes) gl.uniform2f(uRes, targetW, targetH);
        if (uTime) gl.uniform1f(uTime, (now - startMs) / 1000);
        if (uB) gl.uniform1f(uB, u.brightness / 100);
        if (uC) gl.uniform1f(uC, u.contrast / 100);
        if (uS) gl.uniform1f(uS, u.saturation / 100);
        if (uG) gl.uniform1f(uG, u.gamma);

        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);

    return () => {
      disposed = true;
      if (rafId) cancelAnimationFrame(rafId);
      gl.deleteTexture(texture);
      gl.deleteBuffer(buf);
      gl.deleteProgram(program);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
    };
  }, [active, fragmentSource, sourceEl]);

  if (!active || !fragmentSource.trim() || !sourceEl) {
    return null;
  }

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 w-full h-full object-contain z-[2]"
    />
  );
};
