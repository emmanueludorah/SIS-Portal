// Shrink the photo on the phone before upload (fast on slow networks)
export function shrinkPhoto(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read this photo.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('This file is not a photo.'));
      img.onload = () => {
        const scale = Math.min(360 / img.width, 440 / img.height, 1);
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(img.width * scale));
        c.height = Math.max(1, Math.round(img.height * scale));
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        resolve(c.toDataURL('image/jpeg', 0.85));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

// A square 512px PNG app icon from the school logo (logo centred on white with a margin),
// used as the parent app's Home Screen icon
export function makeAppIcon(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onerror = () => reject(new Error('Could not read the logo.'));
    img.onload = () => {
      const size = 512, box = size * 0.76, r = Math.min(box / img.naturalWidth, box / img.naturalHeight);
      const w = img.naturalWidth * r, h = img.naturalHeight * r;
      const c = document.createElement('canvas');
      c.width = c.height = size;
      const g = c.getContext('2d');
      g.fillStyle = '#FFFFFF';
      g.fillRect(0, 0, size, size);
      g.imageSmoothingQuality = 'high';
      g.drawImage(img, (size - w) / 2, (size - h) / 2, w, h);
      resolve(c.toDataURL('image/png'));
    };
    img.src = src;
  });
}
