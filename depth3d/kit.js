"use strict";

/*
 * Shared constants and small WebGL2 helpers for the two added side-view scenes.
 * Everything is local and dependency-free so the original offline workflow stays intact.
 */
(function (global) {
  const TAU = 2 * Math.PI;

  const BENCH = Object.freeze({
    visualWavelengthAt550Nm: 0.26,
    referenceWavelengthNm: 550,
    slitWidth: 1.0,
    slitSeparation: 5.0,
    propagationLength: 16.0,
    transverseHalfSpan: 6.0,
    sourceCount: 200,
  });

  const WORLD_SCALE = 0.7;
  const STAGE = Object.freeze({
    barrierX: -4.8,
    screenX: 6.4,
    incomingStart: -7.25,
    incomingEnd: -4.86,
    propagationMin: -4.74,
    propagationMax: 6.4,
    transverseHalf: BENCH.transverseHalfSpan * WORLD_SCALE,
    opticalHeight: 0.8,
    incomingOpticalHeight: 0.31,
    probabilityHeight: 1.28,
    screenHalfHeight: 2.08,
    detectorHalfHeight: 1.92,
    screenSurfaceX: 6.5,
    detectionPointX: 6.58,
    waveletOverlayY: 0.98,
  });

  const QUALITY = Object.freeze({
    preview: Object.freeze({ id: "preview", label: "快速预览", fieldW: 320, fieldH: 160 }),
    final: Object.freeze({ id: "final", label: "精细", fieldW: 800, fieldH: 400 }),
  });

  function perspective(fov, aspect, near, far) {
    const f = 1 / Math.tan(fov / 2);
    const nf = 1 / (near - far);
    return new Float32Array([
      f / aspect, 0, 0, 0,
      0, f, 0, 0,
      0, 0, (far + near) * nf, -1,
      0, 0, 2 * far * near * nf, 0,
    ]);
  }

  function lookAt(eye, target, up) {
    let zx = eye[0] - target[0];
    let zy = eye[1] - target[1];
    let zz = eye[2] - target[2];
    const zLength = Math.hypot(zx, zy, zz) || 1;
    zx /= zLength; zy /= zLength; zz /= zLength;

    let xx = up[1] * zz - up[2] * zy;
    let xy = up[2] * zx - up[0] * zz;
    let xz = up[0] * zy - up[1] * zx;
    const xLength = Math.hypot(xx, xy, xz) || 1;
    xx /= xLength; xy /= xLength; xz /= xLength;

    const yx = zy * xz - zz * xy;
    const yy = zz * xx - zx * xz;
    const yz = zx * xy - zy * xx;

    return new Float32Array([
      xx, yx, zx, 0,
      xy, yy, zy, 0,
      xz, yz, zz, 0,
      -(xx * eye[0] + xy * eye[1] + xz * eye[2]),
      -(yx * eye[0] + yy * eye[1] + yz * eye[2]),
      -(zx * eye[0] + zy * eye[1] + zz * eye[2]),
      1,
    ]);
  }

  function multiply(a, b) {
    const out = new Float32Array(16);
    for (let column = 0; column < 4; column += 1) {
      for (let row = 0; row < 4; row += 1) {
        out[column * 4 + row] =
          a[row] * b[column * 4] +
          a[4 + row] * b[column * 4 + 1] +
          a[8 + row] * b[column * 4 + 2] +
          a[12 + row] * b[column * 4 + 3];
      }
    }
    return out;
  }

  function cameraEye(camera) {
    const cosPitch = Math.cos(camera.pitch);
    return [
      camera.target[0] + camera.distance * Math.sin(camera.yaw) * cosPitch,
      camera.target[1] + camera.distance * Math.sin(camera.pitch),
      camera.target[2] + camera.distance * Math.cos(camera.yaw) * cosPitch,
    ];
  }

  function cameraViewProjection(camera, aspect) {
    const projection = perspective(38 * Math.PI / 180, aspect, 0.1, 90);
    const view = lookAt(cameraEye(camera), camera.target, [0, 1, 0]);
    return multiply(projection, view);
  }

  function bindOrbit(canvas, camera) {
    const home = { yaw: camera.yaw, pitch: camera.pitch, distance: camera.distance, target: [...camera.target] };
    let drag = null;
    canvas.addEventListener("pointerdown", (event) => {
      if (event.button !== 0) return;
      drag = { id: event.pointerId, x: event.clientX, y: event.clientY };
      try { canvas.setPointerCapture(event.pointerId); } catch (error) { /* optional */ }
      canvas.classList.add("is-dragging");
    });
    canvas.addEventListener("pointermove", (event) => {
      if (!drag || drag.id !== event.pointerId) return;
      const dx = event.clientX - drag.x;
      const dy = event.clientY - drag.y;
      drag.x = event.clientX;
      drag.y = event.clientY;
      camera.yaw -= dx * 0.005;
      camera.pitch = Math.max(0.1, Math.min(1.25, camera.pitch + dy * 0.004));
    });
    const finish = (event) => {
      if (!drag || drag.id !== event.pointerId) return;
      drag = null;
      canvas.classList.remove("is-dragging");
    };
    canvas.addEventListener("pointerup", finish);
    canvas.addEventListener("pointercancel", finish);
    canvas.addEventListener("wheel", (event) => {
      event.preventDefault();
      camera.distance = Math.max(10.5, Math.min(32, camera.distance * Math.exp(event.deltaY * 0.001)));
    }, { passive: false });
    return {
      reset() {
        camera.yaw = home.yaw;
        camera.pitch = home.pitch;
        camera.distance = home.distance;
        camera.target = [...home.target];
      },
    };
  }

  function createContext(canvas) {
    return canvas.getContext("webgl2", {
      alpha: false,
      antialias: true,
      depth: true,
      stencil: false,
      powerPreference: "high-performance",
      preserveDrawingBuffer: false,
    });
  }

  function compileShader(gl, type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const info = gl.getShaderInfoLog(shader);
      gl.deleteShader(shader);
      throw new Error(`三维着色器编译失败：${info}`);
    }
    return shader;
  }

  function createProgram(gl, vertexSource, fragmentSource, label) {
    const vertex = compileShader(gl, gl.VERTEX_SHADER, vertexSource);
    const fragment = compileShader(gl, gl.FRAGMENT_SHADER, fragmentSource);
    const program = gl.createProgram();
    gl.attachShader(program, vertex);
    gl.attachShader(program, fragment);
    gl.linkProgram(program);
    gl.deleteShader(vertex);
    gl.deleteShader(fragment);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const info = gl.getProgramInfoLog(program);
      gl.deleteProgram(program);
      throw new Error(`三维着色器链接失败${label ? `（${label}）` : ""}：${info}`);
    }
    return program;
  }

  function uniformLocations(gl, program, names) {
    const result = {};
    for (const name of names) result[name] = gl.getUniformLocation(program, name);
    return result;
  }

  function createSurfaceMesh(gl, columns, rows) {
    const vertices = new Float32Array(columns * rows * 4);
    let pointer = 0;
    for (let row = 0; row < rows; row += 1) {
      for (let column = 0; column < columns; column += 1) {
        // Attribute 0 samples the RG32F field texture at texel-safe positions
        // independent of whether the preview or final texture is uploaded.
        vertices[pointer] = (column + 0.5) / columns;
        vertices[pointer + 1] = (row + 0.5) / rows;
        vertices[pointer + 2] = column / (columns - 1);
        vertices[pointer + 3] = row / (rows - 1);
        pointer += 4;
      }
    }

    const triangles = (columns - 1) * (rows - 1) * 2;
    const indices = new Uint32Array(triangles * 3);
    let cursor = 0;
    for (let row = 0; row < rows - 1; row += 1) {
      for (let column = 0; column < columns - 1; column += 1) {
        const topLeft = row * columns + column;
        const topRight = topLeft + 1;
        const bottomLeft = topLeft + columns;
        const bottomRight = bottomLeft + 1;
        indices[cursor] = topLeft;
        indices[cursor + 1] = topRight;
        indices[cursor + 2] = bottomLeft;
        indices[cursor + 3] = topRight;
        indices[cursor + 4] = bottomRight;
        indices[cursor + 5] = bottomLeft;
        cursor += 6;
      }
    }

    const vao = gl.createVertexArray();
    const vertexBuffer = gl.createBuffer();
    const indexBuffer = gl.createBuffer();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, vertexBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 16, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 16, 8);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    return { vao, vertexBuffer, indexBuffer, indexCount: indices.length, vertexCount: columns * rows, triangles };
  }

  function createUvQuad(gl) {
    const vao = gl.createVertexArray();
    const buffer = gl.createBuffer();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    return { vao, buffer };
  }

  function createFieldTexture(gl, floatLinear) {
    const filter = floatLinear ? gl.LINEAR : gl.NEAREST;
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindTexture(gl.TEXTURE_2D, null);
    return texture;
  }

  function uploadFieldTexture(gl, texture, field, width, height) {
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG32F, width, height, 0, gl.RG, gl.FLOAT, field);
    const error = gl.getError();
    gl.bindTexture(gl.TEXTURE_2D, null);
    if (error !== gl.NO_ERROR) throw new Error(`上传波场纹理失败（WebGL ${error}）`);
  }

  function createPatternTexture(gl) {
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));
    gl.bindTexture(gl.TEXTURE_2D, null);
    return texture;
  }

  function uploadPatternTexture(gl, texture, intensities) {
    const data = new Uint8Array(intensities.length * 4);
    for (let index = 0; index < intensities.length; index += 1) {
      const value = Math.max(0, Math.min(1, intensities[index]));
      const byte = Math.round(value * 255);
      const offset = index * 4;
      data[offset] = byte;
      data[offset + 1] = byte;
      data[offset + 2] = byte;
      data[offset + 3] = 255;
    }
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, intensities.length, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
    const error = gl.getError();
    gl.bindTexture(gl.TEXTURE_2D, null);
    if (error !== gl.NO_ERROR) throw new Error(`上传探测屏条纹失败（WebGL ${error}）`);
  }

  function barrierBoxes() {
    const center = BENCH.slitSeparation * 0.5 * WORLD_SCALE;
    const halfWidth = BENCH.slitWidth * 0.5 * WORLD_SCALE;
    const outer = STAGE.transverseHalf;
    const thickness = 0.09;
    // Shorter illustrative baffles keep the incoming packet visible while
    // still showing the two open slits and the opaque material between them.
    const yMin = -1.28;
    const yMax = 1.24;
    const spans = [
      [-outer, -(center + halfWidth)],
      [-(center - halfWidth), center - halfWidth],
      [center + halfWidth, outer],
    ];
    return spans.map(([zMin, zMax]) => ({
      min: [STAGE.barrierX - thickness, yMin, zMin],
      max: [STAGE.barrierX + thickness, yMax, zMax],
    }));
  }

  function createSolidGeometry(gl, boxes) {
    const values = [];
    function pushFace(corners, normal) {
      const order = [0, 1, 2, 0, 2, 3];
      for (const index of order) {
        const point = corners[index];
        values.push(point[0], point[1], point[2], normal[0], normal[1], normal[2]);
      }
    }
    for (const { min, max } of boxes) {
      const [x0, y0, z0] = min;
      const [x1, y1, z1] = max;
      pushFace([[x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [x1, y1, z0]], [1, 0, 0]);
      pushFace([[x0, y0, z1], [x0, y0, z0], [x0, y1, z0], [x0, y1, z1]], [-1, 0, 0]);
      pushFace([[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]], [0, 1, 0]);
      pushFace([[x0, y0, z1], [x1, y0, z1], [x1, y0, z0], [x0, y0, z0]], [0, -1, 0]);
      pushFace([[x1, y0, z1], [x0, y0, z1], [x0, y1, z1], [x1, y1, z1]], [0, 0, 1]);
      pushFace([[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0]], [0, 0, -1]);
    }
    const data = new Float32Array(values);
    const vao = gl.createVertexArray();
    const buffer = gl.createBuffer();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    return { vao, buffer, vertexCount: data.length / 6 };
  }

  const SOLID_VERTEX = [
    "#version 300 es",
    "precision highp float;",
    "layout(location = 0) in vec3 aPosition;",
    "layout(location = 1) in vec3 aNormal;",
    "uniform mat4 uViewProj;",
    "out vec3 vNormal;",
    "void main() {",
    "  vNormal = aNormal;",
    "  gl_Position = uViewProj * vec4(aPosition, 1.0);",
    "}",
  ].join("\n");

  function createSolidProgram(gl) {
    const fragment = [
      "#version 300 es",
      "precision highp float;",
      "in vec3 vNormal;",
      "uniform vec3 uColor;",
      "uniform vec3 uRimColor;",
      "out vec4 outColor;",
      "void main() {",
      "  vec3 normal = normalize(vNormal);",
      "  vec3 lightDirection = normalize(vec3(-0.35, 0.86, 0.42));",
      "  float diffuse = abs(dot(normal, lightDirection));",
      "  float rim = pow(1.0 - abs(normal.z), 2.0);",
      "  vec3 color = uColor * (0.46 + 0.72 * diffuse) + uRimColor * rim;",
      "  outColor = vec4(color, 1.0);",
      "}",
    ].join("\n");
    return createProgram(gl, SOLID_VERTEX, fragment, "solid");
  }

  function drawSolids(gl, program, uniforms, geometry, viewProjection, color, rimColor) {
    gl.useProgram(program);
    gl.uniformMatrix4fv(uniforms.viewProjection, false, viewProjection);
    gl.uniform3fv(uniforms.color, color);
    gl.uniform3fv(uniforms.rimColor, rimColor);
    gl.bindVertexArray(geometry.vao);
    gl.drawArrays(gl.TRIANGLES, 0, geometry.vertexCount);
    gl.bindVertexArray(null);
  }

  const DEG2RAD = Math.PI / 180;

  global.Depth3DKit = Object.freeze({
    TAU, BENCH, STAGE, QUALITY, DEG2RAD,
    perspective, lookAt, multiply, cameraEye, cameraViewProjection, bindOrbit,
    createContext, createProgram, uniformLocations,
    createSurfaceMesh, createUvQuad,
    createFieldTexture, uploadFieldTexture,
    createPatternTexture, uploadPatternTexture,
    barrierBoxes, createSolidGeometry, createSolidProgram, drawSolids,
  });
})(window);
