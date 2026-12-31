// Làm đẹp bằng WebGL. Khung ngắm và ảnh chụp dùng chung một công thức nên ra giống nhau.
export const SLIDERS = [
  ['smooth', 'Mịn da', 0], ['white', 'Trắng da', 0], ['rosy', 'Hồng hào', 0],
  ['bright', 'Độ sáng', -50], ['contrast', 'Tương phản', 0], ['sat', 'Rực màu', -50], ['warm', 'Tông ấm', -50], ['sharp', 'Độ nét', 0],
];
const look = (smooth, white, rosy, bright, contrast, sat, warm, sharp) => ({ smooth, white, rosy, bright, contrast, sat, warm, sharp });
export const LOOKS = {
  none: ['Gốc', look(0, 0, 0, 0, 0, 0, 0, 0)],
  natural: ['Tự nhiên', look(50, 30, 15, 4, 6, 5, 0, 15)],
  white: ['Trắng sáng', look(80, 65, 30, 15, 22, 8, -3, 12)],
  rosy: ['Hồng hào', look(60, 45, 60, 6, 6, 6, 0, 10)],
  clear: ['Trong trẻo', look(0, 0, 0, 7, 22, 15, 0, 35)],
  warm: ['Ấm áp', look(30, 10, 10, 5, 12, 8, 30, 15)],
  vivid: ['Rực rỡ', look(0, 0, 0, 4, 25, 40, 4, 30)],
  night: ['Ban đêm', look(25, 10, 0, 45, 8, 10, 0, 0)],
};
export const isPlain = (v) => !v.lips && SLIDERS.every(([k]) => !v[k]);

const VERT = 'attribute vec2 p;varying vec2 q;void main(){q=p*.5+.5;gl_Position=vec4(p,0.,1.);}';
const FRAG = `precision highp float;
varying vec2 q; uniform sampler2D t; uniform vec4 r; uniform vec2 px; uniform vec4 mouth;
uniform float smooth_, white, rosy, bright, contrast, sat, warm, sharp, lips;
float luma(vec3 c){return dot(c,vec3(.299,.587,.114));}
vec3 at(vec2 o){return texture2D(t,r.xy+vec2(q.x,1.-q.y)*r.zw+o).rgb;}
void main(){
  vec3 o=at(vec2(0.)), c=o, b=o;
  // Làm mịn nhưng giữ viền: điểm lân cận khác màu nhiều thì ít ảnh hưởng
  bool face=smooth_+white+rosy+lips>0.;
  if(face){
    vec3 s=o; float n=1.;
    for(int i=1;i<=28;i++){
      float f=float(i), a=f*2.39996, k=sqrt(f/28.);
      vec3 x=at(vec2(cos(a),sin(a))*k*px*9.);
      float d=length(x-o), w=exp(-d*d*55.)*(1.-.45*k);
      s+=x*w; n+=w;
    }
    b=s/n;
  }
  // Vùng da nhận theo màu (CbCr)
  float y=luma(b);
  vec2 u=vec2((b.b-y)*.564+.5,(b.r-y)*.713+.5);
  float skin=(1.-smoothstep(.6,1.12,length((u-vec2(.42,.625))/vec2(.085,.058))))*smoothstep(.12,.28,y);
  // Môi: đỏ nhưng không ngả vàng như da (g gần bằng b)
  float lo=min(b.g,b.b), span=max(b.r-lo,.001), rel=span/max(b.r,.01);
  float lip=face?(1.-smoothstep(.04,.14,(b.g-b.b)/span))*smoothstep(.3,.4,rel)*(1.-smoothstep(.62,.75,rel))*smoothstep(.2,.35,b.r):0.;
  float rosySkin=skin*(1.-lip);
  lip*=mouth.z>0.?1.-smoothstep(.95,1.3,length((vec2(q.x,1.-q.y)-mouth.xy)/mouth.zw)):0.;
  c=mix(c,b+(o-b)*.18,smooth_*skin);
  vec3 e=(at(vec2(px.x,0.))+at(vec2(-px.x,0.))+at(vec2(0.,px.y))+at(vec2(0.,-px.y)))*.25;
  c+=(o-e)*sharp*2.*(1.-skin*smooth_);
  c=clamp(c,0.,1.);
  // Trắng da: nâng sáng theo đường cong log, giảm nhẹ sắc vàng
  float beta=1.+white*2.2;
  if(white>0.){
    vec3 l=log(c*(beta-1.)+1.)/log(beta);
    l=mix(l,vec3(luma(l)),.06*white); l.b-=.02*white;
    c=mix(c,l,skin*.96+.04);
  }
  c+=vec3(.075,-.008,.0)*rosy*rosySkin;
  c=pow(clamp(c,0.,1.),vec3(1./(1.+bright*.9)));
  c=mix(c,c*c*(3.-2.*c),contrast);
  c=mix(vec3(luma(c)),c,1.+sat);
  c+=vec3(.12,.02,-.12)*warm;
  if(face){
    // Tắt: trả lại đúng sắc môi gốc, chỉ sáng theo khuôn mặt. Bật: tô hồng nhẹ
    vec3 real=o*(luma(c)/max(luma(o),.02));
    c=mix(c,real,lip);
    c=mix(c,c*vec3(1.04,.76,.84),lip*lips*.5);
  }
  gl_FragColor=vec4(clamp(c,0.,1.),1.);
}`;

/* Tìm miệng trên ảnh thu nhỏ: cụm màu môi nằm ngang, ở giữa khuôn mặt. Trả về elip theo tỷ lệ 0..1, hoặc null */
export function findMouth(px, w, h) {
  const kind = new Uint8Array(w * h); // 1 da, 2 môi
  for (let i = 0; i < kind.length; i++) {
    const r = px[i * 4], g = px[i * 4 + 1], b = px[i * 4 + 2], span = r - Math.min(g, b);
    if (r < 60 || span < r * 0.2 || span > r * 0.72) continue;
    const hue = (g - b) / span;
    kind[i] = hue < 0.07 && span > r * 0.34 ? 2 : hue > -0.15 && hue < 0.62 ? 1 : 0;
  }
  const seen = new Uint8Array(w * h);
  const blob = (start, ok) => {
    const stack = [start], c = { n: 0, x0: w, x1: 0, y0: h, y1: 0 }; seen[start] = 1;
    while (stack.length) {
      const i = stack.pop(), x = i % w, y = (i / w) | 0;
      c.n++; c.x0 = Math.min(c.x0, x); c.x1 = Math.max(c.x1, x); c.y0 = Math.min(c.y0, y); c.y1 = Math.max(c.y1, y);
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) if (j >= 0 && j < seen.length && !seen[j] && ok(kind[j])) { seen[j] = 1; stack.push(j); }
    }
    return c;
  };
  let face = null;
  for (let i = 0; i < kind.length; i++) if (kind[i] && !seen[i]) { const c = blob(i, (k) => k > 0); if (!face || c.n > face.n) face = c; }
  if (!face || face.n < w * h * 0.015) return null;
  seen.fill(0);
  const fw = face.x1 - face.x0 + 1, found = [];
  for (let i = 0; i < kind.length; i++) if (kind[i] === 2 && !seen[i]) {
    const c = blob(i, (k) => k === 2), bw = c.x1 - c.x0 + 1, bh = c.y1 - c.y0 + 1, cx = (c.x0 + c.x1) / 2;
    if (cx < face.x0 + fw * 0.2 || cx > face.x1 - fw * 0.2 || c.y0 < face.y0 || c.y1 > face.y1) continue;
    if (bw < fw * 0.12 || bw > fw * 0.6 || bw < bh * 1.35 || c.n < bw * bh * 0.4) continue;
    found.push({ x: cx, y: (c.y0 + c.y1) / 2, bw, bh, n: c.n });
  }
  // Mũi cũng có thể lọt vào: miệng rộng hơn, và nằm thấp hơn khi hai cụm gần bằng nhau
  const m = found.sort((a, b) => b.bw * (1 + b.y / h) - a.bw * (1 + a.y / h))[0];
  return m ? { x: (m.x + 0.5) / w, y: (m.y + 0.5) / h, rx: (m.bw * 0.58) / w, ry: (m.bh * 0.68) / h } : null;
}

export class Beauty {
  constructor(canvas) {
    this.canvas = canvas; this.ok = false;
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.ok = false; });
    canvas.addEventListener('webglcontextrestored', () => this.setup());
    this.setup();
  }
  setup() {
    const gl = (this.gl ||= this.canvas.getContext('webgl', { alpha: false, antialias: false }));
    if (!gl) return;
    const prog = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]]) {
      const sh = gl.createShader(type); gl.shaderSource(sh, src); gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) return console.error(gl.getShaderInfoLog(sh));
      gl.attachShader(prog, sh);
    }
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return console.error(gl.getProgramInfoLog(prog));
    gl.useProgram(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const p = gl.getAttribLocation(prog, 'p'); gl.enableVertexAttribArray(p); gl.vertexAttribPointer(p, 2, gl.FLOAT, false, 0, 0);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR);
    this.at = (n) => gl.getUniformLocation(prog, n);
    this.loc = Object.fromEntries(['r', 'px', 'lips', 'mouth', ...SLIDERS.map(([k]) => k)].map((k) => [k, this.at(k === 'smooth' ? 'smooth_' : k)]));
    this.ok = true;
  }
  // crop: vùng lấy trên khung hình gốc, tính bằng điểm ảnh
  render(src, sw, sh, crop, w, h, v) {
    const { gl, loc, canvas } = this;
    if (!this.ok || gl.isContextLost()) return false;
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    gl.viewport(0, 0, w, h);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, src);
    gl.uniform4f(loc.r, crop.x / sw, crop.y / sh, crop.w / sw, crop.h / sh);
    // Bước lấy mẫu theo cỡ khung cắt, để bản xem trước nhỏ và ảnh lớn mịn như nhau
    const step = Math.min(crop.w, crop.h) / 1000;
    gl.uniform2f(loc.px, step / sw, step / sh);
    for (const [k] of SLIDERS) gl.uniform1f(loc[k], (v[k] || 0) / 100);
    gl.uniform1f(loc.lips, v.lips ? 1 : 0);
    const m = v.mouth; gl.uniform4f(loc.mouth, m ? m.x : 0, m ? m.y : 0, m ? m.rx : 0, m ? m.ry : 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return true;
  }
}
