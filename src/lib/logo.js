// Prepares a school's uploaded logo so it shows up bold and clear everywhere (sidebar, report cards, ID cards, parent page):
//  1. trims the empty white or see-through space around it, so the logo fills its box
//  2. keeps it sharp (up to 512 px, not 200 px), so it prints crisply on report cards
//  3. gives the colours a small lift (a touch more contrast and colour), so faint logos read clearly
// Returns a data URL (PNG keeps see-through backgrounds; very detailed logos fall back to WebP to stay small).

const MAX = 512;
const LIMIT = 700000; // characters of data URL, safely under the server's upload size

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read this file. Try another image.'));
    reader.onload = () => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('This file is not an image we can read. Use a PNG or JPG.'));
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

// The box around everything that is not blank (blank = see-through or almost white)
function contentBox(ctx, w, h) {
  const d = ctx.getImageData(0, 0, w, h).data;
  let top = h, left = w, right = -1, bottom = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (d[i + 3] < 24) continue; // see-through
      if (d[i] > 242 && d[i + 1] > 242 && d[i + 2] > 242) continue; // white background
      if (x < left) left = x;
      if (x > right) right = x;
      if (y < top) top = y;
      if (y > bottom) bottom = y;
    }
  }
  if (right < 0) return { x: 0, y: 0, w, h }; // all blank (or all white): keep as it is
  return { x: left, y: top, w: right - left + 1, h: bottom - top + 1 };
}

export async function prepareLogo(file) {
  if (!file) throw new Error('Choose an image file.');
  const img = await loadImage(file);
  // 1. read the image at a workable size
  const s0 = Math.min(1, 1600 / Math.max(img.width, img.height));
  const w0 = Math.max(1, Math.round(img.width * s0)), h0 = Math.max(1, Math.round(img.height * s0));
  const a = document.createElement('canvas');
  a.width = w0; a.height = h0;
  const actx = a.getContext('2d', { willReadFrequently: true });
  actx.drawImage(img, 0, 0, w0, h0);
  // 2. trim the empty space, leaving a thin margin (4%) so edges don't touch the frame
  const box = contentBox(actx, w0, h0);
  const pad = Math.round(Math.max(box.w, box.h) * 0.04);
  const sx = Math.max(0, box.x - pad), sy = Math.max(0, box.y - pad);
  const sw = Math.min(w0 - sx, box.w + pad * 2), sh = Math.min(h0 - sy, box.h + pad * 2);
  // 3. draw at up to 512 px with a small colour lift
  const make = max => {
    const sc = Math.min(1, max / Math.max(sw, sh));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(sw * sc)); c.height = Math.max(1, Math.round(sh * sc));
    const ctx = c.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    if ('filter' in ctx) ctx.filter = 'contrast(1.12) saturate(1.15)';
    ctx.drawImage(a, sx, sy, sw, sh, 0, 0, c.width, c.height);
    return c;
  };
  for (const max of [MAX, 384, 256]) {
    const c = make(max);
    const png = c.toDataURL('image/png');
    if (png.length <= LIMIT) return png;
    const webp = c.toDataURL('image/webp', 0.92);
    if (webp.startsWith('data:image/webp') && webp.length <= LIMIT) return webp;
  }
  return make(200).toDataURL('image/png');
}
