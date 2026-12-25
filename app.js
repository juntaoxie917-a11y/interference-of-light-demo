"use strict";

(function () {
  const {
    PARAMETERS, buildOpticalPattern, opticalIntensity, opticalPathDifference, opticalSlitFields,
    buildBornDistribution, sampleDetection,
  } = DoubleSlitPhysics;
  const wavelengthInput = document.querySelector("#wavelength");
  const wavelengthValue = document.querySelector("#wavelength-value");
  const targetInput = document.querySelector("#target-count");
  const fringeSpacing = document.querySelector("#fringe-spacing");
  const theoryGap = document.querySelector("#theory-gap");
  const counter = document.querySelector("#counter");
  const detectedCount = document.querySelector("#detected-count");
  const counterTarget = document.querySelector("#counter-target");
  const runStatus = document.querySelector("#run-status");
  const runProgress = document.querySelector("#run-progress");
  const startButton = document.querySelector("#start-button");
  const pauseButton = document.querySelector("#pause-button");
  const clearButton = document.querySelector("#clear-button");
  const screenCanvas = document.querySelector("#screen-canvas");
  const distributionCanvas = document.querySelector("#distribution-canvas");
  const opticsCanvas = document.querySelector("#optics-canvas");
  const waveCanvas = document.querySelector("#wave-canvas");
  const brightFieldCanvas = document.querySelector("#bright-field-canvas");
  const darkFieldCanvas = document.querySelector("#dark-field-canvas");
  const brightFieldIntensity = document.querySelector("#bright-field-intensity");
  const darkFieldIntensity = document.querySelector("#dark-field-intensity");
  const darkFieldPosition = document.querySelector("#dark-field-position");
  const wavePlayButton = document.querySelector("#wave-play-button");
  const probeInput = document.querySelector("#probe-position");
  const probeValue = document.querySelector("#probe-position-value");
  const probePath = document.querySelector("#probe-path");
  const probePhase = document.querySelector("#probe-phase");
  const probeIntensity = document.querySelector("#probe-intensity");
  const centralProbe = document.querySelector("#central-probe");
  const minimumProbe = document.querySelector("#minimum-probe");
  const renderer = createSimulationRenderer(screenCanvas, distributionCanvas);
  const opticalRenderer = createOpticalRenderer(waveCanvas, opticsCanvas);
  const brightFieldRenderer = createSlitFieldRenderer(brightFieldCanvas);
  const darkFieldRenderer = createSlitFieldRenderer(darkFieldCanvas);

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
  const groupCounts = new Uint32Array(PARAMETERS.groupCount);

  let wavelengthNm = Number(wavelengthInput.value);
  let opticalPattern = buildOpticalPattern(wavelengthNm);
  let bornDistribution = buildBornDistribution(wavelengthNm);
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
  let brightFields;
  let darkFields;

  function fringeSpacingM() {
    const wavelengthM = wavelengthNm * 1e-9;
    return wavelengthM * PARAMETERS.screenDistanceM / PARAMETERS.slitSeparationM;
  }

  function firstDarkPositionM() {
    return fringeSpacingM() / 2;
  }

  function combinedIntensityPercent({ left, right }) {
    const intensity = (left.real + right.real) ** 2 + (left.imaginary + right.imaginary) ** 2;
    return (100 * intensity).toFixed(2);
  }

  function syncWavelength() {
    wavelengthValue.textContent = wavelengthNm;
    wavelengthInput.setAttribute("aria-valuetext", `${wavelengthNm} 纳米`);
    fringeSpacing.textContent = (fringeSpacingM() * 1000).toFixed(2);
    const maxGroupDifference = opticalPattern.groupShares.reduce((largest, opticalShare, group) =>
      Math.max(largest, Math.abs(opticalShare - bornDistribution.groupProbabilities[group])), 0);
    theoryGap.textContent = (100 * maxGroupDifference).toFixed(5);

    const darkPositionM = firstDarkPositionM();
    brightFields = opticalSlitFields(0, wavelengthNm);
    darkFields = opticalSlitFields(darkPositionM, wavelengthNm);
    brightFieldIntensity.textContent = combinedIntensityPercent(brightFields);
    darkFieldIntensity.textContent = combinedIntensityPercent(darkFields);
    darkFieldPosition.textContent = (1000 * darkPositionM).toFixed(2);
  }

  function drawOpticalFrame() {
    opticalRenderer.drawWavefront(opticalPattern, Number(probeInput.value), waveCycle);
    brightFieldRenderer.draw(brightFields, waveCycle);
    darkFieldRenderer.draw(darkFields, waveCycle);
  }

  function animateWavefront(timestamp) {
    if (previousWaveTime === null) previousWaveTime = timestamp;
    const elapsedMs = timestamp - previousWaveTime;

    if (elapsedMs >= waveFrameIntervalMs - 1) {
      // 波峰间距随波长变化，因此周期也随波长变化，示意传播速度保持一致。
      const periodMs = wavePeriodAtDefaultWavelengthMs * wavelengthNm / PARAMETERS.defaultWavelengthNm;
      waveCycle = (waveCycle + Math.min(elapsedMs, 70) / periodMs) % 1;
      previousWaveTime = timestamp;
      drawOpticalFrame();
    }

    waveFrame = requestAnimationFrame(animateWavefront);
  }

  function drawOpticalProbe() {
    const positionMm = Number(probeInput.value);
    const positionM = positionMm * 1e-3;
    const halfSlitSeparation = PARAMETERS.slitSeparationM / 2;
    const leftPath = opticalPathDifference(positionM, -halfSlitSeparation);
    const rightPath = opticalPathDifference(positionM, halfSlitSeparation);
    const pathDifferenceNm = Math.abs(leftPath - rightPath) * 1e9;
    probeValue.textContent = positionMm.toFixed(2);
    probeInput.setAttribute("aria-valuetext", `${positionMm.toFixed(2)} 毫米`);
    probePath.textContent = pathDifferenceNm.toFixed(1);
    probePhase.textContent = (360 * pathDifferenceNm / wavelengthNm).toFixed(1);
    probeIntensity.textContent = (100 * opticalIntensity(positionM, wavelengthNm)).toFixed(2);
    drawOpticalFrame();
    opticalRenderer.drawScreen(opticalPattern, positionMm);
  }

  function drawStatistics() {
    detectedCount.textContent = numberFormat.format(count);
    runProgress.value = count;
    renderer.drawDistribution(opticalPattern.groupShares, bornDistribution.groupProbabilities, groupCounts, count);
  }

  function syncControls() {
    counter.dataset.state = phase;
    if (runStatus.textContent !== statusLabels[phase]) {
      runStatus.textContent = statusLabels[phase];
    }
    counterTarget.textContent = numberFormat.format(target);
    runProgress.max = target;
    startButton.textContent = phase === "idle" ? "开始" : "继续";
    startButton.disabled = phase === "running" || phase === "complete";
    pauseButton.disabled = phase !== "running";
  }

  function redrawCanvases() {
    renderer.resize();
    opticalRenderer.resize();
    brightFieldRenderer.resize();
    darkFieldRenderer.resize();
    renderer.drawScreen(pointsX, pointsY, count);
    drawOpticalProbe();
    drawStatistics();
  }

  function queueResize() {
    if (resizeFrame) return;
    resizeFrame = requestAnimationFrame(() => {
      resizeFrame = 0;
      redrawCanvases();
    });
  }

  function stopAnimation() {
    if (animationFrame) cancelAnimationFrame(animationFrame);
    animationFrame = 0;
    previousFrameTime = null;
    hitBudget = 0;
  }

  function finishRound() {
    stopAnimation();
    phase = "complete";
    syncControls();
    drawStatistics();
  }

  function clearRound() {
    stopAnimation();
    count = 0;
    groupCounts.fill(0);
    phase = "idle";
    syncControls();
    renderer.drawScreen(pointsX, pointsY, count);
    drawStatistics();
  }

  function hitsPerSecond() {
    // 先让单个落点清晰出现，再加速形成条纹。
    if (count < 16) return 18;
    if (count < 100) return 75;
    if (count < 1000) return 600;
    if (count < 10000) return 3600;
    return 12000;
  }

  function animate(timestamp) {
    animationFrame = 0;
    if (phase !== "running") return;

    // 从后台切回时限制时间增量，避免补绘大量落点。
    const elapsedMs = previousFrameTime === null ? 0 : Math.min(timestamp - previousFrameTime, 50);
    previousFrameTime = timestamp;
    hitBudget = Math.min(maxHitsPerFrame, hitBudget + hitsPerSecond() * elapsedMs / 1000);

    const firstNewPoint = count;
    const newHits = Math.min(Math.floor(hitBudget), target - count);
    hitBudget -= newHits;
    for (let index = 0; index < newHits; index += 1) {
      const { xM, y, group } = sampleDetection(bornDistribution);
      pointsX[count] = xM;
      pointsY[count] = y;
      groupCounts[group] += 1;
      count += 1;
    }
    renderer.addHits(pointsX, pointsY, firstNewPoint, count);

    if (count === target) {
      finishRound();
      return;
    }
    if (count !== firstNewPoint && timestamp - lastStatisticsTime >= statisticsIntervalMs) {
      lastStatisticsTime = timestamp;
      drawStatistics();
    }
    animationFrame = requestAnimationFrame(animate);
  }

  startButton.addEventListener("click", () => {
    if (phase === "running" || phase === "complete") return;
    phase = "running";
    syncControls();
    lastStatisticsTime = performance.now();
    animationFrame = requestAnimationFrame(animate);
  });

  pauseButton.addEventListener("click", () => {
    if (phase !== "running") return;
    stopAnimation();
    phase = "paused";
    syncControls();
    drawStatistics();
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
    drawStatistics();
  });

  wavelengthInput.addEventListener("input", () => {
    const nextWavelength = Number(wavelengthInput.value);
    if (nextWavelength === wavelengthNm) return;
    wavelengthNm = nextWavelength;
    opticalPattern = buildOpticalPattern(wavelengthNm);
    bornDistribution = buildBornDistribution(wavelengthNm);
    syncWavelength();
    drawOpticalProbe();
    clearRound();
  });

  probeInput.addEventListener("input", drawOpticalProbe);
  centralProbe.addEventListener("click", () => {
    probeInput.value = "0";
    drawOpticalProbe();
  });
  minimumProbe.addEventListener("click", () => {
    probeInput.value = (1000 * firstDarkPositionM()).toFixed(2);
    drawOpticalProbe();
  });

  wavePlayButton.addEventListener("click", () => {
    previousWaveTime = null;
    if (waveFrame === null) {
      wavePlayButton.textContent = "暂停子波";
      waveFrame = requestAnimationFrame(animateWavefront);
    } else {
      cancelAnimationFrame(waveFrame);
      waveFrame = null;
      wavePlayButton.textContent = "播放子波";
    }
  });

  document.addEventListener("visibilitychange", () => {
    previousWaveTime = null;
  });

  window.addEventListener("resize", queueResize);
  if (typeof ResizeObserver === "function") {
    const observer = new ResizeObserver(queueResize);
    for (const canvas of [screenCanvas, distributionCanvas, opticsCanvas, waveCanvas,
      brightFieldCanvas, darkFieldCanvas]) {
      observer.observe(canvas);
    }
  }

  syncWavelength();
  syncControls();
  redrawCanvases();

  function createSurface(canvas) {
    return { canvas, context: canvas.getContext("2d"), width: 0, height: 0 };
  }

  function resizeSurfaces(...surfaces) {
    const pixelRatio = Math.min(window.devicePixelRatio || 1, 3);

    for (const surface of surfaces) {
      const { canvas, context } = surface;
      surface.width = canvas.clientWidth;
      surface.height = canvas.clientHeight;
      const pixelWidth = Math.max(1, Math.round(surface.width * pixelRatio));
      const pixelHeight = Math.max(1, Math.round(surface.height * pixelRatio));

      if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
        canvas.width = pixelWidth;
        canvas.height = pixelHeight;
      }

      context.setTransform(
        pixelWidth / Math.max(surface.width, 1),
        0,
        0,
        pixelHeight / Math.max(surface.height, 1),
        0,
        0,
      );
    }
  }

  function horizontalBounds(width) {
    return width < 420 ? { left: 40, right: width - 14 } : { left: 46, right: width - 18 };
  }


  function createSimulationRenderer(screenCanvas, distributionCanvas) {
    const { screenMinM, screenMaxM } = DoubleSlitPhysics.PARAMETERS;
    const screenSpanM = screenMaxM - screenMinM;
    const screen = createSurface(screenCanvas);
    const distribution = createSurface(distributionCanvas);

    function resize() {
      resizeSurfaces(screen, distribution);
    }

    function horizontalTicks(width) {
      const divisions = width < 420 ? 4 : 6;
      return Array.from({ length: divisions + 1 }, (_, index) => index / divisions);
    }

    function drawScreen(pointsX, pointsY, count, hitColor) {
      const { context, width, height } = screen;
      if (!width || !height) return;

      const background = context.createLinearGradient(0, 0, 0, height);
      background.addColorStop(0, "#171d2a");
      background.addColorStop(1, "#10151f");
      context.fillStyle = background;
      context.fillRect(0, 0, width, height);

      const { left, right } = horizontalBounds(width);
      if (right <= left || height <= 24) return;

      context.lineWidth = 1;
      context.strokeStyle = "#252e3e";
      context.beginPath();
      for (const fraction of horizontalTicks(width)) {
        const x = left + fraction * (right - left);
        context.moveTo(x, 12);
        context.lineTo(x, height - 12);
      }
      for (let row = 0; row <= 4; row += 1) {
        const y = 12 + row * (height - 24) / 4;
        context.moveTo(left, y);
        context.lineTo(right, y);
      }
      context.stroke();

      context.strokeStyle = "#414b5e";
      context.beginPath();
      const centerX = left + (right - left) / 2;
      context.moveTo(centerX, 12);
      context.lineTo(centerX, height - 12);
      context.stroke();

      addHits(pointsX, pointsY, 0, count, hitColor);
    }

    function addHits(pointsX, pointsY, start, end, hitColor = "#ffcf83") {
      const { context, width, height } = screen;
      const { left, right } = horizontalBounds(width);
      if (start >= end || right <= left || height <= 24) return;

      const pixelsPerMeter = (right - left) / screenSpanM;
      const pointHeight = height - 24;
      const brightEnd = Math.min(end, 1000);
      const regularEnd = Math.min(end, 10000);
      context.fillStyle = hitColor;

      context.globalAlpha = 0.94;
      for (let index = start; index < brightEnd; index += 1) {
        context.beginPath();
        context.arc(
          left + (pointsX[index] - screenMinM) * pixelsPerMeter,
          12 + pointsY[index] * pointHeight,
          2,
          0,
          2 * Math.PI,
        );
        context.fill();
      }

      function drawSmallHits(from, to, size, opacity) {
        context.globalAlpha = opacity;
        for (let index = from; index < to; index += 1) {
          const x = left + (pointsX[index] - screenMinM) * pixelsPerMeter;
          const y = 12 + pointsY[index] * pointHeight;
          context.fillRect(x - size / 2, y - size / 2, size, size);
        }
      }

      drawSmallHits(Math.max(start, 1000), regularEnd, 2.2, 0.72);
      drawSmallHits(Math.max(start, 10000), end, 1.55, 0.54);
      context.globalAlpha = 1;
    }

    function drawDistribution(opticalShares, bornProbabilities, groupCounts, count) {
      const { context, width, height } = distribution;
      const { left, right } = horizontalBounds(width);
      if (right <= left || height < 85) return;

      context.fillStyle = "#fffdf9";
      context.fillRect(0, 0, width, height);

      const top = 29;
      const bottom = height - 39;
      const tickCount = 4;
      const groupWidth = (right - left) / bornProbabilities.length;
      let peak = Math.max(...opticalShares, ...bornProbabilities);
      if (count > 0) {
        peak = Math.max(peak, Math.max(...groupCounts) / count);
      }
      const tickSteps = [0.01, 0.02, 0.025, 0.04, 0.05, 0.10, 0.20, 0.25];
      const scalePeak = Math.min(1, peak * 1.05);
      const tickStep = tickSteps.find((step) => step * tickCount >= scalePeak);
      const verticalScale = (bottom - top) / (tickCount * tickStep);

      context.font = '12px system-ui, "PingFang SC", "Microsoft YaHei", sans-serif';
      context.textBaseline = "middle";
      context.textAlign = "right";
      context.lineWidth = 1;

      for (let row = 0; row <= tickCount; row += 1) {
        const fraction = row * tickStep;
        const y = bottom - fraction * verticalScale;
        context.strokeStyle = row === 0 ? "#9b8e80" : "#eee6dd";
        context.beginPath();
        context.moveTo(left, y);
        context.lineTo(right, y);
        context.stroke();

        context.fillStyle = "#60564c";
        context.fillText(`${Math.round(fraction * 1000) / 10}%`, left - 7, y);
      }

      context.textAlign = "center";
      for (const fraction of horizontalTicks(width)) {
        const x = left + fraction * (right - left);
        context.strokeStyle = fraction === 0.5 ? "#cdc2b6" : "#efe8e1";
        context.beginPath();
        context.moveTo(x, top);
        context.lineTo(x, bottom + 4);
        context.stroke();

        const positionMm = Math.round((screenMinM + fraction * screenSpanM) * 1000);
        context.fillStyle = "#60564c";
        context.fillText(String(positionMm).replace("-", "−"), x, bottom + 14);
      }

      if (count > 0) {
        const barGap = Math.min(1.5, groupWidth * 0.17);
        context.fillStyle = "rgba(232, 185, 118, 0.74)";
        for (let group = 0; group < groupCounts.length; group += 1) {
          const barHeight = groupCounts[group] / count * verticalScale;
          context.fillRect(left + group * groupWidth + barGap / 2, bottom - barHeight,
            groupWidth - barGap, barHeight);
        }
      }

      context.lineJoin = "round";
      context.lineCap = "round";

      function drawCurve(shares, strokeStyle, lineWidth, dash) {
        context.strokeStyle = strokeStyle;
        context.lineWidth = lineWidth;
        context.setLineDash(dash);
        context.beginPath();
        shares.forEach((share, group) => {
          const x = left + (group + 0.5) * groupWidth;
          const y = bottom - share * verticalScale;
          if (group === 0) context.moveTo(x, y);
          else context.lineTo(x, y);
        });
        context.stroke();
      }

      drawCurve(bornProbabilities, "#ad481e", 2.5, []);
      drawCurve(opticalShares, "#176674", 1.65, [5, 4]);
      context.setLineDash([]);

      context.fillStyle = "#51463c";
      context.textAlign = "left";
      context.fillText("每组占比", left, 13);
      context.textAlign = "right";
      context.fillText("屏上横坐标 x（mm）", right, height - 10);
    }

    return { resize, drawScreen, addHits, drawDistribution };
  }

  function createOpticalRenderer(waveCanvas, opticsCanvas) {
    const { screenMinM, screenMaxM } = DoubleSlitPhysics.PARAMETERS;
    const screenSpanM = screenMaxM - screenMinM;
    const wave = createSurface(waveCanvas);
    const optics = createSurface(opticsCanvas);
    const stripeCanvas = document.createElement("canvas");
    stripeCanvas.height = 1;
    const stripeContext = stripeCanvas.getContext("2d");
    let renderedIntensities = null;

    function resize() {
      resizeSurfaces(wave, optics);
    }

    function probePosition(left, right, probeMm) {
      const fraction = (probeMm * 1e-3 - screenMinM) / screenSpanM;
      return left + (right - left) * Math.max(0, Math.min(1, fraction));
    }

    function segment(context, x1, y1, x2, y2) {
      context.beginPath();
      context.moveTo(x1, y1);
      context.lineTo(x2, y2);
      context.stroke();
    }

    function drawWavefront(opticalPattern, probeMm, cycle) {
      const { context, width, height } = wave;
      const { left, right } = horizontalBounds(width);
      if (right <= left || height < 85) return;

      const slitY = 45;
      const detectorY = height - 34;
      const probeX = probePosition(left, right, probeMm);
      const center = (left + right) / 2;
      // 图中的缝距与屏距经过放大与压缩。真实光程在物理模型中单独计算。
      const halfSpacing = Math.max(19, Math.min(56, (right - left) * 0.11));
      const slitHalfWidth = Math.max(5, Math.min(9, (right - left) * 0.022));
      const slitCenters = [center - halfSpacing, center + halfSpacing];

      context.fillStyle = "#edf5f3";
      context.fillRect(0, 0, width, height);
      context.font = '11px system-ui, "PingFang SC", "Microsoft YaHei", sans-serif';
      context.textAlign = "left";
      context.textBaseline = "middle";
      context.fillStyle = "#365d5b";
      context.fillText("入射波阵面", 11, 12);

      // 入射波峰抵达缝口时，缝口处的子波峰开始向外传播。
      const crestSpacing = opticalPattern.wavelengthNm / 33;
      const advance = cycle * crestSpacing;
      const inputHalfWidth = Math.min(100, (right - left) * 0.33);
      const inputTop = 20;
      context.strokeStyle = "#6b9b94";
      context.lineWidth = 1.1;
      for (let y = slitY + advance - crestSpacing; y > inputTop; y -= crestSpacing) {
        context.globalAlpha = Math.min(1, (y - inputTop) / 6, (slitY - y) / 5);
        segment(context, center - inputHalfWidth, y, center + inputHalfWidth, y);
      }
      context.globalAlpha = 1;

      context.save();
      context.beginPath();
      context.rect(left, slitY, right - left, detectorY - slitY);
      context.clip();
      const sourceOffsets = [-slitHalfWidth * 0.63, 0, slitHalfWidth * 0.63];
      slitCenters.forEach((slitCenter, slitIndex) => {
        for (const offset of sourceOffsets) {
          const sourceX = slitCenter + offset;
          const isCenter = offset === 0;
          context.strokeStyle = slitIndex === 0 ? "#4e8b81" : "#617fa7";
          context.globalAlpha = isCenter ? 0.76 : 0.24;
          context.lineWidth = isCenter ? 1.05 : 0.7;

          // 波峰画到探测屏两端，裁剪区域以外的圆弧不绘制。
          const maxRadius = Math.hypot(Math.max(sourceX - left, right - sourceX), detectorY - slitY);
          context.beginPath();
          for (let radius = advance; radius <= maxRadius; radius += crestSpacing) {
            if (radius < 0.5) continue;
            context.moveTo(sourceX + radius, slitY);
            context.arc(sourceX, slitY, radius, 0, Math.PI);
          }
          context.stroke();
        }
      });

      context.globalAlpha = 1;
      const pathColors = ["#275764", "#834827"];
      context.lineWidth = 1.35;
      context.setLineDash([4, 3]);
      slitCenters.forEach((slitCenter, index) => {
        context.strokeStyle = pathColors[index];
        segment(context, slitCenter, slitY, probeX, detectorY);
      });
      context.restore();

      context.strokeStyle = "#3d5557";
      context.lineWidth = 3.5;
      segment(context, left, slitY, slitCenters[0] - slitHalfWidth, slitY);
      segment(context, slitCenters[0] + slitHalfWidth, slitY, slitCenters[1] - slitHalfWidth, slitY);
      segment(context, slitCenters[1] + slitHalfWidth, slitY, right, slitY);
      for (const slitCenter of slitCenters) {
        for (const offset of sourceOffsets) {
          context.beginPath();
          context.fillStyle = "#326f68";
          context.arc(slitCenter + offset, slitY, 1.55, 0, 2 * Math.PI);
          context.fill();
        }
      }

      context.strokeStyle = "#607f7e";
      context.lineWidth = 2;
      segment(context, left, detectorY, right, detectorY);
      updateStripe(opticalPattern.intensities);
      context.drawImage(stripeCanvas, left, detectorY + 2, right - left, 12);
      context.textAlign = "center";
      context.fillStyle = "#365d5b";
      context.fillText("双缝", left / 2, slitY);
      context.fillText("探测屏", left / 2, detectorY + 8);
      context.beginPath();
      context.arc(probeX, detectorY, 3.5, 0, 2 * Math.PI);
      context.fillStyle = "#8b4728";
      context.fill();
      context.strokeStyle = "#edf5f3";
      context.lineWidth = 1.2;
      context.stroke();
      context.fillText("P", probeX, detectorY + 25);
    }

    function updateStripe(intensities) {
      if (intensities === renderedIntensities) return;
      stripeCanvas.width = intensities.length;
      const stripe = stripeContext.createImageData(intensities.length, 1);

      for (let bin = 0; bin < intensities.length; bin += 1) {
        const intensity = Math.min(1, Math.max(0, intensities[bin]));
        const pixel = 4 * bin;
        stripe.data[pixel] = 17 + 238 * intensity;
        stripe.data[pixel + 1] = 24 + 188 * intensity;
        stripe.data[pixel + 2] = 35 + 111 * intensity;
        stripe.data[pixel + 3] = 255;
      }
      stripeContext.putImageData(stripe, 0, 0);
      renderedIntensities = intensities;
    }

    function drawScreen(opticalPattern, probeMm) {
      const { context, width, height } = optics;
      const { left, right } = horizontalBounds(width);
      if (right <= left || height <= 24) return;

      updateStripe(opticalPattern.intensities);
      context.fillStyle = "#121722";
      context.fillRect(0, 0, width, height);
      context.drawImage(stripeCanvas, left, 12, right - left, height - 24);
      context.strokeStyle = "#6b717768";
      context.lineWidth = 1;
      context.strokeRect(left, 12, right - left, height - 24);

      const x = probePosition(left, right, probeMm);
      context.setLineDash([4, 4]);
      context.strokeStyle = "#aaf5ee";
      segment(context, x, 12, x, height - 12);
      context.setLineDash([]);
      context.fillStyle = "#aaf5ee";
      context.beginPath();
      context.moveTo(x - 4, 2);
      context.lineTo(x + 4, 2);
      context.lineTo(x, 8);
      context.fill();
    }

    return { resize, drawWavefront, drawScreen };
  }

  function createSlitFieldRenderer(canvas) {
    const surface = createSurface(canvas);
    const samples = 72;
    const colors = {
      left: "#216b60",
      right: "#426291",
      combined: "#ad481e",
    };

    function resize() {
      resizeSurfaces(surface);
    }

    function fieldAtPhase(field, phase) {
      const angle = 2 * Math.PI * phase;
      return field.real * Math.cos(angle) + field.imaginary * Math.sin(angle);
    }

    function draw(fields, cycle) {
      const { context, width, height } = surface;
      const left = 44;
      const right = width - 12;
      if (right <= left || height < 75) return;

      const top = 4;
      const bottom = height - 21;
      const laneHeight = (bottom - top) / 3;
      const pixelsPerFieldUnit = laneHeight * 0.4;
      const plotWidth = right - left;
      const rows = [
        { label: "左缝", color: colors.left, field: fields.left },
        { label: "右缝", color: colors.right, field: fields.right },
        {
          label: "合成",
          color: colors.combined,
          field: {
            real: fields.left.real + fields.right.real,
            imaginary: fields.left.imaginary + fields.right.imaginary,
          },
        },
      ];

      context.clearRect(0, 0, width, height);
      context.fillStyle = "#faf7f0";
      context.fillRect(0, top + 2 * laneHeight, width, laneHeight);
      context.font = '12px system-ui, "PingFang SC", "Microsoft YaHei", sans-serif';
      context.textBaseline = "middle";
      context.textAlign = "left";

      for (let index = 0; index < rows.length; index += 1) {
        const { label, color } = rows[index];
        const zeroY = top + (index + 0.5) * laneHeight;
        context.fillStyle = color;
        context.fillText(label, 7, zeroY);
        context.strokeStyle = "#d9dcd7";
        context.lineWidth = 1;
        context.beginPath();
        context.moveTo(left, zeroY);
        context.lineTo(right, zeroY);
        context.stroke();
      }

      const phaseX = left + cycle * plotWidth;
      context.strokeStyle = "#8a908a";
      context.setLineDash([3, 3]);
      context.beginPath();
      context.moveTo(phaseX, top);
      context.lineTo(phaseX, bottom);
      context.stroke();
      context.setLineDash([]);

      rows.forEach(({ field, color }, index) => {
        const zeroY = top + (index + 0.5) * laneHeight;
        context.strokeStyle = color;
        context.lineWidth = index === 2 ? 2.25 : 1.8;
        context.beginPath();
        for (let sample = 0; sample <= samples; sample += 1) {
          const phase = sample / samples;
          const x = left + phase * plotWidth;
          const y = zeroY - pixelsPerFieldUnit * fieldAtPhase(field, phase);
          if (sample === 0) context.moveTo(x, y);
          else context.lineTo(x, y);
        }
        context.stroke();

        const phaseY = zeroY - pixelsPerFieldUnit * fieldAtPhase(field, cycle);
        context.fillStyle = color;
        context.strokeStyle = "#fffdf9";
        context.lineWidth = 1.2;
        context.beginPath();
        context.arc(phaseX, phaseY, 3.1, 0, 2 * Math.PI);
        context.fill();
        context.stroke();
      });

      context.fillStyle = "#66636a";
      context.textAlign = "center";
      context.fillText("0", left, height - 9);
      context.fillText("T/2", left + plotWidth / 2, height - 9);
      context.fillText("T", right, height - 9);
    }

    return { resize, draw };
  }
})();
