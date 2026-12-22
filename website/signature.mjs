// Signature preparation and page geometry are shared by the browser and Android.
export function cleanSignaturePixels(data, width, height, removePaper = true) {
  const output = new Uint8ClampedArray(data);
  const border = [];
  const step = Math.max(1, Math.floor(Math.max(width, height) / 160));
  for (let y = 0; y < height; y += step) {
    for (let x = 0; x < width; x += step) {
      if (x >= step && x < width - step && y >= step && y < height - step) continue;
      const i = 4 * (y * width + x);
      border.push([data[i], data[i + 1], data[i + 2], data[i + 3]]);
    }
  }
  const opaque = border.filter(p => p[3] > 230);
  const bright = opaque.filter(p => Math.min(...p.slice(0, 3)) >= 145);
  const paper = removePaper && opaque.length >= border.length * .55 && bright.length >= opaque.length * .55
    ? [0, 1, 2].map(c => {
      const sorted = bright.map(p => p[c]).sort((a, b) => a - b);
      return sorted[Math.floor(sorted.length * .5)];
    }) : null;
  let minX = width, minY = height, maxX = -1, maxY = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = 4 * (y * width + x);
      if (paper && output[i + 3]) {
        // Estimate ink coverage from contrast against the sampled light paper.
        // Un-composite the paper color to avoid pale halos on colored pages.
        const coverage = Math.max(...paper.map((bg, c) => Math.max(0, (bg - output[i + c]) / Math.max(1, bg))));
        if (coverage <= .09) {
          output[i + 3] = 0;
        } else {
          const opacity = Math.min(1, (coverage - .045) / .80);
          for (let c = 0; c < 3; c++) {
            output[i + c] = Math.max(0, Math.min(255, (output[i + c] - paper[c] * (1 - opacity)) / opacity));
          }
          output[i + 3] = Math.round(output[i + 3] * opacity);
        }
      }
      if (output[i + 3] < 9) output[i + 3] = 0;
      if (output[i + 3] > 0) {
        minX = Math.min(x, minX); minY = Math.min(y, minY);
        maxX = Math.max(x, maxX); maxY = Math.max(y, maxY);
      }
    }
  }
  if (maxX < minX) return null;
  const cropWidth = maxX - minX + 1, cropHeight = maxY - minY + 1;
  const pixels = new Uint8ClampedArray(cropWidth * cropHeight * 4);
  for (let y = 0; y < cropHeight; y++) {
    const start = ((minY + y) * width + minX) * 4;
    pixels.set(output.subarray(start, start + cropWidth * 4), y * cropWidth * 4);
  }
  return { pixels, width: cropWidth, height: cropHeight, minX, minY, paperRemoved: !!paper };
}

export function fitPlacement(placement, aspect, pageAspect) {
  const heightPerWidth = pageAspect / aspect;
  const maxWidth = Math.min(1, 1 / heightPerWidth);
  const width = Math.max(Math.min(.01, maxWidth), Math.min(maxWidth, placement.width));
  const height = width * heightPerWidth;
  return {
    width,
    x: Math.max(0, Math.min(1 - width, placement.x)),
    y: Math.max(0, Math.min(Math.max(0, 1 - height), placement.y))
  };
}
