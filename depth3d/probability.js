"use strict";

/* Added right-hand scene: probability wave packet, phase colouring and real detections. */
(function (global) {
  const K = global.Depth3DKit;
  if (!K) throw new Error("Depth3DKit 尚未加载");

  const TIMELINE = Object.freeze({
    totalMs: 2800,
    incomingMs: 900,
    afterStartMs: 880,
    afterDurationMs: 1560,
    afterEndMs: 2440,
    pulseWidth: 0.088,
    flashLifeMs: 300,
  });

  const PROB_FRAGMENT = [
    "#version 300 es",
    "precision highp float;",
    "in vec3 vWorld;",
    "in float vDensity;",
    "in float vPhase;",
    "out vec4 outColor;",
    "void main() {",
    "  vec3 normal = normalize(cross(dFdx(vWorld), dFdy(vWorld)));",
    "  vec3 lightDirection = normalize(vec3(-0.35, 0.86, 0.42));",
    "  float diffuse = abs(dot(normal, lightDirection));",
    "  float shading = 0.36 + 0.74 * diffuse;",
    "  float phaseMix = 0.5 + 0.5 * cos(vPhase);",
    "  vec3 cool = vec3(0.12, 0.43, 0.95);",
    "  vec3 violet = vec3(0.52, 0.31, 0.96);",
    "  vec3 aqua = vec3(0.13, 0.83, 0.86);",
    "  vec3 base = mix(cool, violet, phaseMix);",
    "  float energy = clamp(vDensity, 0.0, 1.0);",
    "  base = mix(base, aqua, smoothstep(0.2, 0.9, energy) * 0.22);",
    "  vec3 color = base * mix(0.22, 1.08, energy) * shading;",
    "  color += vec3(0.15, 0.45, 0.90) * pow(energy, 2.1) * 0.42;",
    "  color += vec3(0.55, 0.82, 1.0) * pow(energy, 4.0) * 0.26;",
    "  color += vec3(0.018, 0.025, 0.07) * (1.0 - energy);",
    "  outColor = vec4(color, 1.0);",
    "}",
  ].join("\n");

  const SURFACE_VERTEX = [
    "#version 300 es",
    "precision highp float;",
    "layout(location = 0) in vec2 aFieldUv;",
    "layout(location = 1) in vec2 aGridUv;",
    "uniform sampler2D uField;",
    "uniform mat4 uViewProj;",
    "uniform float uTurn;",
    "uniform float uPulseCenter;",
    "uniform float uPulseWidth;",
    "uniform float uHeight;",
    "uniform float uPropMin;",
    "uniform float uPropMax;",
    "uniform float uTransverseHalf;",
    "out vec3 vWorld;",
    "out float vDensity;",
    "out float vPhase;",
    "const float TAU = 6.283185307179586;",
    "void main() {",
    "  vec2 complexField = texture(uField, aFieldUv).rg;",
    "  float amplitude = min(1.0, length(complexField));",
    "  float offset = (aGridUv.y - uPulseCenter) / uPulseWidth;",
    "  float pulse = exp(-0.5 * offset * offset);",
    "  float density = min(1.0, pow(amplitude, 1.15) * pulse);",
    "  float fieldPhase = atan(complexField.g, complexField.r + 0.0000001);",
    "  float phase = fieldPhase + TAU * uTurn;",
    "  float worldX = mix(uPropMin, uPropMax, aGridUv.y);",
    "  float worldZ = mix(-uTransverseHalf, uTransverseHalf, aGridUv.x);",
    "  vWorld = vec3(worldX, density * uHeight, worldZ);",
    "  vDensity = density;",
    "  vPhase = phase;",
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
    "uniform float uCenter;",
    "uniform float uKWorld;",
    "uniform float uBarrierX;",
    "uniform float uIncomingStart;",
    "uniform float uIncomingEnd;",
    "uniform float uTransverseHalf;",
    "uniform float uSigmaZ;",
    "uniform float uHeight;",
    "out vec3 vWorld;",
    "out float vDensity;",
    "out float vPhase;",
    "const float TAU = 6.283185307179586;",
    "void main() {",
    "  float worldX = mix(uIncomingStart, uIncomingEnd, aGridUv.y);",
    "  float worldZ = mix(-uTransverseHalf, uTransverseHalf, aGridUv.x);",
    "  float along = (aGridUv.y - uCenter) / 0.105;",
    "  float envelope = exp(-0.5 * along * along);",
    "  envelope *= exp(-0.5 * (worldZ * worldZ) / (uSigmaZ * uSigmaZ));",
    "  float phase = uKWorld * (worldX - uBarrierX) - TAU * uTurn;",
    "  float carrier = 0.72 + 0.28 * cos(phase);",
    "  float density = envelope * carrier;",
    "  vWorld = vec3(worldX, density * uHeight, worldZ);",
    "  vDensity = density;",
    "  vPhase = phase;",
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
    "void main() {",
    "  vUv = aUv;",
    "  vec3 world = vec3(uScreenX, mix(-uHalfHeight, uHalfHeight, aUv.y), mix(-uTransverseHalf, uTransverseHalf, aUv.x));",
    "  gl_Position = uViewProj * vec4(world, 1.0);",
    "}",
  ].join("\n");

  const SCREEN_FRAGMENT = [
    "#version 300 es",
    "precision highp float;",
    "in vec2 vUv;",
    "out vec4 outColor;",
    "void main() {",
    "  vec3 base = mix(vec3(0.022, 0.032, 0.082), vec3(0.028, 0.055, 0.115), vUv.y);",
    "  float gx = abs(fract(vUv.x * 8.0 + 0.5) - 0.5);",
    "  float gy = abs(fract(vUv.y * 8.0 + 0.5) - 0.5);",
    "  float grid = (1.0 - smoothstep(0.0, 0.035, gx)) + (1.0 - smoothstep(0.0, 0.035, gy));",
    "  vec3 color = base + vec3(0.055, 0.22, 0.30) * grid * 0.48;",
    "  float edgeX = min(vUv.x, 1.0 - vUv.x);",
    "  float edgeY = min(vUv.y, 1.0 - vUv.y);",
    "  float frame = 1.0 - smoothstep(0.004, 0.022, min(edgeX, edgeY));",
    "  color += vec3(0.16, 0.47, 0.58) * frame * 0.82;",
    "  outColor = vec4(color, 1.0);",
    "}",
  ].join("\n");

  const POINT_VERTEX = [
    "#version 300 es",
    "precision highp float;",
    "layout(location = 0) in vec3 aPosition;",
    "uniform mat4 uViewProj;",
    "uniform float uPointSize;",
    "void main() {",
    "  gl_Position = uViewProj * vec4(aPosition, 1.0);",
    "  gl_PointSize = uPointSize;",
    "}",
  ].join("\n");

  const POINT_FRAGMENT = [
    "#version 300 es",
    "precision highp float;",
    "uniform float uOpacity;",
    "out vec4 outColor;",
    "void main() {",
    "  vec2 p = gl_PointCoord * 2.0 - 1.0;",
    "  float radius = length(p);",
    "  if (radius > 1.0) discard;",
    "  float glow = pow(max(0.0, 1.0 - radius), 1.8);",
    "  outColor = vec4(vec3(1.0, 0.70, 0.34), glow * uOpacity);",
    "}",
  ].join("\n");

  const FLASH_VERTEX = [
    "#version 300 es",
    "precision highp float;",
    "layout(location = 0) in vec3 aPosition;",
    "layout(location = 1) in float aBirthMs;",
    "uniform mat4 uViewProj;",
    "uniform float uTimeMs;",
    "uniform float uLifeMs;",
    "uniform float uPointScale;",
    "out float vLife;",
    "void main() {",
    "  float age = uTimeMs - aBirthMs;",
    "  float normalizedAge = clamp(age / uLifeMs, 0.0, 1.0);",
    "  vLife = 1.0 - normalizedAge;",
    "  gl_Position = uViewProj * vec4(aPosition, 1.0);",
    "  gl_PointSize = (2.5 + 14.5 * vLife * vLife) * uPointScale;",
    "}",
  ].join("\n");

  const FLASH_FRAGMENT = [
    "#version 300 es",
    "precision highp float;",
    "in float vLife;",
    "out vec4 outColor;",
    "void main() {",
    "  vec2 p = gl_PointCoord * 2.0 - 1.0;",
    "  float radius = length(p);",
    "  if (radius > 1.0) discard;",
    "  float halo = pow(max(0.0, 1.0 - radius), 2.1);",
    "  float core = exp(-radius * radius * 7.0);",
    "  vec3 color = mix(vec3(1.0, 0.53, 0.21), vec3(1.0, 0.96, 0.80), core);",
    "  float amount = (halo * 0.58 + core * 0.74) * vLife;",
    "  outColor = vec4(color * amount, amount);",
    "}",
  ].join("\n");

  class ProbabilityScene3D {
    constructor(canvas, maxDetections = 100000) {
      this.canvas = canvas;
      this.gl = K.createContext(canvas);
      if (!this.gl) throw new Error("浏览器或显卡驱动不能创建 WebGL2 上下文");
      const gl = this.gl;
      this.floatLinear = Boolean(gl.getExtension("OES_texture_float_linear"));
      this.camera = { yaw: 0.40, pitch: 0.39, distance: 19.3, target: [0.68, 0.0, 0] };
      this.orbit = K.bindOrbit(canvas, this.camera);

      this.fieldW = 0;
      this.fieldH = 0;
      this.wavelengthNm = 550;
      this.uploadCount = 0;
      this.frameCount = 0;
      this.lastDrawMs = 0;
      this.phase = "idle";
      this.clockMs = 0;
      this.flashClockMs = 0;
      this.persistentDrawn = 0;
      this.maxDetections = maxDetections;
      this.persistentPositions = new Float32Array(maxDetections * 3);
      this.maxFlashes = 6144;
      this.flashes = [];
      this.flashScratch = new Float32Array(this.maxFlashes * 4);
      this.lastDetection = null;
      this.lastTimeline = {
        t: 0, incomingVisible: true, incomingCenter: 0.16,
        afterVisible: false, pulseCenter: -0.07, waveTurn: 0,
      };

      this.surfaceProgram = K.createProgram(gl, SURFACE_VERTEX, PROB_FRAGMENT, "概率波前");
      this.incomingProgram = K.createProgram(gl, INCOMING_VERTEX, PROB_FRAGMENT, "入射概率波包");
      this.screenProgram = K.createProgram(gl, SCREEN_VERTEX, SCREEN_FRAGMENT, "概率探测屏");
      this.pointProgram = K.createProgram(gl, POINT_VERTEX, POINT_FRAGMENT, "累计探测点");
      this.flashProgram = K.createProgram(gl, FLASH_VERTEX, FLASH_FRAGMENT, "探测闪光");
      this.solidProgram = K.createSolidProgram(gl);

      this.surfaceUniforms = K.uniformLocations(gl, this.surfaceProgram, [
        "uField", "uViewProj", "uTurn", "uPulseCenter", "uPulseWidth", "uHeight",
        "uPropMin", "uPropMax", "uTransverseHalf",
      ]);
      this.incomingUniforms = K.uniformLocations(gl, this.incomingProgram, [
        "uViewProj", "uTurn", "uCenter", "uKWorld", "uBarrierX", "uIncomingStart",
        "uIncomingEnd", "uTransverseHalf", "uSigmaZ", "uHeight",
      ]);
      this.screenUniforms = K.uniformLocations(gl, this.screenProgram, [
        "uViewProj", "uScreenX", "uTransverseHalf", "uHalfHeight",
      ]);
      this.pointUniforms = K.uniformLocations(gl, this.pointProgram, ["uViewProj", "uPointSize", "uOpacity"]);
      this.flashUniforms = K.uniformLocations(gl, this.flashProgram, [
        "uViewProj", "uTimeMs", "uLifeMs", "uPointScale",
      ]);
      this.solidUniforms = {
        viewProjection: gl.getUniformLocation(this.solidProgram, "uViewProj"),
        color: gl.getUniformLocation(this.solidProgram, "uColor"),
        rimColor: gl.getUniformLocation(this.solidProgram, "uRimColor"),
      };

      this.surfaceMesh = K.createSurfaceMesh(gl, 420, 240);
      this.incomingMesh = K.createSurfaceMesh(gl, 40, 88);
      this.screenQuad = K.createUvQuad(gl);
      this.solidGeometry = K.createSolidGeometry(gl, K.barrierBoxes());
      this.texture = K.createFieldTexture(gl, this.floatLinear);
      this.solidColor = new Float32Array([0.075, 0.085, 0.175]);
      this.solidRim = new Float32Array([0.045, 0.045, 0.14]);

      this.pointVao = gl.createVertexArray();
      this.pointBuffer = gl.createBuffer();
      gl.bindVertexArray(this.pointVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.pointBuffer);
      gl.bufferData(gl.ARRAY_BUFFER, this.persistentPositions.byteLength, gl.DYNAMIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 12, 0);
      gl.bindVertexArray(null);

      this.flashVao = gl.createVertexArray();
      this.flashBuffer = gl.createBuffer();
      gl.bindVertexArray(this.flashVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.flashBuffer);
      gl.bufferData(gl.ARRAY_BUFFER, this.flashScratch.byteLength, gl.DYNAMIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 16, 0);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 1, gl.FLOAT, false, 16, 12);
      gl.bindVertexArray(null);
      gl.bindBuffer(gl.ARRAY_BUFFER, null);
    }

    resetCamera() { this.orbit.reset(); }

    setWavelength(wavelengthNm) {
      if (Number.isFinite(wavelengthNm)) this.wavelengthNm = wavelengthNm;
    }

    setPhase(phase) {
      if (phase === "idle" && this.phase !== "idle") {
        this.clockMs = 0;
        this.clearDetections();
      }
      this.phase = phase;
    }

    resetClock() {
      this.clockMs = 0;
      this.flashClockMs = 0;
      this.clearDetections();
      this.lastTimeline = {
        t: 0, incomingVisible: true, incomingCenter: 0.16,
        afterVisible: false, pulseCenter: -0.07, waveTurn: 0,
      };
    }

    advance(deltaMs) {
      const step = Math.max(0, Math.min(deltaMs, 80));
      if (this.phase === "running") {
        this.clockMs += step;
        this.flashClockMs += step;
      } else if (this.phase === "complete" && this.flashes.length) {
        // After the final hit, keep only the short-lived flashes fading out.
        // The representative wave packet stays frozen at the completion instant.
        this.flashClockMs += step;
      }
    }

    clearDetections() {
      this.persistentDrawn = 0;
      this.flashes.length = 0;
      this.lastDetection = null;
    }

    uploadField(field, width, height) {
      K.uploadFieldTexture(this.gl, this.texture, field, width, height);
      this.fieldW = width;
      this.fieldH = height;
      this.uploadCount += 1;
    }

    pushDetections(pointsX, pointsY, start, end) {
      const gl = this.gl;
      const first = Math.max(0, Math.min(start, this.maxDetections));
      const last = Math.max(first, Math.min(end, this.maxDetections));
      if (last <= first) return;

      for (let index = first; index < last; index += 1) {
        const worldZ = (pointsX[index] / 0.03) * K.STAGE.transverseHalf;
        const worldY = (pointsY[index] - 0.5) * 2 * K.STAGE.detectorHalfHeight;
        const offset = index * 3;
        this.persistentPositions[offset] = K.STAGE.detectionPointX;
        this.persistentPositions[offset + 1] = worldY;
        this.persistentPositions[offset + 2] = worldZ;
        this.flashes.push({
          x: K.STAGE.detectionPointX,
          y: worldY,
          z: worldZ,
          birth: this.flashClockMs,
        });
      }
      if (this.flashes.length > this.maxFlashes) {
        this.flashes.splice(0, this.flashes.length - this.maxFlashes);
      }

      gl.bindBuffer(gl.ARRAY_BUFFER, this.pointBuffer);
      gl.bufferSubData(
        gl.ARRAY_BUFFER,
        first * 3 * 4,
        this.persistentPositions.subarray(first * 3, last * 3),
      );
      gl.bindBuffer(gl.ARRAY_BUFFER, null);
      this.persistentDrawn = Math.max(this.persistentDrawn, last);
      this.lastDetection = {
        index: last - 1,
        xM: pointsX[last - 1],
        y: pointsY[last - 1],
        worldZ: this.persistentPositions[(last - 1) * 3 + 2],
        worldY: this.persistentPositions[(last - 1) * 3 + 1],
      };
    }

    computeTimeline() {
      const clock = Math.max(0, this.clockMs);
      const t = clock % TIMELINE.totalMs;
      const incomingProgress = Math.min(1, t / TIMELINE.incomingMs);
      const incomingCenter = 0.16 + 0.88 * incomingProgress;
      const progress = Math.max(0, Math.min(1, (t - TIMELINE.afterStartMs) / TIMELINE.afterDurationMs));
      const afterVisible = t >= TIMELINE.afterStartMs && t <= TIMELINE.afterEndMs;
      const pulseCenter = -0.07 + 1.34 * progress;
      return {
        t,
        incomingVisible: t < TIMELINE.incomingMs,
        incomingCenter,
        afterVisible,
        pulseCenter,
        pulseWidth: TIMELINE.pulseWidth,
        waveTurn: (clock / 2600) % 1,
      };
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
      const timeline = this.computeTimeline();
      this.lastTimeline = timeline;
      const viewProjection = K.cameraViewProjection(this.camera, this.canvas.width / this.canvas.height);
      const visualWavelength = K.BENCH.visualWavelengthAt550Nm * this.wavelengthNm / K.BENCH.referenceWavelengthNm;

      gl.viewport(0, 0, this.canvas.width, this.canvas.height);
      gl.clearColor(0.022, 0.026, 0.065, 1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LEQUAL);
      gl.disable(gl.CULL_FACE);
      gl.disable(gl.BLEND);
      gl.depthMask(true);

      if (timeline.incomingVisible) this.drawIncoming(viewProjection, timeline, visualWavelength);
      if (this.fieldW && timeline.afterVisible) this.drawSurface(viewProjection, timeline);
      K.drawSolids(gl, this.solidProgram, this.solidUniforms, this.solidGeometry, viewProjection, this.solidColor, this.solidRim);
      this.drawScreen(viewProjection);
      this.drawDetectedPoints(viewProjection);

      this.frameCount += 1;
      this.lastDrawMs = performance.now() - start;
    }

    drawIncoming(viewProjection, timeline, visualWavelength) {
      const gl = this.gl;
      gl.useProgram(this.incomingProgram);
      gl.uniformMatrix4fv(this.incomingUniforms.uViewProj, false, viewProjection);
      gl.uniform1f(this.incomingUniforms.uTurn, timeline.waveTurn);
      gl.uniform1f(this.incomingUniforms.uCenter, timeline.incomingCenter);
      gl.uniform1f(this.incomingUniforms.uKWorld, K.TAU / (visualWavelength * 0.7));
      gl.uniform1f(this.incomingUniforms.uBarrierX, K.STAGE.barrierX);
      gl.uniform1f(this.incomingUniforms.uIncomingStart, K.STAGE.incomingStart);
      gl.uniform1f(this.incomingUniforms.uIncomingEnd, K.STAGE.incomingEnd);
      gl.uniform1f(this.incomingUniforms.uTransverseHalf, K.STAGE.transverseHalf);
      gl.uniform1f(this.incomingUniforms.uSigmaZ, 1.14);
      gl.uniform1f(this.incomingUniforms.uHeight, 1.42);
      gl.bindVertexArray(this.incomingMesh.vao);
      gl.drawElements(gl.TRIANGLES, this.incomingMesh.indexCount, gl.UNSIGNED_INT, 0);
      gl.bindVertexArray(null);
    }

    drawSurface(viewProjection, timeline) {
      const gl = this.gl;
      gl.useProgram(this.surfaceProgram);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.texture);
      gl.uniform1i(this.surfaceUniforms.uField, 0);
      gl.uniformMatrix4fv(this.surfaceUniforms.uViewProj, false, viewProjection);
      gl.uniform1f(this.surfaceUniforms.uTurn, timeline.waveTurn);
      gl.uniform1f(this.surfaceUniforms.uPulseCenter, timeline.pulseCenter);
      gl.uniform1f(this.surfaceUniforms.uPulseWidth, timeline.pulseWidth);
      gl.uniform1f(this.surfaceUniforms.uHeight, K.STAGE.probabilityHeight);
      gl.uniform1f(this.surfaceUniforms.uPropMin, K.STAGE.propagationMin);
      gl.uniform1f(this.surfaceUniforms.uPropMax, K.STAGE.propagationMax);
      gl.uniform1f(this.surfaceUniforms.uTransverseHalf, K.STAGE.transverseHalf);
      gl.bindVertexArray(this.surfaceMesh.vao);
      gl.drawElements(gl.TRIANGLES, this.surfaceMesh.indexCount, gl.UNSIGNED_INT, 0);
      gl.bindVertexArray(null);
      gl.bindTexture(gl.TEXTURE_2D, null);
    }

    drawScreen(viewProjection) {
      const gl = this.gl;
      gl.useProgram(this.screenProgram);
      gl.uniformMatrix4fv(this.screenUniforms.uViewProj, false, viewProjection);
      gl.uniform1f(this.screenUniforms.uScreenX, K.STAGE.screenSurfaceX);
      gl.uniform1f(this.screenUniforms.uTransverseHalf, K.STAGE.transverseHalf);
      gl.uniform1f(this.screenUniforms.uHalfHeight, K.STAGE.screenHalfHeight);
      gl.bindVertexArray(this.screenQuad.vao);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      gl.bindVertexArray(null);
    }

    drawDetectedPoints(viewProjection) {
      const gl = this.gl;
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      const count = this.persistentDrawn;
      const active = [];
      const life = TIMELINE.flashLifeMs;
      for (const flash of this.flashes) {
        const age = this.flashClockMs - flash.birth;
        if (age >= 0 && age <= life) active.push(flash);
      }
      this.flashes = active;
      if (!count && !active.length) return;

      gl.enable(gl.BLEND);
      gl.depthMask(false);

      if (count > 0) {
        // Ordinary alpha blending lets dense cumulative dots saturate at the
        // same warm gold as the original detector instead of clipping to white.
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        let size = 4.6;
        let opacity = 0.94;
        if (count >= 10000) { size = 1.9; opacity = 0.60; }
        else if (count >= 1000) { size = 2.9; opacity = 0.78; }
        gl.useProgram(this.pointProgram);
        gl.uniformMatrix4fv(this.pointUniforms.uViewProj, false, viewProjection);
        gl.uniform1f(this.pointUniforms.uPointSize, size * dpr);
        gl.uniform1f(this.pointUniforms.uOpacity, opacity);
        gl.bindVertexArray(this.pointVao);
        gl.drawArrays(gl.POINTS, 0, count);
        gl.bindVertexArray(null);
      }

      if (active.length) {
        // Short-lived flashes are additive sparks on top of the accumulated dots.
        gl.blendFunc(gl.ONE, gl.ONE);
        let cursor = 0;
        for (const flash of active) {
          const offset = cursor * 4;
          this.flashScratch[offset] = flash.x;
          this.flashScratch[offset + 1] = flash.y;
          this.flashScratch[offset + 2] = flash.z;
          this.flashScratch[offset + 3] = flash.birth;
          cursor += 1;
        }
        gl.bindBuffer(gl.ARRAY_BUFFER, this.flashBuffer);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.flashScratch.subarray(0, cursor * 4));
        gl.bindBuffer(gl.ARRAY_BUFFER, null);
        gl.useProgram(this.flashProgram);
        gl.uniformMatrix4fv(this.flashUniforms.uViewProj, false, viewProjection);
        gl.uniform1f(this.flashUniforms.uTimeMs, this.flashClockMs);
        gl.uniform1f(this.flashUniforms.uLifeMs, life);
        gl.uniform1f(this.flashUniforms.uPointScale, dpr);
        gl.bindVertexArray(this.flashVao);
        gl.drawArrays(gl.POINTS, 0, active.length);
        gl.bindVertexArray(null);
      }

      gl.depthMask(true);
      gl.disable(gl.BLEND);
    }

    diagnostics() {
      return {
        available: true,
        wavelengthNm: this.wavelengthNm,
        fieldW: this.fieldW,
        fieldH: this.fieldH,
        uploadCount: this.uploadCount,
        frameCount: this.frameCount,
        lastDrawMs: this.lastDrawMs,
        resolution: [this.canvas.width, this.canvas.height],
        phase: this.phase,
        clockMs: this.clockMs,
        flashClockMs: this.flashClockMs,
        timeline: this.lastTimeline,
        persistentCount: this.persistentDrawn,
        activeFlashes: this.flashes.length,
        lastDetection: this.lastDetection,
      };
    }
  }

  ProbabilityScene3D.TIMELINE = TIMELINE;
  global.ProbabilityScene3D = ProbabilityScene3D;
})(window);
