/** The side the logo is drawn at to read its colours: enough to judge contrast, cheap to scan. */
const SIDE = 64;

/**
 * The chosen logo's pixels, drawn in the browser at 64 px (AIV-P1-291), four bytes a pixel; null when the browser
 * cannot draw it. An SVG is drawn as an image, so it runs nothing.
 */
export async function logoPixels(file: Blob): Promise<Uint8ClampedArray | null> {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = SIDE;
    canvas.height = SIDE;
    const context = canvas.getContext('2d');
    if (!context) return null;
    context.drawImage(image, 0, 0, SIDE, SIDE);
    return context.getImageData(0, 0, SIDE, SIDE).data;
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}
