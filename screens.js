"use strict";

// Draws the two front-facing detector canvases from the current pattern and sampled points.
const createDetectorScreens = function (opticsCanvas, electronCanvas, { screenMinM, screenMaxM }) {
  const opticsSurface = createSurface(opticsCanvas);
  const electronSurface = createSurface(electronCanvas);
  const stripeCanvas = document.createElement("canvas");
  let renderedIntensities = null;

  function updateStripe(intensities) {
    if (renderedIntensities === intensities) return;
    stripeCanvas.width = intensities.length;
    stripeCanvas.height = 1;
    const stripeContext = stripeCanvas.getContext("2d");
    const pixels = stripeContext.createImageData(intensities.length, 1);
    for (let bin = 0; bin < intensities.length; bin += 1) {
      const t = Math.pow(Math.max(0, Math.min(1, intensities[bin])), 0.86);
      const offset = bin * 4;
      pixels.data[offset] = Math.round(5 + 250 * t);
      pixels.data[offset + 1] = Math.round(13 + 166 * t);
      pixels.data[offset + 2] = Math.round(24 + 75 * t);
      pixels.data[offset + 3] = 255;
    }
    stripeContext.putImageData(pixels, 0, 0);
    renderedIntensities = intensities;
  }

  function screenBounds(width, height) {
    const compact = width < 500;
    const side = compact ? Math.max(18, width * 0.065) : Math.max(32, width * 0.052);
    const top = Math.max(14, height * 0.075);
    const bottom = height - Math.max(30, height * 0.12);
    return { left: side, right: width - side, top, bottom };
  }

  function roundedRectPath(context, x, y, width, height, radius) {
    const r = Math.max(0, Math.min(radius, width / 2, height / 2));
    context.beginPath();
    context.moveTo(x + r, y);
    context.lineTo(x + width - r, y);
    context.quadraticCurveTo(x + width, y, x + width, y + r);
    context.lineTo(x + width, y + height - r);
    context.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
    context.lineTo(x + r, y + height);
    context.quadraticCurveTo(x, y + height, x, y + height - r);
    context.lineTo(x, y + r);
    context.quadraticCurveTo(x, y, x + r, y);
    context.closePath();
  }

  function drawOpticalScreen(intensities) {
    resizeSurface(opticsSurface);
    const { context, width, height } = opticsSurface;
    if (width < 2 || height < 2) return;

    const background = context.createLinearGradient(0, 0, 0, height);
    background.addColorStop(0, "#081525");
    background.addColorStop(0.55, "#071321");
    background.addColorStop(1, "#040a14");
    context.fillStyle = background;
    context.fillRect(0, 0, width, height);

    const ambient = context.createRadialGradient(
      width / 2, height * 0.48, 0, width / 2, height * 0.48, Math.max(width * 0.55, height),
    );
    ambient.addColorStop(0, "rgba(255, 177, 86, 0.075)");
    ambient.addColorStop(0.55, "rgba(36, 101, 135, 0.035)");
    ambient.addColorStop(1, "rgba(0, 0, 0, 0)");
    context.fillStyle = ambient;
    context.fillRect(0, 0, width, height);

    const bounds = screenBounds(width, height);
    const plotWidth = bounds.right - bounds.left;
    const plotHeight = bounds.bottom - bounds.top;
    if (plotWidth <= 2 || plotHeight <= 2) return;

    updateStripe(intensities);
    roundedRectPath(context, bounds.left, bounds.top, plotWidth, plotHeight, 12);
    context.save();
    context.clip();
    context.fillStyle = "#040b16";
    context.fillRect(bounds.left, bounds.top, plotWidth, plotHeight);

    // A soft halo behind the crisp stripes echoes the glowing 3D wave crests.
    context.save();
    context.globalAlpha = 0.36;
    context.filter = "blur(10px)";
    context.drawImage(stripeCanvas, bounds.left, bounds.top, plotWidth, plotHeight);
    context.restore();

    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    context.drawImage(stripeCanvas, bounds.left, bounds.top, plotWidth, plotHeight);

    context.strokeStyle = "rgba(112, 173, 204, 0.10)";
    context.lineWidth = 1;
    context.beginPath();
    for (let division = 1; division < 12; division += 1) {
      const x = bounds.left + (division / 12) * plotWidth;
      context.moveTo(x, bounds.top);
      context.lineTo(x, bounds.bottom);
    }
    for (let row = 1; row < 4; row += 1) {
      const y = bounds.top + (row / 4) * plotHeight;
      context.moveTo(bounds.left, y);
      context.lineTo(bounds.right, y);
    }
    context.stroke();

    const sheen = context.createLinearGradient(0, bounds.top, 0, bounds.bottom);
    sheen.addColorStop(0, "rgba(255, 255, 255, 0.055)");
    sheen.addColorStop(0.2, "rgba(255, 255, 255, 0)");
    sheen.addColorStop(0.82, "rgba(0, 0, 0, 0)");
    sheen.addColorStop(1, "rgba(0, 0, 0, 0.24)");
    context.fillStyle = sheen;
    context.fillRect(bounds.left, bounds.top, plotWidth, plotHeight);
    context.restore();

    roundedRectPath(context, bounds.left + 0.5, bounds.top + 0.5, plotWidth - 1, plotHeight - 1, 12);
    context.strokeStyle = "rgba(107, 193, 213, 0.30)";
    context.lineWidth = 1;
    context.stroke();
  }

  // Single-electron detector

  function drawElectronBackground() {
    resizeSurface(electronSurface);
    const { context, width, height } = electronSurface;
    if (width < 2 || height < 2) return;

    const background = context.createLinearGradient(0, 0, 0, height);
    background.addColorStop(0, "#07172a");
    background.addColorStop(0.5, "#061222");
    background.addColorStop(1, "#030812");
    context.fillStyle = background;
    context.fillRect(0, 0, width, height);

    const ambient = context.createRadialGradient(
      width / 2, height * 0.48, 0, width / 2, height * 0.48, Math.max(width * 0.55, height),
    );
    ambient.addColorStop(0, "rgba(91, 100, 255, 0.07)");
    ambient.addColorStop(0.6, "rgba(63, 136, 210, 0.035)");
    ambient.addColorStop(1, "rgba(0, 0, 0, 0)");
    context.fillStyle = ambient;
    context.fillRect(0, 0, width, height);

    const bounds = screenBounds(width, height);
    const plotWidth = bounds.right - bounds.left;
    const plotHeight = bounds.bottom - bounds.top;
    if (plotWidth <= 2 || plotHeight <= 2) return;

    const divisions = width < 500 ? 4 : 6;
    context.lineWidth = 1;
    context.strokeStyle = "rgba(96, 151, 190, 0.14)";
    context.beginPath();
    for (let index = 0; index <= divisions; index += 1) {
      const x = bounds.left + (index / divisions) * plotWidth;
      context.moveTo(x, bounds.top);
      context.lineTo(x, bounds.bottom);
    }
    for (let row = 0; row <= 4; row += 1) {
      const y = bounds.top + (row / 4) * plotHeight;
      context.moveTo(bounds.left, y);
      context.lineTo(bounds.right, y);
    }
    context.stroke();

    context.strokeStyle = "rgba(111, 211, 229, 0.24)";
    context.beginPath();
    const centerX = bounds.left + plotWidth / 2;
    context.moveTo(centerX, bounds.top);
    context.lineTo(centerX, bounds.bottom);
    context.stroke();

    roundedRectPath(context, bounds.left + 0.5, bounds.top + 0.5, plotWidth - 1, plotHeight - 1, 12);
    context.strokeStyle = "rgba(115, 135, 228, 0.32)";
    context.stroke();
  }

  function drawElectronHits(pointsX, pointsY, start, end) {
    const { context, width, height } = electronSurface;
    const bounds = screenBounds(width, height);
    const plotWidth = bounds.right - bounds.left;
    const plotHeight = bounds.bottom - bounds.top;
    if (start >= end || plotWidth <= 2 || plotHeight <= 2) return;

    const pixelsPerMeter = plotWidth / (screenMaxM - screenMinM);
    const brightEnd = Math.min(end, 1000);
    const regularEnd = Math.min(end, 10000);
    context.fillStyle = "#ffd083";
    context.globalAlpha = 0.95;

    for (let index = start; index < brightEnd; index += 1) {
      context.beginPath();
      context.arc(
        bounds.left + (pointsX[index] - screenMinM) * pixelsPerMeter,
        bounds.top + pointsY[index] * plotHeight,
        2.35, 0, 2 * Math.PI,
      );
      context.fill();
    }

    function drawSmallHits(from, to, size, opacity) {
      context.globalAlpha = opacity;
      for (let index = from; index < to; index += 1) {
        const x = bounds.left + (pointsX[index] - screenMinM) * pixelsPerMeter;
        const y = bounds.top + pointsY[index] * plotHeight;
        context.fillRect(x - size / 2, y - size / 2, size, size);
      }
    }

    drawSmallHits(Math.max(start, 1000), regularEnd, 2.15, 0.78);
    drawSmallHits(Math.max(start, 10000), end, 1.55, 0.58);
    context.globalAlpha = 1;
  }

  function createSurface(canvas) {
    return { canvas, context: canvas.getContext("2d"), width: 0, height: 0 };
  }

  function resizeSurface(surface) {
    const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    const width = Math.max(1, Math.round(surface.canvas.clientWidth));
    const height = Math.max(1, Math.round(surface.canvas.clientHeight));
    const pixelWidth = Math.max(1, Math.round(width * pixelRatio));
    const pixelHeight = Math.max(1, Math.round(height * pixelRatio));
    surface.width = width;
    surface.height = height;
    if (surface.canvas.width !== pixelWidth || surface.canvas.height !== pixelHeight) {
      surface.canvas.width = pixelWidth;
      surface.canvas.height = pixelHeight;
    }
    surface.context.setTransform(pixelWidth / width, 0, 0, pixelHeight / height, 0, 0);
  }

  function drawElectronScreen(pointsX, pointsY, count) {
    drawElectronBackground();
    if (count > 0) drawElectronHits(pointsX, pointsY, 0, count);
  }

  return { drawOpticalScreen, drawElectronScreen, drawElectronHits };
};
