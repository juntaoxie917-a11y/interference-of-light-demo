"use strict";

(function () {
  const PARAMETERS = Object.freeze({
    defaultWavelengthNm: 550,
    minWavelengthNm: 400,
    maxWavelengthNm: 700,
    slitWidthM: 40e-6,
    slitSeparationM: 160e-6,
    screenDistanceM: 1,
    screenMinM: -30e-3,
    screenMaxM: 30e-3,
    binCount: 1200,
    groupCount: 60,
    samplesPerSlit: 100,
  });

  const {
    defaultWavelengthNm, minWavelengthNm, maxWavelengthNm,
    slitWidthM, slitSeparationM, screenDistanceM, screenMinM,
    screenMaxM, binCount, groupCount, samplesPerSlit,
  } = PARAMETERS;
  const apertureStepM = slitWidthM / samplesPerSlit;
  const screenStepM = (screenMaxM - screenMinM) / binCount;
  const binsPerGroup = binCount / groupCount;
  const fieldScale = apertureStepM / (2 * slitWidthM);
  const sourcePositionsM = new Float64Array(2 * samplesPerSlit);

  for (let slit = 0; slit < 2; slit += 1) {
    const centerM = (slit - 0.5) * slitSeparationM;
    for (let source = 0; source < samplesPerSlit; source += 1) {
      const offsetM = (source + 0.5) * apertureStepM - slitWidthM / 2;
      sourcePositionsM[slit * samplesPerSlit + source] = centerM + offsetM;
    }
  }

  function toWavelengthM(wavelengthNm) {
    if (!Number.isFinite(wavelengthNm) || wavelengthNm < minWavelengthNm || wavelengthNm > maxWavelengthNm) {
      throw new RangeError(`波长须在 ${minWavelengthNm}–${maxWavelengthNm} nm 内`);
    }
    return wavelengthNm * 1e-9;
  }

  function screenBinCenterM(bin) {
    return screenMinM + (bin + 0.5) * screenStepM;
  }

  function opticalPathDifference(xM, uM) {
    // 小角度夫琅禾费近似下，相对从 u=0 出发的参考光程。
    return -xM * uM / screenDistanceM;
  }

  function sumOpticalField(xM, wavenumber, start, end) {
    let realSum = 0;
    let imaginarySum = 0;

    for (let source = start; source < end; source += 1) {
      const phase = wavenumber * opticalPathDifference(xM, sourcePositionsM[source]);
      realSum += Math.cos(phase);
      imaginarySum += Math.sin(phase);
    }

    return { real: fieldScale * realSum, imaginary: fieldScale * imaginarySum };
  }

  function sumOpticalIntensity(xM, wavenumber) {
    const { real, imaginary } = sumOpticalField(xM, wavenumber, 0, sourcePositionsM.length);
    return real ** 2 + imaginary ** 2;
  }

  function opticalSlitFields(xM, wavelengthNm = defaultWavelengthNm) {
    const wavenumber = 2 * Math.PI / toWavelengthM(wavelengthNm);
    return {
      left: sumOpticalField(xM, wavenumber, 0, samplesPerSlit),
      right: sumOpticalField(xM, wavenumber, samplesPerSlit, sourcePositionsM.length),
    };
  }

  function opticalIntensity(xM, wavelengthNm = defaultWavelengthNm) {
    const wavenumber = 2 * Math.PI / toWavelengthM(wavelengthNm);
    return sumOpticalIntensity(xM, wavenumber);
  }

  function buildOpticalPattern(wavelengthNm = defaultWavelengthNm) {
    const wavenumber = 2 * Math.PI / toWavelengthM(wavelengthNm);
    const centersM = new Float64Array(binCount);
    const intensities = new Float64Array(binCount);
    const groupShares = new Float64Array(groupCount);
    let totalIntensity = 0;

    for (let bin = 0; bin < binCount; bin += 1) {
      const xM = screenBinCenterM(bin);
      const intensity = sumOpticalIntensity(xM, wavenumber);
      centersM[bin] = xM;
      intensities[bin] = intensity;
      groupShares[Math.floor(bin / binsPerGroup)] += intensity;
      totalIntensity += intensity;
    }

    // 确定性的各组光强份额，便于与同一区间的探测概率比较。
    for (let group = 0; group < groupCount; group += 1) {
      groupShares[group] /= totalIntensity;
    }

    return { wavelengthNm, stepM: screenStepM, centersM, intensities, groupShares };
  }

  function apertureFourierAmplitude(xM, wavenumber) {
    // 单光子横向空间态在两个缝内等幅同相。解析傅里叶变换
    // 在 q=kx/L 处相对于 q=0 的振幅等于 sinc(qa/2) cos(qd/2)。
    const transverseWavenumber = wavenumber * xM / screenDistanceM;
    const slitArgument = transverseWavenumber * slitWidthM / 2;
    const slitTransform = slitArgument === 0 ? 1 : Math.sin(slitArgument) / slitArgument;
    return slitTransform * Math.cos(transverseWavenumber * slitSeparationM / 2);
  }

  function bornAmplitude(xM, wavelengthNm = defaultWavelengthNm) {
    const wavenumber = 2 * Math.PI / toWavelengthM(wavelengthNm);
    return apertureFourierAmplitude(xM, wavenumber);
  }

  function buildBornDistribution(wavelengthNm = defaultWavelengthNm) {
    const wavenumber = 2 * Math.PI / toWavelengthM(wavelengthNm);
    const centersM = new Float64Array(binCount);
    const relativeWeights = new Float64Array(binCount);
    const probabilities = new Float64Array(binCount);
    const cumulative = new Float64Array(binCount);
    const groupProbabilities = new Float64Array(groupCount);
    let totalWeight = 0;

    for (let bin = 0; bin < binCount; bin += 1) {
      const xM = screenBinCenterM(bin);
      const amplitude = apertureFourierAmplitude(xM, wavenumber);
      const weight = amplitude ** 2;
      centersM[bin] = xM;
      relativeWeights[bin] = weight;
      totalWeight += weight;
      cumulative[bin] = totalWeight;
    }

    // 玻恩规则给出探测概率。等宽分箱时共同的区间宽度在归一化时相消。
    for (let bin = 0; bin < binCount; bin += 1) {
      const probability = relativeWeights[bin] / totalWeight;
      probabilities[bin] = probability;
      cumulative[bin] /= totalWeight;
      groupProbabilities[Math.floor(bin / binsPerGroup)] += probability;
    }

    return {
      wavelengthNm,
      stepM: screenStepM,
      centersM,
      relativeWeights,
      probabilities,
      cumulative,
      groupProbabilities,
    };
  }

  function drawUniform(random) {
    const value = random();
    if (typeof value !== "number" || !(value >= 0 && value < 1)) {
      throw new RangeError("随机数须在 [0, 1) 区间内");
    }
    return value;
  }

  function sampleDetection(distribution, random = Math.random) {
    const { cumulative } = distribution;
    const choice = drawUniform(random);
    let lower = 0;
    let upper = cumulative.length - 1;

    // 查找严格大于随机数的首项，跳过累计值相同的零概率区间。
    while (lower < upper) {
      const middle = Math.floor((lower + upper) / 2);
      if (choice < cumulative[middle]) {
        upper = middle;
      } else {
        lower = middle + 1;
      }
    }

    return {
      xM: screenMinM + (lower + drawUniform(random)) * distribution.stepM,
      y: drawUniform(random),
      group: Math.floor(lower / binsPerGroup),
    };
  }

  const physics = Object.freeze({
    PARAMETERS,
    opticalPathDifference,
    opticalSlitFields,
    opticalIntensity,
    buildOpticalPattern,
    bornAmplitude,
    buildBornDistribution,
    sampleDetection,
  });

  if (typeof module === "object" && module.exports) {
    module.exports = physics;
  } else {
    globalThis.DoubleSlitPhysics = physics;
  }
})();
