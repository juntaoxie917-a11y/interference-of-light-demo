"use strict";

/* Added left-hand scene: continuous Huygens-Fresnel side-view wave field. */
(function (global) {
  const K = global.Depth3DKit;
  if (!K) throw new Error("Depth3DKit 尚未加载");

  const WAVE_FRAGMENT = [
    "#version 300 es",
    "precision highp float;",
    "in vec3 vWorld;",
    "in float vSignal;",
    "in float vAmplitude;",
    "uniform vec3 uTroughColor;",
    "uniform vec3 uCrestColor;",
    "uniform vec3 uGlowColor;",
    "out vec4 outColor;",
    "void main() {",
    "  vec3 normal = normalize(cross(dFdx(vWorld), dFdy(vWorld)));",
    "  vec3 lightDirection = normalize(vec3(-0.35, 0.86, 0.42));",
    "  float diffuse = abs(dot(normal, lightDirection));",
    "  float shading = 0.34 + 0.72 * diffuse;",
    "  float crestMix = smoothstep(-0.78, 0.82, vSignal);",
    "  vec3 baseColor = mix(uTroughColor, uCrestColor, crestMix);",
    "  float energy = smoothstep(0.015, 0.72, vAmplitude);",
    "  vec3 color = baseColor * mix(0.24, 1.0, energy) * shading;",
    "  float glow = pow(max(vSignal, 0.0), 5.0) * energy;",
    "  color += uGlowColor * glow * 0.30;",
    "  color += vec3(0.025, 0.07, 0.115) * (1.0 - energy);",
    "  outColor = vec4(color, 1.0);",
    "}",
  ].join("\n");

  const WAVE_VERTEX = [
    "#version 300 es",
    "precision highp float;",
    "layout(location = 0) in vec2 aFieldUv;",
    "layout(location = 1) in vec2 aGridUv;",
    "uniform sampler2D uField;",
    "uniform mat4 uViewProj;",
    "uniform float uTurn;",
    "uniform float uHeight;",
    "uniform float uPropMin;",
    "uniform float uPropMax;",
    "uniform float uTransverseHalf;",
    "out vec3 vWorld;",
    "out float vSignal;",
    "out float vAmplitude;",
    "const float TAU = 6.283185307179586;",
    "void main() {",
    "  vec2 complexField = texture(uField, aFieldUv).rg;",
    "  float angle = TAU * uTurn;",
    "  float c = cos(angle);",
    "  float s = sin(angle);",
    "  float signal = complexField.r * c - complexField.g * s;",
    "  float amplitude = length(complexField);",
    "  float worldX = mix(uPropMin, uPropMax, aGridUv.y);",
    "  float worldZ = mix(-uTransverseHalf, uTransverseHalf, aGridUv.x);",
    "  float worldY = signal * uHeight;",
    "  vWorld = vec3(worldX, worldY, worldZ);",
    "  vSignal = signal;",
    "  vAmplitude = amplitude;",
    "  gl_Position = uViewProj * vec4(vWorld, 1.0);",
    "}",
  ].join("\n");

  const INCOMING_VERTEX = [
    "#version 300 es",
    "precision highp float;",
    "layout(location = 0) in vec2 aFieldUv;",
    "layout(location = 1) in vec2 aGridUv;",
    "uniform mat4 uViewProj;",
    "uniform float uTurn;",
    "uniform float uKWorld;",
    "uniform float uBarrierX;",
    "uniform float uIncomingStart;",
    "uniform float uIncomingEnd;",
    "uniform float uTransverseHalf;",
    "uniform float uHeight;",
    "out vec3 vWorld;",
    "out float vSignal;",
    "out float vAmplitude;",
    "const float TAU = 6.283185307179586;",
    "void main() {",
    "  float worldX = mix(uIncomingStart, uIncomingEnd, aGridUv.y);",
    "  float worldZ = mix(-uTransverseHalf, uTransverseHalf, aGridUv.x);",
    "  float angle = uKWorld * (worldX - uBarrierX) - TAU * uTurn;",
    "  float signal = cos(angle);",
    "  vWorld = vec3(worldX, signal * uHeight, worldZ);",
    "  vSignal = signal;",
    "  vAmplitude = 1.0;",
    "  gl_Position = uViewProj * vec4(vWorld, 1.0);",
    "}",
  ].join("\n");

  const SCREEN_VERTEX = [
    "#version 300 es",
    "precision highp float;",
    "layout(location = 0) in vec2 aUv;",
    "uniform mat4 uViewProj;",
    "uniform float uScreenX;",
    "uniform float uTransverseHalf;",
    "uniform float uHalfHeight;",
    "out vec2 vUv;",
    "out vec3 vWorld;",
    "void main() {",
    "  vUv = aUv;",
    "  vWorld = vec3(uScreenX, mix(-uHalfHeight, uHalfHeight, aUv.y), mix(-uTransverseHalf, uTransverseHalf, aUv.x));",
    "  gl_Position = uViewProj * vec4(vWorld, 1.0);",
    "}",
  ].join("\n");

  const SCREEN_FRAGMENT = [
    "#version 300 es",
    "precision highp float;",
    "in vec2 vUv;",
    "in vec3 vWorld;",
    "uniform sampler2D uPattern;",
    "uniform float uProbeU;",
    "out vec4 outColor;",
    "void main() {",
    "  float intensity = texture(uPattern, vec2(vUv.x, 0.5)).r;",
    "  vec3 base = vec3(0.028, 0.048, 0.078);",
    "  vec3 gold = vec3(1.0, 0.69, 0.33);",
    "  vec3 color = base + gold * pow(max(intensity, 0.0), 0.86) * 0.96;",
    "  float edgeX = min(vUv.x, 1.0 - vUv.x);",
    "  float edgeY = min(vUv.y, 1.0 - vUv.y);",
    "  float frame = 1.0 - smoothstep(0.004, 0.017, min(edgeX, edgeY));",
    "  color += vec3(0.10, 0.34, 0.38) * frame * 0.75;",
    "  float majorGrid = 1.0 - smoothstep(0.0, 0.008, abs(fract(vUv.y * 8.0 + 0.5) - 0.5));",
    "  color += vec3(0.055, 0.095, 0.12) * majorGrid * 0.6;",
    "  float probe = exp(-pow((vUv.x - uProbeU) / 0.007, 2.0));",
    "  color += vec3(0.40, 0.94, 1.0) * probe * 0.62;",
    "  outColor = vec4(color, 1.0);",
    "}",
  ].join("\n");

  const RING_VERTEX = [
    "#version 300 es",
    "precision highp float;",
    "layout(location = 0) in vec4 aRing;",
    "uniform mat4 uViewProj;",
    "uniform float uBarrierX;",
    "uniform float uOverlayY;",
    "uniform float uHalfWidth;",
    "uniform int uSegments;",
    "out float vAlpha;",
    "out float vTint;",
    "void main() {",
    "  float segment = floor(float(gl_VertexID) * 0.5);",
    "  float u = segment / float(uSegments);",
    "  float side = mod(float(gl_VertexID), 2.0) == 0.0 ? -1.0 : 1.0;",
    "  float angle = mix(-1.5707963267948966, 1.5707963267948966, u);",
    "  float radius = aRing.y + side * uHalfWidth;",
    "  vec3 world = vec3(uBarrierX + 0.015 + radius * cos(angle), uOverlayY, aRing.x + radius * sin(angle));",
    "  vAlpha = aRing.z;",
    "  vTint = aRing.w;",
    "  gl_Position = uViewProj * vec4(world, 1.0);",
    "}",
  ].join("\n");

  const RING_FRAGMENT = [
    "#version 300 es",
    "precision highp float;",
    "in float vAlpha;",
    "in float vTint;",
    "out vec4 outColor;",
    "void main() {",
    "  vec3 leftColor = vec3(0.36, 1.0, 0.94);",
    "  vec3 rightColor = vec3(1.0, 0.55, 0.82);",
    "  vec3 color = mix(leftColor, rightColor, vTint);",
    "  outColor = vec4(color * vAlpha, vAlpha);",
    "}",
  ].join("\n");

  const RING_SEGMENTS = 56;
  const MAX_RINGS = 640;

  class OpticalScene3D {
    constructor(canvas) {
      this.canvas = canvas;
      this.gl = K.createContext(canvas);
      if (!this.gl) throw new Error("浏览器或显卡驱动不能创建 WebGL2 上下文");
      const gl = this.gl;
      this.floatLinear = Boolean(gl.getExtension("OES_texture_float_linear"));
      this.camera = { yaw: 0.38, pitch: 0.45, distance: 19.4, target: [0.62, -0.06, 0] };
      this.orbit = K.bindOrbit(canvas, this.camera);
      this.turn = 0;
      this.wavelengthNm = 550;
      this.probeMm = 0;
      this.fieldW = 0;
      this.fieldH = 0;
      this.patternWidth = 0;
      this.uploadCount = 0;
      this.frameCount = 0;
      this.lastDrawMs = 0;
      this.ringCount = 0;
      this.ringGlError = 0;

      this.waveProgram = K.createProgram(gl, WAVE_VERTEX, WAVE_FRAGMENT, "光学波面");
      this.incomingProgram = K.createProgram(gl, INCOMING_VERTEX, WAVE_FRAGMENT, "入射平面波");
      this.screenProgram = K.createProgram(gl, SCREEN_VERTEX, SCREEN_FRAGMENT, "光学探测屏");
      this.ringProgram = K.createProgram(gl, RING_VERTEX, RING_FRAGMENT, "缝口子波");
      this.solidProgram = K.createSolidProgram(gl);

      this.waveUniforms = K.uniformLocations(gl, this.waveProgram, [
        "uField", "uViewProj", "uTurn", "uHeight", "uPropMin", "uPropMax", "uTransverseHalf",
        "uTroughColor", "uCrestColor", "uGlowColor",
      ]);
      this.incomingUniforms = K.uniformLocations(gl, this.incomingProgram, [
        "uViewProj", "uTurn", "uKWorld", "uBarrierX", "uIncomingStart", "uIncomingEnd",
        "uTransverseHalf", "uHeight", "uTroughColor", "uCrestColor", "uGlowColor",
      ]);
      this.screenUniforms = K.uniformLocations(gl, this.screenProgram, [
        "uViewProj", "uScreenX", "uTransverseHalf", "uHalfHeight", "uPattern", "uProbeU",
      ]);
      this.ringUniforms = K.uniformLocations(gl, this.ringProgram, [
        "uViewProj", "uBarrierX", "uOverlayY", "uHalfWidth", "uSegments",
      ]);
      this.solidUniforms = {
        viewProjection: gl.getUniformLocation(this.solidProgram, "uViewProj"),
        color: gl.getUniformLocation(this.solidProgram, "uColor"),
        rimColor: gl.getUniformLocation(this.solidProgram, "uRimColor"),
      };

      // Mesh resolution is fixed; only the RG32F field texture switches between preview and final.
      this.waveMesh = K.createSurfaceMesh(gl, 560, 280);
      this.incomingMesh = K.createSurfaceMesh(gl, 2, 96);
      this.screenQuad = K.createUvQuad(gl);
      this.solidGeometry = K.createSolidGeometry(gl, K.barrierBoxes());
      this.texture = K.createFieldTexture(gl, this.floatLinear);
      this.patternTexture = K.createPatternTexture(gl);

      this.ringCapacity = MAX_RINGS;
      this.ringValues = new Float32Array(MAX_RINGS * 4);
      this.ringVao = gl.createVertexArray();
      this.ringBuffer = gl.createBuffer();
      gl.bindVertexArray(this.ringVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.ringBuffer);
      gl.bufferData(gl.ARRAY_BUFFER, this.ringValues.byteLength, gl.DYNAMIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 16, 0);
      gl.vertexAttribDivisor(0, 1);
      gl.bindVertexArray(null);
      gl.bindBuffer(gl.ARRAY_BUFFER, null);

      this.opticalPalette = {
        trough: new Float32Array([0.075, 0.33, 0.62]),
        crest: new Float32Array([1.0, 0.69, 0.32]),
        glow: new Float32Array([1.0, 0.65, 0.27]),
      };
      this.incomingPalette = {
        trough: new Float32Array([0.035, 0.23, 0.31]),
        crest: new Float32Array([0.18, 0.79, 0.76]),
        glow: new Float32Array([0.26, 0.86, 0.8]),
      };
      this.solidColor = new Float32Array([0.085, 0.13, 0.19]);
      this.solidRim = new Float32Array([0.025, 0.095, 0.125]);
    }

    resetCamera() { this.orbit.reset(); }

    setTurn(turn) {
      this.turn = Number.isFinite(turn) ? ((turn % 1) + 1) % 1 : 0;
    }

    setWavelength(wavelengthNm) {
      if (Number.isFinite(wavelengthNm)) this.wavelengthNm = wavelengthNm;
    }

    setProbe(positionMm) {
      if (Number.isFinite(positionMm)) this.probeMm = positionMm;
    }

    uploadField(field, width, height) {
      K.uploadFieldTexture(this.gl, this.texture, field, width, height);
      this.fieldW = width;
      this.fieldH = height;
      this.uploadCount += 1;
    }

    setPattern(pattern) {
      if (!pattern || !pattern.intensities) return;
      K.uploadPatternTexture(this.gl, this.patternTexture, pattern.intensities);
      this.patternWidth = pattern.intensities.length;
    }

    resize() {
      const gl = this.gl;
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      const width = Math.max(1, Math.round(this.canvas.clientWidth * dpr));
      const height = Math.max(1, Math.round(this.canvas.clientHeight * dpr));
      if (this.canvas.width !== width || this.canvas.height !== height) {
        this.canvas.width = width;
        this.canvas.height = height;
      }
      gl.viewport(0, 0, width, height);
      return width > 2 && height > 2;
    }

    draw() {
      if (!this.resize()) return;
      const gl = this.gl;
      const start = performance.now();
      const viewProjection = K.cameraViewProjection(this.camera, this.canvas.width / this.canvas.height);

      gl.viewport(0, 0, this.canvas.width, this.canvas.height);
      gl.clearColor(0.018, 0.035, 0.061, 1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LEQUAL);
      gl.disable(gl.CULL_FACE);
      gl.disable(gl.BLEND);
      gl.depthMask(true);

      this.drawIncoming(viewProjection);
      if (this.fieldW) this.drawWave(viewProjection);
      K.drawSolids(gl, this.solidProgram, this.solidUniforms, this.solidGeometry, viewProjection, this.solidColor, this.solidRim);
      if (this.patternWidth) this.drawScreen(viewProjection);
      this.drawWavelets(viewProjection);

      this.frameCount += 1;
      this.lastDrawMs = performance.now() - start;
    }

    drawIncoming(viewProjection) {
      const gl = this.gl;
      const visualWavelength = K.BENCH.visualWavelengthAt550Nm * this.wavelengthNm / K.BENCH.referenceWavelengthNm;
      const kWorld = K.TAU / (visualWavelength * 0.7);
      gl.useProgram(this.incomingProgram);
      gl.uniformMatrix4fv(this.incomingUniforms.uViewProj, false, viewProjection);
      gl.uniform1f(this.incomingUniforms.uTurn, this.turn);
      gl.uniform1f(this.incomingUniforms.uKWorld, kWorld);
      gl.uniform1f(this.incomingUniforms.uBarrierX, K.STAGE.barrierX);
      gl.uniform1f(this.incomingUniforms.uIncomingStart, K.STAGE.incomingStart);
      gl.uniform1f(this.incomingUniforms.uIncomingEnd, K.STAGE.incomingEnd);
      gl.uniform1f(this.incomingUniforms.uTransverseHalf, K.STAGE.transverseHalf);
      gl.uniform1f(this.incomingUniforms.uHeight, K.STAGE.incomingOpticalHeight);
      gl.uniform3fv(this.incomingUniforms.uTroughColor, this.incomingPalette.trough);
      gl.uniform3fv(this.incomingUniforms.uCrestColor, this.incomingPalette.crest);
      gl.uniform3fv(this.incomingUniforms.uGlowColor, this.incomingPalette.glow);
      gl.bindVertexArray(this.incomingMesh.vao);
      gl.drawElements(gl.TRIANGLES, this.incomingMesh.indexCount, gl.UNSIGNED_INT, 0);
      gl.bindVertexArray(null);
    }

    drawWave(viewProjection) {
      const gl = this.gl;
      gl.useProgram(this.waveProgram);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.texture);
      gl.uniform1i(this.waveUniforms.uField, 0);
      gl.uniformMatrix4fv(this.waveUniforms.uViewProj, false, viewProjection);
      gl.uniform1f(this.waveUniforms.uTurn, this.turn);
      gl.uniform1f(this.waveUniforms.uHeight, K.STAGE.opticalHeight);
      gl.uniform1f(this.waveUniforms.uPropMin, K.STAGE.propagationMin);
      gl.uniform1f(this.waveUniforms.uPropMax, K.STAGE.propagationMax);
      gl.uniform1f(this.waveUniforms.uTransverseHalf, K.STAGE.transverseHalf);
      gl.uniform3fv(this.waveUniforms.uTroughColor, this.opticalPalette.trough);
      gl.uniform3fv(this.waveUniforms.uCrestColor, this.opticalPalette.crest);
      gl.uniform3fv(this.waveUniforms.uGlowColor, this.opticalPalette.glow);
      gl.bindVertexArray(this.waveMesh.vao);
      gl.drawElements(gl.TRIANGLES, this.waveMesh.indexCount, gl.UNSIGNED_INT, 0);
      gl.bindVertexArray(null);
      gl.bindTexture(gl.TEXTURE_2D, null);
    }

    drawScreen(viewProjection) {
      const gl = this.gl;
      gl.useProgram(this.screenProgram);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.patternTexture);
      gl.uniform1i(this.screenUniforms.uPattern, 0);
      gl.uniformMatrix4fv(this.screenUniforms.uViewProj, false, viewProjection);
      gl.uniform1f(this.screenUniforms.uScreenX, K.STAGE.screenSurfaceX);
      gl.uniform1f(this.screenUniforms.uTransverseHalf, K.STAGE.transverseHalf);
      gl.uniform1f(this.screenUniforms.uHalfHeight, K.STAGE.screenHalfHeight);
      gl.uniform1f(this.screenUniforms.uProbeU, Math.max(0, Math.min(1, (this.probeMm + 30) / 60)));
      gl.bindVertexArray(this.screenQuad.vao);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      gl.bindVertexArray(null);
      gl.bindTexture(gl.TEXTURE_2D, null);
    }

    drawWavelets(viewProjection) {
      const gl = this.gl;
      const normalizedWavelength = K.BENCH.visualWavelengthAt550Nm * this.wavelengthNm / K.BENCH.referenceWavelengthNm;
      const maxNormalizedRadius = 8.8;
      // A few representative points per slit keep the secondary wavelets legible.
      // The surface itself still sums all 200 aperture samples from the worker.
      const offsets = [-0.22, 0, 0.22];
      const slitCenters = [-K.BENCH.slitSeparation / 2, K.BENCH.slitSeparation / 2];
      let count = 0;
      for (let slit = 0; slit < 2; slit += 1) {
        for (const offset of offsets) {
          const centerZ = (slitCenters[slit] + offset) * 0.7;
          for (let crest = 0; crest < 60 && count < this.ringCapacity; crest += 1) {
            const radiusNormalized = normalizedWavelength * (crest + this.turn);
            if (radiusNormalized > maxNormalizedRadius) break;
            if (radiusNormalized < 0.045) continue;
            const fade = Math.pow(1 - radiusNormalized / maxNormalizedRadius, 1.35);
            const emerge = Math.min(1, radiusNormalized / 0.38);
            const alpha = 0.82 * fade * emerge;
            if (alpha < 0.012) continue;
            const pointer = count * 4;
            this.ringValues[pointer] = centerZ;
            this.ringValues[pointer + 1] = radiusNormalized * 0.7;
            this.ringValues[pointer + 2] = alpha;
            this.ringValues[pointer + 3] = slit;
            count += 1;
          }
        }
      }
      if (!count) return;
      this.ringCount = count;

      gl.useProgram(this.ringProgram);
      gl.uniformMatrix4fv(this.ringUniforms.uViewProj, false, viewProjection);
      gl.uniform1f(this.ringUniforms.uBarrierX, K.STAGE.barrierX);
      gl.uniform1f(this.ringUniforms.uOverlayY, K.STAGE.waveletOverlayY);
      gl.uniform1f(this.ringUniforms.uHalfWidth, 0.032);
      gl.uniform1i(this.ringUniforms.uSegments, RING_SEGMENTS);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.ringBuffer);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.ringValues.subarray(0, count * 4));
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.disable(gl.DEPTH_TEST);
      gl.depthMask(false);
      gl.bindVertexArray(this.ringVao);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 2 * (RING_SEGMENTS + 1), count);
      this.ringGlError = gl.getError();
      gl.bindVertexArray(null);
      gl.depthMask(true);
      gl.enable(gl.DEPTH_TEST);
      gl.disable(gl.BLEND);
      gl.bindBuffer(gl.ARRAY_BUFFER, null);
    }

    diagnostics() {
      return {
        available: true,
        fieldW: this.fieldW,
        fieldH: this.fieldH,
        uploadCount: this.uploadCount,
        patternWidth: this.patternWidth,
        turn: this.turn,
        wavelengthNm: this.wavelengthNm,
        probeMm: this.probeMm,
        frameCount: this.frameCount,
        lastDrawMs: this.lastDrawMs,
        ringCount: this.ringCount,
        ringGlError: this.ringGlError,
        resolution: [this.canvas.width, this.canvas.height],
      };
    }
  }

  global.OpticalScene3D = OpticalScene3D;
})(window);
