// Browser only. Helpers for the bulk photo upload (see components/BulkPhotoModal.web.js).
// The output matches PhotoUploader.web.js: a 320 x 400 JPEG data URI, cropped with the same default framing,
// and under the 700,000-character limit the Firestore rules allow. Keep these numbers in step with that file.

export const MAX_PHOTOS = 300;

const OUT_W = 320;
const OUT_H = 400;
const MAX_FILE = 5 * 1024 * 1024;
const MAX_CHARS = 700000;
const TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const EXT = /\.(jpe?g|png|webp)$/i;
const NO_RE = /^[0-9]{2}-[0-9]{5}$/;

// "24-66298.jpg" -> "24-66298". Returns '' when the file name is not a student number.
export function studentNoFromFile(name) {
  const base = String(name || '').replace(EXT, '').trim();
  return NO_RE.test(base) ? base : '';
}

// Returns a message when the file cannot be used, or '' when it can.
export function fileProblem(file) {
  if (!TYPES.includes(file.type)) return 'Not a JPG, PNG or WEBP image.';
  if (file.size > MAX_FILE) return 'Larger than 5 MB.';
  return '';
}

// Crops the picture to the ID's portrait frame and returns it as a JPEG data URI.
// Same default framing as the single photo upload: centred, a little above the middle.
export function toPhotoUri(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const im = new Image();
    im.onload = () => {
      URL.revokeObjectURL(url);
      try {
        const c = document.createElement('canvas');
        c.width = OUT_W;
        c.height = OUT_H;
        const ctx = c.getContext('2d');
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, OUT_W, OUT_H);
        const scale = Math.max(OUT_W / im.width, OUT_H / im.height);
        const dw = im.width * scale;
        const dh = im.height * scale;
        ctx.drawImage(im, -(dw - OUT_W) * 0.5, -(dh - OUT_H) * 0.35, dw, dh);
        let uri = '';
        for (const q of [0.82, 0.7, 0.6, 0.5]) {
          uri = c.toDataURL('image/jpeg', q);
          if (uri.length <= MAX_CHARS) break;
        }
        if (uri.length > MAX_CHARS) reject(new Error('Still too large after resizing.'));
        else resolve(uri);
      } catch (e) {
        reject(e);
      }
    };
    im.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Not a valid image.')); };
    im.src = url;
  });
}
