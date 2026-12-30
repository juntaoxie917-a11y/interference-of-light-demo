"use strict";

/*
 * Worker entry for the added 3D layer.
 *
 * The function below is deliberately self-contained. The page serialises it
 * with Function.prototype.toString() and starts it from a local Blob URL. That
 * keeps the original "double-click index.html and work offline" behaviour and
 * avoids file:// restrictions on fetching a separate worker script.
 */
(function (global) {
  function doubleSlitDepthWorkerMain() {
    "use strict";

    const TAU = 2 * Math.PI;
    const BENCH = Object.freeze({
      visualWavelengthAt550Nm: 0.26,
      referenceWavelengthNm: 550,
      slitWidth: 1.0,
      slitSeparation: 5.0,
      propagationLength: 16.0,
      transverseHalfSpan: 6.0,
    });

    function computeOpticalRows(parameters) {
      const {
        fieldW, fieldH, sourceCount, wavelengthNm, rowStart, rowEnd,
      } = parameters;
      const valid = Number.isFinite(wavelengthNm) && wavelengthNm >= 400 && wavelengthNm <= 700 &&
        [fieldW, fieldH, sourceCount, rowStart, rowEnd].every(Number.isInteger) &&
        fieldW >= 32 && fieldH >= 16 && sourceCount >= 2 && sourceCount % 2 === 0 &&
        rowStart >= 0 && rowEnd <= fieldH && rowStart < rowEnd;
      if (!valid) throw new RangeError("无效的三维波场计算参数");

      const start = performance.now();
      const rowCount = rowEnd - rowStart;
      const visualWavelength = BENCH.visualWavelengthAt550Nm * wavelengthNm / BENCH.referenceWavelengthNm;
      const k = TAU / visualWavelength;
      const sourcesPerSlit = sourceCount / 2;
      const sourceStep = BENCH.slitWidth / sourcesPerSlit;
      const sourceX = new Float64Array(sourceCount);
      for (let slit = 0; slit < 2; slit += 1) {
        const slitCenter = (slit - 0.5) * BENCH.slitSeparation;
        for (let source = 0; source < sourcesPerSlit; source += 1) {
          sourceX[slit * sourcesPerSlit + source] =
            slitCenter + (source + 0.5) * sourceStep - BENCH.slitWidth / 2;
        }
      }

      // Each texel stores normalised Re(E), Im(E) in a two-channel float texture.
      // Rows are independent so a pool of workers can compute them in parallel.
      const field = new Float32Array(fieldW * rowCount * 2);
      const xStep = (2 * BENCH.transverseHalfSpan) / (fieldW - 1);
      const zStep = BENCH.propagationLength / fieldH;
      let sourceComputations = 0;

      for (let row = rowStart; row < rowEnd; row += 1) {
        const z = (row + 0.5) * zStep;
        const rowOffset = (row - rowStart) * fieldW * 2;
        let rowPeak = 0;

        for (let column = 0; column < fieldW; column += 1) {
          const x = -BENCH.transverseHalfSpan + column * xStep;
          let real = 0;
          let imaginary = 0;
          for (let source = 0; source < sourceCount; source += 1) {
            const dx = x - sourceX[source];
            const radius = Math.sqrt(dx * dx + z * z);
            const phase = k * radius;
            const amplitude = 1 / Math.sqrt(radius);
            real += amplitude * Math.cos(phase);
            imaginary += amplitude * Math.sin(phase);
            sourceComputations += 1;
          }
          const offset = rowOffset + column * 2;
          field[offset] = real;
          field[offset + 1] = imaginary;
          const magnitude = Math.hypot(real, imaginary);
          if (magnitude > rowPeak) rowPeak = magnitude;
        }

        // Visual normalisation per propagation slice makes weak far-field
        // interference visible while preserving relative strength inside a slice.
        const inversePeak = rowPeak > 1e-12 ? 1 / rowPeak : 0;
        for (let column = 0; column < fieldW; column += 1) {
          const offset = rowOffset + column * 2;
          field[offset] *= inversePeak;
          field[offset + 1] *= inversePeak;
        }
      }

      return {
        field,
        rowStart,
        rowEnd,
        computeMs: performance.now() - start,
        sourceComputations,
        visualWavelength,
      };
    }

    self.onmessage = (event) => {
      const { id, kind, parameters } = event.data || {};
      try {
        if (kind !== "optical-rows") throw new RangeError("未知的三维波场任务");
        const result = computeOpticalRows(parameters);
        self.postMessage({ id, ok: true, ...result }, [result.field.buffer]);
      } catch (error) {
        self.postMessage({ id, ok: false, error: String(error && error.stack || error) });
      }
    };
  }

  global.DoubleSlitDepthWorkerMain = doubleSlitDepthWorkerMain;
})(typeof self !== "undefined" ? self : globalThis);

const createWaveFieldWorkerPool = function (size, sourceCount) {
  const slots = Array.from({ length: size }, () => ({ worker: null, pending: null }));
  const factory = window.DoubleSlitDepthWorkerMain;
  if (typeof factory !== "function") throw new Error("三维波场 Worker 入口未加载");
  const source = `(${factory.toString()})();`;
  const blobUrl = URL.createObjectURL(new Blob([source], { type: "text/javascript" }));
  let requestId = 1;

  function ensureWorker(slot) {
    if (slot.worker) return slot.worker;
    const worker = new Worker(blobUrl);
    slot.worker = worker;
    worker.addEventListener("message", (event) => {
      const message = event.data || {};
      const pending = slot.pending;
      if (!pending || pending.id !== message.id) return;
      slot.pending = null;
      if (message.ok) pending.resolve(message);
      else pending.reject(new Error(message.error || "三维波场计算失败"));
    });
    worker.addEventListener("error", (event) => {
      const pending = slot.pending;
      slot.pending = null;
      if (pending) pending.reject(new Error(event.message || "三维波场 Worker 发生错误"));
      slot.worker = null;
      worker.terminate();
    });
    return worker;
  }

  function requestRows(slotIndex, parameters) {
    return new Promise((resolve, reject) => {
      try {
        const slot = slots[slotIndex];
        const worker = ensureWorker(slot);
        const id = requestId++;
        slot.pending = { id, resolve, reject };
        worker.postMessage({ id, kind: "optical-rows", parameters });
      } catch (error) {
        reject(error);
      }
    });
  }

  async function computeField(profile, wavelengthNm) {
    const start = performance.now();
    const active = Math.min(size, profile.fieldH);
    const baseRows = Math.floor(profile.fieldH / active);
    const extra = profile.fieldH % active;
    const tasks = [];
    let rowStart = 0;
    for (let slot = 0; slot < active; slot += 1) {
      const rows = baseRows + (slot < extra ? 1 : 0);
      const rowEnd = rowStart + rows;
      tasks.push(requestRows(slot, {
        fieldW: profile.fieldW,
        fieldH: profile.fieldH,
        sourceCount,
        wavelengthNm,
        rowStart,
        rowEnd,
      }));
      rowStart = rowEnd;
    }
    const parts = await Promise.all(tasks);
    const field = new Float32Array(profile.fieldW * profile.fieldH * 2);
    for (const part of parts) {
      field.set(part.field, part.rowStart * profile.fieldW * 2);
    }
    return {
      field,
      quality: profile.id,
      fieldW: profile.fieldW,
      fieldH: profile.fieldH,
      wavelengthNm,
      workerCount: active,
      wallMs: performance.now() - start,
      maxWorkerMs: Math.max(...parts.map((part) => part.computeMs)),
      sumWorkerMs: parts.reduce((sum, part) => sum + part.computeMs, 0),
      sourceComputations: parts.reduce((sum, part) => sum + part.sourceComputations, 0),
    };
  }

  return {
    computeField,
    dispose() {
      for (const slot of slots) {
        if (slot.worker) slot.worker.terminate();
        slot.worker = null;
      }
      URL.revokeObjectURL(blobUrl);
    },
  };
};
