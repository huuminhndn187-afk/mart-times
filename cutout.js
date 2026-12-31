// Tách người khỏi nền ngay trên máy bằng MediaPipe. Ảnh không gửi đi đâu; chỉ tải thư viện ở lần đầu dùng.
const LIB = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
const MODEL = 'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite';
let ready = null;
function load() {
  return (ready ||= (async () => {
    const { FilesetResolver, ImageSegmenter } = await import(`${LIB}/vision_bundle.mjs`);
    const files = await FilesetResolver.forVisionTasks(`${LIB}/wasm`);
    return ImageSegmenter.createFromOptions(files, { baseOptions: { modelAssetPath: MODEL, delegate: 'CPU' }, runningMode: 'IMAGE', outputConfidenceMasks: true, outputCategoryMask: false });
  })().catch((e) => { ready = null; throw e; }));
}

// Trung bình trong ô vuông bán kính r
function blur(a, w, h, r) {
  const t = new Float32Array(a.length), o = new Float32Array(a.length);
  const pass = (src, dst, n, m, step, jump) => {
    for (let j = 0; j < m; j++) {
      let s = 0, c = 0; const at = j * jump;
      for (let i = 0; i < Math.min(r, n); i++) { s += src[at + i * step]; c++; }
      for (let i = 0; i < n; i++) {
        if (i + r < n) { s += src[at + (i + r) * step]; c++; }
        if (i - r - 1 >= 0) { s -= src[at + (i - r - 1) * step]; c--; }
        dst[at + i * step] = s / c;
      }
    }
  };
  pass(a, t, w, h, 1, w); pass(t, o, h, w, w, 1);
  return o;
}
// Lọc có dẫn hướng: kéo mép mặt nạ bám theo mép thật của tóc và áo
function refine(gray, mask, w, h, r, eps) {
  const mul = (a, b) => a.map((v, i) => v * b[i]);
  const mI = blur(gray, w, h, r), mP = blur(mask, w, h, r), cIP = blur(mul(gray, mask), w, h, r), cII = blur(mul(gray, gray), w, h, r);
  const A = new Float32Array(gray.length), B = new Float32Array(gray.length);
  for (let i = 0; i < A.length; i++) { A[i] = (cIP[i] - mI[i] * mP[i]) / (cII[i] - mI[i] * mI[i] + eps); B[i] = mP[i] - A[i] * mI[i]; }
  const a = blur(A, w, h, r), b = blur(B, w, h, r);
  return gray.map((v, i) => a[i] * v + b[i]);
}

// Trả về canvas nền trong suốt, đã cắt gọn quanh đầu và vai. Báo lỗi nếu không thấy người.
export async function cutPerson(image) {
  const seg = await load();
  const k = Math.min(1, 720 / Math.max(image.width, image.height)), w = Math.round(image.width * k), h = Math.round(image.height * k);
  const c = Object.assign(document.createElement('canvas'), { width: w, height: h }), g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(image, 0, 0, w, h);
  const res = seg.segment(c), m = res.confidenceMasks.at(-1), raw = m.getAsFloat32Array().slice(), mw = m.width, mh = m.height;
  res.close?.();
  const full = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const fx = Math.max(0, Math.min(mw - 1, ((x + 0.5) * mw) / w - 0.5)), fy = Math.max(0, Math.min(mh - 1, ((y + 0.5) * mh) / h - 0.5));
    const x0 = fx | 0, y0 = fy | 0, x1 = Math.min(mw - 1, x0 + 1), y1 = Math.min(mh - 1, y0 + 1), u = fx - x0, v = fy - y0;
    full[y * w + x] = (raw[y0 * mw + x0] * (1 - u) + raw[y0 * mw + x1] * u) * (1 - v) + (raw[y1 * mw + x0] * (1 - u) + raw[y1 * mw + x1] * u) * v;
  }
  const img = g.getImageData(0, 0, w, h), px = img.data, gray = new Float32Array(w * h);
  for (let i = 0; i < gray.length; i++) gray[i] = (px[i * 4] * 0.299 + px[i * 4 + 1] * 0.587 + px[i * 4 + 2] * 0.114) / 255;
  const fine = refine(gray, full, w, h, Math.max(3, Math.round(Math.min(w, h) / 90)), 2e-3);
  const alpha = new Float32Array(w * h);
  for (let i = 0; i < alpha.length; i++) { const t = Math.max(0, Math.min(1, (fine[i] - 0.45) / 0.4)); alpha[i] = t * t * (3 - 2 * t); }
  // Chỉ giữ mảng lớn nhất, bỏ các đốm rời
  const id = new Int32Array(w * h); let best = 0, bestN = 0, n = 0;
  for (let s = 0; s < id.length; s++) if (!id[s] && alpha[s] > 0.08) {
    const st = [s]; id[s] = ++n; let cnt = 0;
    while (st.length) { const i = st.pop(), x = i % w; cnt++; for (const j of [x ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) if (j >= 0 && j < id.length && !id[j] && alpha[j] > 0.08) { id[j] = n; st.push(j); } }
    if (cnt > bestN) { bestN = cnt; best = n; }
  }
  if (bestN < w * h * 0.04) throw new Error('no person');
  let x0 = w, x1 = 0, y0 = h, y1 = 0;
  for (let i = 0; i < id.length; i++) {
    const a = id[i] === best ? alpha[i] : 0; px[i * 4 + 3] = Math.round(a * 255);
    if (a > 0.5) { const x = i % w, y = (i / w) | 0; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  }
  g.putImageData(img, 0, 0);
  // Ảnh toàn thân: chỉ lấy từ đầu tới ngực
  const bw = x1 - x0 + 1, bh = Math.min(y1 - y0 + 1, Math.round(bw * 1.25)), r = Math.min(1, 420 / Math.max(bw, bh));
  const out = Object.assign(document.createElement('canvas'), { width: Math.round(bw * r), height: Math.round(bh * r) });
  out.getContext('2d').drawImage(c, x0, y0, bw, bh, 0, 0, out.width, out.height);
  return out;
}
