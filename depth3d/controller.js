"use strict";

// Synchronizes the 3D scenes with experiment state and schedules wave-field updates.
(function () {
  const K = window.Depth3DKit;
  if (!K) {
    console.error("三维演示初始化失败：缺少 Depth3DKit。");
    return;
  }

  const numberFormat = new Intl.NumberFormat("zh-CN");
  const opticalCanvas = document.querySelector("#optical-3d-canvas");
  const probabilityCanvas = document.querySelector("#probability-3d-canvas");
  const opticalStatus = document.querySelector("#optical-3d-status");
  const probabilityStatus = document.querySelector("#probability-3d-status");
  const detectedCountLabel = document.querySelector("#depth-detected-count");
  const targetCountLabel = document.querySelector("#depth-target-count");
  const depthProgress = document.querySelector("#depth-progress");
  const errors = [];

  let optical = null;
  let probability = null;
  let opticalDrawEnabled = false;
  let probabilityDrawEnabled = false;
  let opticalVisible = true;
  let probabilityVisible = true;
  let disposed = false;
  let tickHandle = 0;
  let previousTickTime = null;

  let currentWavelengthNm = null;
  let experimentPhase = "idle";
  let wavePlaying = false;
  let waveCycle = 0;
  let probePositionMm = 0;
  let targetCount = 10000;

  const maxDetections = Math.max(
    100000,
    ...Array.from(document.querySelectorAll("#target-count option"), (option) => Number(option.value) || 0),
  );

  if (opticalCanvas && window.OpticalScene3D) {
    try {
      optical = new window.OpticalScene3D(opticalCanvas);
      opticalDrawEnabled = true;
    } catch (error) {
      errors.push(String(error && error.message || error));
      disableScene("optical", error);
    }
  }
  if (probabilityCanvas && window.ProbabilityScene3D) {
    try {
      probability = new window.ProbabilityScene3D(probabilityCanvas, maxDetections);
      probabilityDrawEnabled = true;
    } catch (error) {
      errors.push(String(error && error.message || error));
      disableScene("probability", error);
    }
  }

  document.querySelectorAll(".depth-reset-button").forEach((button) => {
    button.addEventListener("click", () => {
      const scene = button.dataset.depthScene;
      if (scene === "optical" && optical) optical.resetCamera();
      if (scene === "probability" && probability) probability.resetCamera();
    });
  });

  const getExpandedScene = bindDisplayExpansion();

  if (typeof IntersectionObserver === "function") {
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.target === opticalCanvas) opticalVisible = entry.isIntersecting;
        if (entry.target === probabilityCanvas) probabilityVisible = entry.isIntersecting;
      }
    }, { rootMargin: "80px" });
    if (opticalCanvas) observer.observe(opticalCanvas);
    if (probabilityCanvas) observer.observe(probabilityCanvas);
  }

  /* -------------------------- off-main-thread field -------------------------- */

  const hardwareThreads = navigator.hardwareConcurrency || 4;
  const workerCount = Math.min(16, Math.max(1, hardwareThreads - 1));
  let workerPool = null;
  let fieldDisplayedWavelength = null;
  let fieldDisplayedQuality = null;
  let fieldLastStats = null;
  let opticalDesired = null;
  let opticalBusy = false;
  let opticalRefineTimer = 0;
  let probabilityPhase = "idle";

  function setOpticalStatus(text, stateName) {
    if (!opticalStatus) return;
    opticalStatus.textContent = text;
    opticalStatus.dataset.state = stateName || "";
  }

  function setProbabilityStatus(text, stateName) {
    if (!probabilityStatus) return;
    probabilityStatus.textContent = text;
    probabilityStatus.dataset.state = stateName || "";
  }

  function updateProbabilityStatus() {
    const labels = {
      idle: ["待开始 · 代表性电子波包", "idle"],
      running: ["电子物质波演化中", "running"],
      paused: ["已暂停", "paused"],
      complete: ["已完成 · 落点保持同步", "complete"],
    };
    const [text, stateName] = labels[experimentPhase] || labels.idle;
    setProbabilityStatus(text, stateName);
  }

  function setWavelength(wavelengthNm, opticalPattern) {
    if (!Number.isFinite(wavelengthNm)) return;
    if (optical && opticalPattern) {
      try {
        optical.setPattern(opticalPattern);
      } catch (error) {
        errors.push(String(error && error.message || error));
      }
    }
    if (wavelengthNm === currentWavelengthNm) {
      if (optical) optical.setWavelength(wavelengthNm);
      if (probability) probability.setWavelength(wavelengthNm);
      return;
    }
    currentWavelengthNm = wavelengthNm;
    if (optical) optical.setWavelength(wavelengthNm);
    if (probability) probability.setWavelength(wavelengthNm);
    if (!optical && !probability) return;

    clearTimeout(opticalRefineTimer);
    const firstField = fieldDisplayedWavelength === null;
    opticalDesired = {
      wavelengthNm,
      quality: firstField ? "final" : "preview",
    };
    pumpOpticalField();
    if (!firstField) {
      opticalRefineTimer = window.setTimeout(() => {
        opticalDesired = { wavelengthNm: currentWavelengthNm, quality: "final" };
        pumpOpticalField();
      }, 180);
    }
  }

  async function pumpOpticalField() {
    if (opticalBusy || disposed || !opticalDesired || (!optical && !probability)) return;
    const target = opticalDesired;
    if (fieldDisplayedWavelength === target.wavelengthNm) {
      if (fieldDisplayedQuality === "final" || target.quality === "preview") return;
    }

    opticalBusy = true;
    const job = { ...target };
    const profile = K.QUALITY[job.quality];
    setOpticalStatus(`计算中 · ${profile.label} ${job.wavelengthNm} nm`, "loading");

    try {
      if (!workerPool) workerPool = createWaveFieldWorkerPool(workerCount, K.BENCH.sourceCount);
      const result = await workerPool.computeField(profile, job.wavelengthNm);
      if (disposed) return;
      if (job.wavelengthNm === currentWavelengthNm) {
        const uploadStart = performance.now();
        if (optical) {
          optical.uploadField(result.field, result.fieldW, result.fieldH);
          optical.setWavelength(job.wavelengthNm);
        }
        if (probability) {
          probability.uploadField(result.field, result.fieldW, result.fieldH);
          probability.setWavelength(job.wavelengthNm);
        }
        const uploadMs = performance.now() - uploadStart;
        fieldDisplayedWavelength = job.wavelengthNm;
        fieldDisplayedQuality = job.quality;
        fieldLastStats = {
          wavelengthNm: job.wavelengthNm,
          quality: job.quality,
          fieldW: result.fieldW,
          fieldH: result.fieldH,
          workerCount: result.workerCount,
          wallMs: result.wallMs,
          maxWorkerMs: result.maxWorkerMs,
          sumWorkerMs: result.sumWorkerMs,
          uploadMs,
          sourceComputations: result.sourceComputations,
          completedAt: performance.now(),
        };
        setOpticalStatus(`${profile.label} · ${job.wavelengthNm} nm`, "ready");
      }
    } catch (error) {
      errors.push(String(error && error.stack || error));
      console.error("三维波场更新失败：", error);
      setOpticalStatus("三维波场更新失败，原有实验仍可使用", "error");
    } finally {
      opticalBusy = false;
    }

    if (!disposed && opticalDesired) {
      const desired = opticalDesired;
      const alreadyDone = desired.wavelengthNm === fieldDisplayedWavelength &&
        (fieldDisplayedQuality === "final" || desired.quality === "preview");
      if (!alreadyDone) pumpOpticalField();
    }
  }

  /* --------------------------------- state API -------------------------------- */

  function setPhase(phase) {
    if (!["idle", "running", "paused", "complete"].includes(phase)) return;
    const previous = experimentPhase;
    experimentPhase = phase;
    if (probability) {
      probability.setPhase(phase);
      if (phase === "idle" && previous !== "idle") probability.resetClock();
    }
    probabilityPhase = phase;
    updateProbabilityStatus();
  }

  function clearProbability() {
    if (probability) probability.resetClock();
    if (probabilityPhase === "idle") updateProbabilityStatus();
  }

  function setProgress(count, target) {
    const safeCount = Math.max(0, Number(count) || 0);
    if (Number.isFinite(Number(target)) && Number(target) > 0) targetCount = Number(target);
    if (probability && safeCount < probability.persistentDrawn) probability.clearDetections();
    if (detectedCountLabel) detectedCountLabel.textContent = numberFormat.format(safeCount);
    if (targetCountLabel) targetCountLabel.textContent = numberFormat.format(targetCount);
    if (depthProgress) {
      depthProgress.max = targetCount;
      depthProgress.value = Math.min(safeCount, targetCount);
    }
  }

  function pushDetections(pointsX, pointsY, start, end) {
    if (!probability || !probabilityDrawEnabled || end <= start) return;
    try {
      probability.pushDetections(pointsX, pointsY, start, end);
    } catch (error) {
      errors.push(String(error && error.message || error));
      probabilityDrawEnabled = false;
      disableScene("probability", error);
    }
  }

  function setWavePlaying(playing) {
    wavePlaying = Boolean(playing);
  }

  function setWaveCycle(cycle) {
    if (!Number.isFinite(cycle)) return;
    waveCycle = ((cycle % 1) + 1) % 1;
    if (optical) optical.setTurn(waveCycle);
  }

  function setProbe(positionMm) {
    if (!Number.isFinite(positionMm)) return;
    probePositionMm = positionMm;
    if (optical) optical.setProbe(positionMm);
  }

  function disableScene(scene, error) {
    if (scene === "optical") opticalDrawEnabled = false;
    if (scene === "probability") probabilityDrawEnabled = false;
    if (error) {
      errors.push(String(error && error.message || error));
      console.error(`三维${scene === "optical" ? "光学" : "概率"}场景不可用：`, error);
    }
    const fallback = document.querySelector(`.depth-fallback[data-depth-scene="${scene}"]`);
    if (fallback) {
      fallback.hidden = false;
      const detail = fallback.querySelector(".depth-fallback-detail");
      if (detail && error) detail.textContent = String(error.message || error);
    }
    const canvas = scene === "optical" ? opticalCanvas : probabilityCanvas;
    if (canvas) canvas.classList.add("is-unavailable");
    const button = document.querySelector(`.depth-reset-button[data-depth-scene="${scene}"]`);
    if (button) button.disabled = true;
    const expandButton = document.querySelector(`.depth-expand-button[data-expand-scene="${scene}"]`);
    if (expandButton) expandButton.disabled = true;
    if (scene === "optical") setOpticalStatus("三维视图不可用", "error");
    if (scene === "probability") setProbabilityStatus("三维视图不可用", "error");
  }

  function tick(now) {
    if (disposed) return;
    tickHandle = requestAnimationFrame(tick);
    const delta = previousTickTime === null ? 0 : Math.min(80, now - previousTickTime);
    previousTickTime = now;

    if (probability && probabilityDrawEnabled) probability.advance(delta);

    if (optical && opticalDrawEnabled && opticalVisible) {
      try {
        optical.draw(now);
      } catch (error) {
        disableScene("optical", error);
      }
    }
    if (probability && probabilityDrawEnabled && probabilityVisible) {
      try {
        probability.draw(now);
      } catch (error) {
        disableScene("probability", error);
      }
    }
  }

  function getDiagnostics() {
    return {
      available: true,
      wavelengthNm: currentWavelengthNm,
      phase: experimentPhase,
      probabilityPhase,
      wavePlaying,
      waveCycle,
      probePositionMm,
      targetCount,
      workerCount,
      hardwareThreads,
      field: {
        displayedWavelength: fieldDisplayedWavelength,
        displayedQuality: fieldDisplayedQuality,
        targetWavelength: opticalDesired ? opticalDesired.wavelengthNm : null,
        targetQuality: opticalDesired ? opticalDesired.quality : null,
        busy: opticalBusy,
        last: fieldLastStats,
      },
      optical: optical ? optical.diagnostics() : { available: false },
      probability: probability ? probability.diagnostics() : { available: false },
      errors: errors.slice(),
      expandedScene: getExpandedScene(),
    };
  }

  window.DoubleSlitDepth3D = Object.freeze({
    setWavelength,
    setPhase,
    setProgress,
    clearProbability,
    pushDetections,
    setWavePlaying,
    setWaveCycle,
    setProbe,
    getDiagnostics,
  });

  updateProbabilityStatus();
  setOpticalStatus("准备三维波场", "loading");
  window.addEventListener("pagehide", () => {
    disposed = true;
    cancelAnimationFrame(tickHandle);
    clearTimeout(opticalRefineTimer);
    if (workerPool) workerPool.dispose();
  }, { once: true });

  tickHandle = requestAnimationFrame(tick);
})();
