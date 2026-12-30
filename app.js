"use strict";

// Owns experiment controls, playback and the sampled detections.
(function () {
  const {
    PARAMETERS, buildOpticalPattern, buildBornDistribution, sampleDetection,
  } = DoubleSlitPhysics;
  const depth3d = window.DoubleSlitDepth3D || null;

  const wavelengthInput = document.querySelector("#wavelength");
  const wavelengthValue = document.querySelector("#wavelength-value");
  const targetInput = document.querySelector("#target-count");
  const counter = document.querySelector("#counter");
  const detectedCount = document.querySelector("#detected-count");
  const counterTarget = document.querySelector("#counter-target");
  const runStatus = document.querySelector("#run-status");
  const runProgress = document.querySelector("#run-progress");
  const screen2dProgress = document.querySelector("#screen-2d-progress");
  const screen2dDetectedCount = document.querySelector("#screen2d-detected-count");
  const screen2dTargetCount = document.querySelector("#screen2d-target-count");
  const startButton = document.querySelector("#start-button");
  const pauseButton = document.querySelector("#pause-button");
  const clearButton = document.querySelector("#clear-button");
  const screen2dStatus = document.querySelector("#screen-2d-status");
  const opticsCanvas = document.querySelector("#optics-canvas");
  const electronCanvas = document.querySelector("#screen-canvas");

  const statusLabels = {
    idle: "待开始",
    running: "探测中",
    paused: "已暂停",
    complete: "已完成",
  };
  const numberFormat = new Intl.NumberFormat("zh-CN");
  const maxDetections = Math.max(...Array.from(targetInput.options, (option) => Number(option.value)));
  const maxHitsPerFrame = 320;
  const statisticsIntervalMs = 80;
  const waveFrameIntervalMs = 1000 / 30;
  const wavePeriodAtDefaultWavelengthMs = 600;
  const pointsX = new Float64Array(maxDetections);
  const pointsY = new Float64Array(maxDetections);

  let wavelengthNm = Number(wavelengthInput.value);
  let opticalPattern = buildOpticalPattern(wavelengthNm);
  let bornDistribution = buildBornDistribution(wavelengthNm);
  let opticalRevision = 1;
  let target = Number(targetInput.value);
  let count = 0;
  let phase = "idle";
  let animationFrame = 0;
  let resizeFrame = 0;
  let previousFrameTime = null;
  let lastStatisticsTime = 0;
  let hitBudget = 0;
  let waveFrame = null;
  let previousWaveTime = null;
  let waveCycle = 0;

  const screens = createDetectorScreens(opticsCanvas, electronCanvas, PARAMETERS);

  function redrawAll() {
    screens.drawOpticalScreen(opticalPattern.intensities);
    screens.drawElectronScreen(pointsX, pointsY, count);
  }

  function queueResize() {
    if (resizeFrame) return;
    resizeFrame = requestAnimationFrame(() => {
      resizeFrame = 0;
      redrawAll();
    });
  }

  /* --------------------------------- controls -------------------------------- */

  function updateWavelengthUi() {
    wavelengthValue.textContent = wavelengthNm;
    wavelengthInput.setAttribute("aria-valuetext", `${wavelengthNm} 纳米`);
  }

  function syncProgressLabels() {
    const formattedCount = numberFormat.format(count);
    detectedCount.textContent = formattedCount;
    if (screen2dDetectedCount) screen2dDetectedCount.textContent = formattedCount;
    if (screen2dProgress) screen2dProgress.value = count;
    runProgress.value = count;
    depth3d?.setProgress(count, target);
  }

  function syncControls() {
    counter.dataset.state = phase;
    if (runStatus.textContent !== statusLabels[phase]) runStatus.textContent = statusLabels[phase];
    if (screen2dStatus) {
      screen2dStatus.textContent = statusLabels[phase];
      screen2dStatus.dataset.state = phase;
    }
    counterTarget.textContent = numberFormat.format(target);
    if (screen2dTargetCount) screen2dTargetCount.textContent = numberFormat.format(target);
    runProgress.max = target;
    if (screen2dProgress) screen2dProgress.max = target;
    startButton.textContent = phase === "idle" ? "开始" : "继续";
    startButton.disabled = phase === "running" || phase === "complete";
    pauseButton.disabled = phase !== "running";
    depth3d?.setPhase(phase);
  }

  function stopAnimation() {
    if (animationFrame) cancelAnimationFrame(animationFrame);
    animationFrame = 0;
    previousFrameTime = null;
    hitBudget = 0;
  }

  function finishRound() {
    stopAnimation();
    stopWaveAnimation();
    phase = "complete";
    syncControls();
    syncProgressLabels();
  }

  function clearRound() {
    stopAnimation();
    stopWaveAnimation(true);
    count = 0;
    phase = "idle";
    depth3d?.clearProbability();
    syncControls();
    screens.drawElectronScreen(pointsX, pointsY, count);
    syncProgressLabels();
  }

  function hitsPerSecond() {
    // The original staged acceleration is preserved.
    if (count < 16) return 18;
    if (count < 100) return 75;
    if (count < 1000) return 600;
    if (count < 10000) return 3600;
    return 12000;
  }

  function animate(timestamp) {
    animationFrame = 0;
    if (phase !== "running") return;

    const elapsedMs = previousFrameTime === null ? 0 : Math.min(timestamp - previousFrameTime, 50);
    previousFrameTime = timestamp;
    hitBudget = Math.min(maxHitsPerFrame, hitBudget + hitsPerSecond() * elapsedMs / 1000);

    const firstNewPoint = count;
    const newHits = Math.min(Math.floor(hitBudget), target - count);
    hitBudget -= newHits;
    for (let index = 0; index < newHits; index += 1) {
      const { xM, y } = sampleDetection(bornDistribution);
      pointsX[count] = xM;
      pointsY[count] = y;
      count += 1;
    }
    screens.drawElectronHits(pointsX, pointsY, firstNewPoint, count);
    if (newHits > 0) depth3d?.pushDetections(pointsX, pointsY, firstNewPoint, count);

    if (count === target) {
      finishRound();
      return;
    }
    if (count !== firstNewPoint && timestamp - lastStatisticsTime >= statisticsIntervalMs) {
      lastStatisticsTime = timestamp;
      syncProgressLabels();
    }
    animationFrame = requestAnimationFrame(animate);
  }

  startButton.addEventListener("click", () => {
    if (phase === "running" || phase === "complete") return;
    phase = "running";
    startWaveAnimation();
    syncControls();
    lastStatisticsTime = performance.now();
    animationFrame = requestAnimationFrame(animate);
  });

  pauseButton.addEventListener("click", () => {
    if (phase !== "running") return;
    stopAnimation();
    stopWaveAnimation();
    phase = "paused";
    syncControls();
    syncProgressLabels();
  });

  clearButton.addEventListener("click", clearRound);

  targetInput.addEventListener("change", () => {
    target = Number(targetInput.value);
    if (target < count) {
      clearRound();
      return;
    }
    if (target === count) {
      finishRound();
      return;
    }
    if (phase === "complete") phase = "paused";
    syncControls();
    syncProgressLabels();
  });

  wavelengthInput.addEventListener("input", () => {
    const nextWavelength = Number(wavelengthInput.value);
    if (nextWavelength === wavelengthNm) return;
    wavelengthNm = nextWavelength;
    opticalPattern = buildOpticalPattern(wavelengthNm);
    bornDistribution = buildBornDistribution(wavelengthNm);
    opticalRevision += 1;
    updateWavelengthUi();
    depth3d?.setWavelength(wavelengthNm, opticalPattern);
    screens.drawOpticalScreen(opticalPattern.intensities);
    clearRound();
  });

  /* --------------------- optical wave timeline ------------------ */

  function startWaveAnimation() {
    if (waveFrame !== null) return;
    previousWaveTime = null;
    waveFrame = requestAnimationFrame(animateWavefront);
    depth3d?.setWavePlaying(true);
  }

  function stopWaveAnimation(reset = false) {
    if (waveFrame !== null) {
      cancelAnimationFrame(waveFrame);
      waveFrame = null;
    }
    previousWaveTime = null;
    depth3d?.setWavePlaying(false);
    if (reset) {
      waveCycle = 0;
      depth3d?.setWaveCycle(0);
    }
  }

  function animateWavefront(timestamp) {
    if (previousWaveTime === null) previousWaveTime = timestamp;
    const elapsedMs = timestamp - previousWaveTime;
    if (elapsedMs >= waveFrameIntervalMs - 1) {
      const periodMs = wavePeriodAtDefaultWavelengthMs * wavelengthNm / PARAMETERS.defaultWavelengthNm;
      waveCycle = (waveCycle + Math.min(elapsedMs, 70) / periodMs) % 1;
      previousWaveTime = timestamp;
      depth3d?.setWaveCycle(waveCycle);
    }
    waveFrame = requestAnimationFrame(animateWavefront);
  }

  document.addEventListener("visibilitychange", () => {
    previousWaveTime = null;
  });

  window.addEventListener("resize", queueResize);
  if (typeof ResizeObserver === "function") {
    const observer = new ResizeObserver(queueResize);
    observer.observe(opticsCanvas);
    observer.observe(electronCanvas);
  }

  /* ----------------------------- read-only bridge ---------------------------- */

  window.DoubleSlitLab = Object.freeze({
    getState() {
      return {
        wavelengthNm,
        opticalRevision,
        target,
        count,
        phase,
        wavePlaying: waveFrame !== null,
        waveCycle,
        opticalBins: opticalPattern.intensities.length,
        opticalCenter: opticalPattern.intensities[Math.floor(opticalPattern.intensities.length / 2)],
        probabilitySum: bornDistribution.probabilities.reduce((sum, value) => sum + value, 0),
        opticsCanvasPixels: [opticsCanvas.width, opticsCanvas.height],
        photonCanvasPixels: [electronCanvas.width, electronCanvas.height],
        lastPhoton: count > 0 ? { xM: pointsX[count - 1], y: pointsY[count - 1] } : null,
      };
    },
  });

  updateWavelengthUi();
  depth3d?.setWavelength(wavelengthNm, opticalPattern);
  depth3d?.setWavePlaying(false);
  depth3d?.setWaveCycle(0);
  syncControls();
  redrawAll();
  syncProgressLabels();
})();
