// Liquid-glass renderer. Two WebGL layers share one background scene (plain white by default):
//   #glass-canvas      (under the page)  draws every `.glass` element
//   #glass-top-canvas  (above the page)  draws every `.glass-top` element (dock, floating buttons) with a translucent body
// Position/size/radius of each element are read from the DOM every frame.
// If WebGL or the shader is unavailable, <html> gets `no-webgl` and CSS draws a backdrop-filter approximation.

const MAX = 16;              // glass elements per layer per frame (first N visible, in DOM order)
const GLASS_DEPTH = 24;      // refraction displacement in px
const REFRACTION = 1.48;
const EDGE_WIDTH = 10;
const HIGHLIGHT = 0.18;
const TOP_OPACITY = 0.5;     // body opacity of the top layer, so content under the dock stays faintly visible

const vertexSource = `
attribute vec2 position;
void main() { gl_Position = vec4(position, 0.0, 1.0); }`;

const fragmentSource = `
precision highp float;
uniform sampler2D photo;
uniform vec2 screen;
uniform vec2 imageSize;
uniform float pixelRatio;
uniform float overlay;
uniform vec4 boxes[${MAX}];
uniform vec2 shapes[${MAX}];
uniform float alphas[${MAX}];

vec3 backgroundAt(vec2 p) {
  float scale = max(screen.x / imageSize.x, screen.y / imageSize.y);
  vec2 uv = (p - screen * 0.5) / (imageSize * scale) + 0.5;
  return texture2D(photo, clamp(uv, 0.001, 0.999)).rgb;
}

float shapeDistance(vec2 p, vec2 halfSize, vec2 shape) {
  if (shape.x > 0.5) {
    return (length(p / halfSize) - 1.0) * min(halfSize.x, halfSize.y);
  }
  float r = min(shape.y, min(halfSize.x, halfSize.y));
  vec2 q = abs(p) - halfSize + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

void main() {
  vec2 p = vec2(gl_FragCoord.x / pixelRatio, screen.y - gl_FragCoord.y / pixelRatio);
  vec3 color = backgroundAt(p);
  float cover = 0.0;

  for (int i = 0; i < ${MAX}; i++) {
    vec4 box = boxes[i];
    if (box.z < 1.0 || box.w < 1.0 || alphas[i] < 0.01) continue;

    vec2 halfSize = box.zw * 0.5;
    vec2 local = p - box.xy - halfSize;
    float d = shapeDistance(local, halfSize, shapes[i]);

    if (d < 1.0) {
      vec2 gradient = vec2(
        shapeDistance(local + vec2(0.5, 0.0), halfSize, shapes[i]) - shapeDistance(local - vec2(0.5, 0.0), halfSize, shapes[i]),
        shapeDistance(local + vec2(0.0, 0.5), halfSize, shapes[i]) - shapeDistance(local - vec2(0.0, 0.5), halfSize, shapes[i])
      );
      vec2 outward = gradient / max(length(gradient), 0.0001);
      float depth = max(-d, 0.0);
      float width = min(${EDGE_WIDTH}.0, min(halfSize.x, halfSize.y) * 0.45);
      float t = clamp(depth / width, 0.0, 1.0);
      float arc = sqrt(max(0.025, 2.0 * t - t * t));
      float slope = min(3.0, 0.8 * (1.0 - t) / arc);
      vec2 dome = local / halfSize * 0.055;
      vec3 normal = normalize(vec3(outward * slope + dome, 1.0));

      vec3 ray = refract(vec3(0.0, 0.0, -1.0), normal, 1.0 / ${REFRACTION});
      vec2 displacement = ray.xy / max(-ray.z, 0.35) * ${GLASS_DEPTH}.0;
      vec3 glass = backgroundAt(p + displacement);

      float fresnel = pow(1.0 - max(normal.z, 0.0), 3.0);
      glass = mix(glass, vec3(0.86, 0.92, 1.0), 0.03 + fresnel * 0.2);

      vec3 light = normalize(vec3(-0.5, -0.9, 0.8));
      vec3 halfVector = normalize(light + vec3(0.0, 0.0, 1.0));
      float specular = pow(max(dot(normal, halfVector), 0.0), 28.0);
      float upper = max(dot(outward, normalize(vec2(-0.4, -1.0))), 0.0);
      float lower = max(dot(outward, normalize(vec2(0.4, 1.0))), 0.0);
      float rim = exp(-depth / 1.3);
      float soft = exp(-depth / 5.0);

      // On a white scene the edge must be shaded (not only lit) to read as glass.
      glass *= 1.0 - 0.025 * soft - 0.05 * soft * lower - 0.02 * fresnel;
      glass += vec3(0.93, 0.97, 1.0) * (specular * ${HIGHLIGHT} + rim * (0.05 + 0.2 * upper));

      float k = (1.0 - smoothstep(-0.65, 0.65, d)) * alphas[i];
      color = mix(color, glass, k);
      cover = max(cover, k);
    }
  }
  if (overlay > 0.5) {
    float a = cover * ${TOP_OPACITY.toFixed(2)};
    gl_FragColor = vec4(color * a, a);   // premultiplied alpha
  } else {
    gl_FragColor = vec4(color, 1.0);
  }
}`;

function fail(reason) {
  document.documentElement.classList.add('no-webgl');
  document.getElementById('glass-canvas')?.remove();
  document.getElementById('glass-top-canvas')?.remove();
  console.warn('Liquid glass disabled:', reason);
  return false;
}

function makeLayer(canvas, className, overlay) {
  const gl = canvas.getContext('webgl', { alpha: overlay, premultipliedAlpha: true, antialias: false });
  if (!gl) throw new Error('WebGL unavailable');
  const compile = (type, src) => {
    const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  };
  const program = gl.createProgram();
  gl.attachShader(program, compile(gl.VERTEX_SHADER, vertexSource));
  gl.attachShader(program, compile(gl.FRAGMENT_SHADER, fragmentSource));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);
  const pos = gl.getAttribLocation(program, 'position');
  gl.enableVertexAttribArray(pos); gl.vertexAttribPointer(pos, 2, gl.FLOAT, false, 0, 0);
  const U = (n) => gl.getUniformLocation(program, n);
  const u = { screen: U('screen'), image: U('imageSize'), ratio: U('pixelRatio'), overlay: U('overlay'), boxes: U('boxes[0]'), shapes: U('shapes[0]'), alphas: U('alphas[0]') };
  const live = document.getElementsByClassName(className);
  const radii = new WeakMap();
  const boxes = new Float32Array(MAX * 4); const shapes = new Float32Array(MAX * 2); const alphas = new Float32Array(MAX);

  return {
    upload(scene, w, h) {
      gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, scene);
      for (const [k, v] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
      gl.uniform2f(u.image, w, h); gl.uniform1f(u.overlay, overlay ? 1 : 0);
    },
    draw(page) {
      const W = innerWidth; const H = innerHeight; const dpr = Math.min(devicePixelRatio || 1, 2);
      const pw = Math.round(W * dpr); const ph = Math.round(H * dpr);
      if (canvas.width !== pw || canvas.height !== ph) { canvas.width = pw; canvas.height = ph; }
      gl.viewport(0, 0, pw, ph);
      gl.uniform2f(u.screen, W, H); gl.uniform1f(u.ratio, pw / W);
      boxes.fill(0); alphas.fill(0);
      const pageOpacity = page ? Number(getComputedStyle(page).opacity) : 1;
      let n = 0;
      for (const el of live) {
        if (n >= MAX) break;
        const r = el.getBoundingClientRect();
        if (r.width < 2 || r.height < 2 || r.bottom < 0 || r.top > H || r.right < 0 || r.left > W) continue;
        let meta = radii.get(el);
        if (!meta || meta.w !== r.width || meta.h !== r.height) {
          meta = { w: r.width, h: r.height, radius: parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0, ellipse: el.dataset.shape === 'ellipse' ? 1 : 0 };
          radii.set(el, meta);
        }
        boxes.set([r.x, r.y, r.width, r.height], n * 4);
        shapes.set([meta.ellipse, meta.radius], n * 2);
        alphas[n] = !overlay && page && page.contains(el) ? pageOpacity : 1;
        n++;
      }
      gl.uniform4fv(u.boxes, boxes); gl.uniform2fv(u.shapes, shapes); gl.uniform1fv(u.alphas, alphas);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    },
  };
}

/** Soft light colour scene by default. Pass an image URL (CORS-enabled) to refract a photo instead. */

/** Real per-element glass: an SVG displacement filter used as backdrop-filter, so the button itself refracts what is behind it. */
function injectGlassFilter() {
  if (document.getElementById('lg-filter')) return;
  const map = `<svg xmlns='http://www.w3.org/2000/svg' width='200' height='100' viewBox='0 0 200 100' preserveAspectRatio='none'>
    <defs>
      <linearGradient id='l' x1='0' x2='1'><stop offset='0' stop-color='rgb(255,128,128)'/><stop offset='1' stop-color='rgb(128,128,128)'/></linearGradient>
      <linearGradient id='r' x1='0' x2='1'><stop offset='0' stop-color='rgb(128,128,128)'/><stop offset='1' stop-color='rgb(0,128,128)'/></linearGradient>
      <linearGradient id='t' x1='0' y1='0' x2='0' y2='1'><stop offset='0' stop-color='rgb(128,255,128)'/><stop offset='1' stop-color='rgb(128,128,128)'/></linearGradient>
      <linearGradient id='b' x1='0' y1='0' x2='0' y2='1'><stop offset='0' stop-color='rgb(128,128,128)'/><stop offset='1' stop-color='rgb(128,0,128)'/></linearGradient>
    </defs>
    <rect width='200' height='100' fill='rgb(128,128,128)'/>
    <rect x='0' width='24' height='100' fill='url(#l)'/><rect x='176' width='24' height='100' fill='url(#r)'/>
    <rect y='0' width='200' height='22' fill='url(#t)' opacity='.85'/><rect y='78' width='200' height='22' fill='url(#b)' opacity='.85'/>
  </svg>`;
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('width', '0'); svg.setAttribute('height', '0'); svg.setAttribute('aria-hidden', 'true'); svg.style.position = 'absolute';
  svg.innerHTML = `<filter id='lg-filter' x='0' y='0' width='100%' height='100%' color-interpolation-filters='sRGB'>
    <feImage href="data:image/svg+xml;utf8,${encodeURIComponent(map)}" x='0' y='0' width='100%' height='100%' preserveAspectRatio='none' result='map'/>
    <feDisplacementMap in='SourceGraphic' in2='map' scale='34' xChannelSelector='R' yChannelSelector='G'/>
  </filter>`;
  document.body.prepend(svg);
}

export function initGlass(imageUrl = null) {
  injectGlassFilter();
  return fail('shader layer disabled: glass is drawn by the elements themselves'); // big panels are plain frosted CSS glass, no canvas
  const main = document.getElementById('glass-canvas');
  const top = null; document.getElementById('glass-top-canvas')?.remove(); // floating pills and the dock are plain frosted CSS surfaces now
  let layers;
  try { layers = [main && makeLayer(main, 'glass', false), top && makeLayer(top, 'glass-top', true)].filter(Boolean); }
  catch (e) { return fail(e.message); }

  const page = document.getElementById('page');
  function start(scene, w, h) {
    for (const l of layers) l.upload(scene, w, h);
    document.documentElement.classList.add('webgl-ready');
    (function frame() {
      requestAnimationFrame(frame);
      if (document.hidden) return;
      for (const l of layers) l.draw(page);
    })();
  }
  const white = () => { // quiet neutral scene: a faint tone shift, no colour blobs
    const W = 1600; const H = 1000; const c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d');
    x.fillStyle = '#f4f9fc'; x.fillRect(0, 0, W, H);
    const bg = x.createLinearGradient(0, 0, W, H); bg.addColorStop(0, '#f6f9fb'); bg.addColorStop(1, '#e9eff5'); x.fillStyle = bg; x.fillRect(0, 0, W, H);
    start(c, W, H);
  };
  if (!imageUrl) { white(); return true; }
  const img = new Image(); img.crossOrigin = 'anonymous';
  img.onload = () => start(img, img.naturalWidth, img.naturalHeight);
  img.onerror = white;
  img.src = imageUrl;
  return true;
}
