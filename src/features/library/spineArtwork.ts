export const neutralSpine = "#34363a";

export function dominantSpineColour(pixels: Uint8ClampedArray): string {
  const bins = new Map<number, { count: number; rgb: number[] }>();
  let winner: { count: number; rgb: number[] } | undefined;
  for (let i = 0; i < pixels.length; i += 4) {
    const r = pixels[i], g = pixels[i + 1], b = pixels[i + 2];
    if (pixels[i + 3] < 200 || Math.max(r, g, b) - Math.min(r, g, b) < 24) continue;
    const bucket = (r >> 6) * 16 + (g >> 6) * 4 + (b >> 6);
    const bin = bins.get(bucket) ?? { count: 0, rgb: [0, 0, 0] };
    bin.count++;
    bin.rgb[0] += r;
    bin.rgb[1] += g;
    bin.rgb[2] += b;
    bins.set(bucket, bin);
    if (!winner || bin.count > winner.count) winner = bin;
  }
  return winner && winner.count >= Math.max(4, pixels.length / 400)
    ? "#" + winner.rgb.map(value => Math.round(value / winner.count).toString(16).padStart(2, "0")).join("")
    : neutralSpine;
}

export async function sampleSpineColour(url: string): Promise<string> {
  try {
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.src = url;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 48;
    const context = canvas.getContext("2d");
    if (!context) return neutralSpine;
    // Sample the artwork itself, inset from edges that may include a tray or scan border.
    const x = image.naturalWidth * .1;
    const y = image.naturalHeight * .1;
    context.drawImage(image, x, y, image.naturalWidth - 2 * x, image.naturalHeight - 2 * y, 0, 0, 48, 48);
    return dominantSpineColour(context.getImageData(0, 0, 48, 48).data);
  } catch {
    return neutralSpine;
  }
}
