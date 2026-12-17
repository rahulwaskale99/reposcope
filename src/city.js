// Orthographic renderer. A depth-sorted stack of shaded cuboids also serves as the picking mesh.
class City {
  constructor(canvas, select) {
    this.el = canvas;
    this.ctx = canvas.getContext('2d');
    this.select = select;
    this.files = [];
    this.focus = -1;
    this.hot = -1;
    this.mesh = [];
    this.sites = [];
    this.reset();
    this.bind();
    new ResizeObserver(() => this.resize()).observe(canvas);
    this.reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.back = document.createElement('canvas');
    this.resize();
    const tick = (t) => {
      if (
        this.files.length &&
        !document.hidden &&
        (this.dirty || (!this.reduce && t - (this.last || 0) > 35))
      ) {
        this.draw(t);
        this.last = t;
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }
  reset() {
    this.pitch = 0.525;
    this.angle = 0.56;
    this.panX = this.panY = 0;
    this.zoom = 1;
    this.dirty = true;
  }
  resize() {
    const dpr = Math.min(2, devicePixelRatio || 1),
      w = this.el.clientWidth,
      h = this.el.clientHeight;
    if (this.w === w && this.h === h && this.ratio === dpr) return;
    this.w = w;
    this.h = h;
    this.ratio = dpr;
    for (const c of [this.el, this.back]) {
      c.width = Math.round(w * dpr);
      c.height = Math.round(h * dpr);
    }
    this.dirty = true;
  }
  setFiles(files) {
    this.files = files;
    this.reset();
    this.hot = -1;
    this.filter = null;
    const groups = new Map();
    for (const f of files) {
      const parts = f.path.split('/');
      parts.pop();
      const group = parts[0] || '(root)';
      if (!groups.has(group)) groups.set(group, []);
      groups.get(group).push(f);
    }
    let sets = [...groups];
    if (sets.length === 1 && files.length > 12) {
      const p = sets[0][0],
        sub = new Map();
      for (const f of files) {
        const folder =
          Scope.dir(f.path)
            .slice(p.length + 1)
            .split('/')[0] || p;
        if (!sub.has(folder)) sub.set(folder, []);
        sub.get(folder).push(f);
      }
      sets = [...sub];
    }
    sets.sort((a, b) => b[1].length - a[1].length);
    if (sets.length > 8)
      sets = [...sets.slice(0, 7), ['Other folders', sets.slice(7).flatMap((a) => a[1])]];
    const palette = [
      '#4ae1c1',
      '#9b88ff',
      '#ffad64',
      '#67b0ff',
      '#f67eb0',
      '#eee26c',
      '#6cd6ff',
      '#cd86ee',
    ];
    const index = sets.findIndex(([key]) => /^(lib|src|app|packages|source)$/i.test(key));
    if (index > 0 && sets[index][1].length >= sets[0][1].length * 0.45)
      sets.unshift(...sets.splice(index, 1));
    const heights = files.map((f) => f.lines || 1).sort((a, b) => a - b);
    this.unit = heights[Math.floor(0.94 * (heights.length - 1))] || 1;
    this.top = Math.max(1, ...files.map((f) => f.users.length));
    this.sites = sets.map(([name, items], i) => {
      const count = items.length;
      const cols = Math.ceil(Math.sqrt(count * 1.1)),
        rows = Math.ceil(count / cols);
      const color = palette[i];
      const slots = Array.from({ length: cols * rows }, (_, k) => ({
        x: (k % cols) - (cols - 1) / 2,
        z: Math.floor(k / cols) - (rows - 1) / 2,
      }));
      const dist = (s) => s.x * s.x + s.z * s.z;
      slots.sort((a, b) => dist(a) - dist(b));
      const score = (f) => Math.sqrt(f.lines || 1) + Math.sqrt(f.users.length) * 3;
      const hash = (f) => Math.abs((Math.sin(f.id * 31.611) * 11) % 1);
      const sorted = items
        .slice()
        .sort((a, b) => score(b) * (1 + hash(b) * 1.6) - score(a) * (1 + hash(a) * 1.6));
      const width = cols + 0.54,
        depth = rows + 0.54;
      for (let j = 0; j < count; j++) {
        const f = sorted[j],
          s = slots[j];
        Object.assign(f, { color, group: name, x: s.x, z: s.z });
      }
      return { name, color, items, width, depth, x: 0, z: 0 };
    });
    const boxes = this.sites;
    const rowMax = Math.max(
      (boxes[0]?.width || 1) + (boxes[1]?.width || 0) + 1.1,
      Math.sqrt(files.length) * 1.5,
    );
    let rows = [[]],
      x = 0;
    for (const b of boxes) {
      if (x && x + b.width > rowMax + 0.05) {
        rows.push([]);
        x = 0;
      }
      rows.at(-1).push(b);
      x += b.width + 0.78;
    }
    let z = 0;
    for (const row of rows) {
      const depth = Math.max(...row.map((b) => b.depth));
      let left = -(row.reduce((n, b) => n + b.width + 0.78, 0) - 0.78) / 2;
      for (const b of row) {
        b.x = left + b.width / 2;
        b.z = z + (row === rows[0] ? depth - b.depth / 2 : b.depth / 2);
        left += b.width + 0.78;
      }
      z += depth + 0.78;
    }
    for (const b of boxes) {
      b.z -= (z - 0.78) / 2;
      for (const f of b.items) {
        f.x += b.x;
        f.z += b.z;
      }
    }
    this.metric = 'lines';
    this.links = [];
    this.reach = null;
  }
  update(focus, metric, reach, filter, route = null) {
    this.trail = route == null || !reach ? null : Scope.chain(reach, route);
    this.focus = focus;
    this.metric = metric;
    this.reach = reach;
    this.filter = filter;
    const file = this.files[focus];
    const targets = reach
      ? [...reach]
          .filter(([, v]) => v.via != null)
          .sort((a, b) => a[1].depth - b[1].depth)
          .map(([id, v]) => [v.via, id])
      : [...file.imports.map((i) => [focus, i]), ...file.users.map((i) => [i, focus])];
    const cap = reach ? 58 : 17;
    this.links = this.trail
      ? this.trail.slice(1).map((id, j) => [id, this.trail[j]])
      : targets.length <= cap
        ? targets
        : Array.from(
            { length: cap },
            (_, i) => targets[Math.round((i * (targets.length - 1)) / (cap - 1))],
          );
    this.dirty = true;
  }
  height(f) {
    const h =
      this.metric === 'users'
        ? Math.sqrt(f.users.length / this.top)
        : Math.sqrt((f.lines || 1) / this.unit);
    return (
      (0.34 + Math.min(1.58, h) * 2.62) *
      Math.min(1.5, Math.max(0.46, Math.sqrt(this.files.length) / 12))
    );
  }
  basis() {
    const c = Math.cos(this.angle),
      s = Math.sin(this.angle),
      t = Math.sin(this.pitch),
      u = Math.cos(this.pitch);
    this.depth = (x, z) => x * s + z * c;
    const proj = (x, z, y = 0) => [x * c - z * s, (x * s + z * c) * t - y * u];
    let minX = Infinity,
      minY = Infinity,
      maxX = -Infinity,
      maxY = -Infinity;
    for (const b of this.sites)
      for (const dx of [-0.5, 0.5])
        for (const dz of [-0.5, 0.5]) {
          const [x, y] = proj(b.x + b.width * dx, b.z + b.depth * dz);
          minX = Math.min(minX, x);
          maxX = Math.max(maxX, x);
          minY = Math.min(minY, y);
          maxY = Math.max(maxY, y);
        }
    for (const f of this.files) {
      f.ht = this.height(f);
      minY = Math.min(minY, proj(f.x, f.z, f.ht)[1] - 0.48);
    }
    const compact = this.w < 620,
      top = compact ? 66 : 94,
      bottom = compact ? 58 : 78;
    const scale =
      Math.min(
        (this.w - (compact ? 27 : 65)) / (maxX - minX),
        Math.max(100, this.h - top - bottom) / (maxY - minY),
      ) * this.zoom;
    const ox = this.w / 2 - ((minX + maxX) * scale) / 2 + this.panX;
    const oy = (this.h + top - bottom) / 2 - ((minY + maxY) * scale) / 2 + this.panY;
    this.project = (x, z, y = 0) => {
      const p = proj(x, z, y);
      return [ox + p[0] * scale, oy + p[1] * scale];
    };
    this.scale = scale;
    this.sy = scale * u;
  }
  drawStatic() {
    const g = this.back.getContext('2d'),
      w = this.w,
      h = this.h;
    g.setTransform(this.ratio, 0, 0, this.ratio, 0, 0);
    g.fillStyle = '#0a0d13';
    g.fillRect(0, 0, w, h);
    const halo = g.createRadialGradient(
      w * 0.48,
      h * 0.48,
      1,
      w * 0.48,
      h * 0.48,
      Math.max(w, h) * 0.68,
    );
    halo.addColorStop(0, '#182231');
    halo.addColorStop(1, '#090c12');
    g.fillStyle = halo;
    g.fillRect(0, 0, w, h);
    this.basis();
    this.mesh = [];
    const P = this.project,
      k = this.scale;
    function poly(points, fill, stroke, width = 1) {
      g.beginPath();
      g.moveTo(...points[0]);
      for (let i = 1; i < points.length; i++) g.lineTo(...points[i]);
      g.closePath();
      if (fill) {
        g.fillStyle = fill;
        g.fill();
      }
      if (stroke) {
        g.lineWidth = width;
        g.strokeStyle = stroke;
        g.stroke();
      }
    }
    function quad(x, z, a, b, y = 0) {
      return [P(x - a, z - b, y), P(x + a, z - b, y), P(x + a, z + b, y), P(x - a, z + b, y)];
    }
    function line(a, b, c, l = 1) {
      g.strokeStyle = c;
      g.lineWidth = l;
      g.beginPath();
      g.moveTo(...a);
      g.lineTo(...b);
      g.stroke();
    }
    const step = Math.max(1, Math.ceil(21 / k));
    const lim = Math.min(550, Math.ceil(((w + h + Math.abs(this.panX) + Math.abs(this.panY)) * 2) / k));
    g.lineJoin = 'round';
    for (let j = 0; j <= lim; j += step)
      for (let i of j ? [j, -j] : [0]) {
        const c = i % (step * 5) === 0 ? '#b7d6fc15' : '#c2d9ff0b';
        line(P(i, -lim), P(i, lim), c, 0.72);
        line(P(-lim, i), P(lim, i), c, 0.72);
      }
    for (const b of this.sites) {
      const c = b.color,
        x = b.x,
        z = b.z,
        dx = b.width / 2,
        dz = b.depth / 2;
      const top = quad(x, z, dx, dz),
        low = quad(x, z, dx, dz, -0.19);
      for (let i = 0; i < 4; i++)
        poly([top[i], top[(i + 1) % 4], low[(i + 1) % 4], low[i]], '#121a25', c + '3b', 0.8);
      poly(top, '#0f141e');
      poly(top, c + '13', c + '68', 1);
      for (const f of b.items) {
        poly(quad(f.x, f.z, 0.49, 0.49), c + '09', c + '18', 0.72);
        poly(quad(f.x - 0.045, f.z + 0.035, 0.45, 0.45), '#00000055');
      }
    }
    const order = this.files.slice().sort((a, b) => this.depth(a.x, a.z) - this.depth(b.x, b.z));
    const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    const shade = (c, m, b = 0) =>
      'rgb(' + c.map((n) => Math.min(255, Math.floor(n * m + b))).join(',') + ')';
    const faded = (f) => this.filter && this.filter !== f.group;
    for (const f of order) {
      const active = f.id === this.focus || this.reach?.get(f.id)?.depth === 0;
      const c = rgb(
        this.reach
          ? active
            ? '#ffb35b'
            : this.reach.has(f.id)
              ? f.test
                ? '#b89cff'
                : '#f5827f'
              : '#46566a'
          : f.color,
      );
      const d =
        this.trail && !this.trail.includes(f.id)
          ? 0.16
          : faded(f)
            ? 0.18
            : this.reach && !this.reach.has(f.id)
              ? 0.48
              : 1;
      const size = 0.368;
      const bottom = quad(f.x, f.z, size, size);
      const top = quad(f.x, f.z, size, size, f.ht);
      const center = P(f.x, f.z, f.ht);
      f.screen = center;
      if (center[0] < -k || center[0] > w + k || center[1] > h + k || center[1] + this.sy * f.ht < -k)
        continue;
      const faces = [];
      for (let i = 0; i < 4; i++) {
        const n = (i + 1) % 4;
        if (top[i][0] <= top[n][0]) continue;
        const pts = [top[i], top[n], bottom[n], bottom[i]];
        const intensity = top[i][1] < top[n][1] ? 0.39 : 0.68;
        const gradient = g.createLinearGradient(0, center[1], 0, center[1] + this.sy * f.ht);
        gradient.addColorStop(0, shade(c, d * intensity + 0.045, 7));
        gradient.addColorStop(1, shade(c, d * intensity * 0.39, 8));
        poly(pts, gradient, shade(c, d * 0.73, 8), k < 12 ? 0.45 : 0.76);
        const floors = Math.min(30, Math.floor((f.ht * this.sy) / 5.2));
        if (k > 12 && d > 0.6 && floors >= 2) {
          for (let j = 1; j < floors; j++) {
            const y = (f.ht * this.sy * j) / floors;
            const p = top[i],
              q = top[n];
            const a = 0.11,
              b = 0.89;
            const bright = (j * 13 + f.id * 7) % 11 < 2;
            line(
              [p[0] + (q[0] - p[0]) * a, p[1] + (q[1] - p[1]) * a + y],
              [p[0] + (q[0] - p[0]) * b, p[1] + (q[1] - p[1]) * b + y],
              bright ? '#ffffff52' : '#070e2347',
              bright ? 1.05 : 1.35,
            );
          }
        }
        faces.push(pts);
      }
      poly(
        top,
        shade(c, d * 0.86, active ? 38 : 12),
        shade(c, d, active ? 135 : 48),
        active ? 1.6 : 0.9,
      );
      if (k > 16 && f.ht > 1.1)
        poly(quad(f.x, f.z, 0.267, 0.267, f.ht), shade(c, d * 0.73, 15), shade(c, d, 15), 0.7);
      if (active) {
        const hi = this.reach ? '#ffbf6b' : '#e1fffa';
        g.shadowColor = hi;
        g.shadowBlur = 10;
        poly(top, '#ffffff55', hi, 1.55);
        for (const j of new Set(faces.flatMap((face) => [top.indexOf(face[0]), top.indexOf(face[1])])))
          line(top[j], bottom[j], hi, 1.3);
        g.shadowBlur = 0;
      }
      this.mesh.push({ id: f.id, faces: [top, ...faces] });
    }
    this.dirty = false;
  }
  draw(t) {
    if (!this.w || !this.h) return;
    if (this.dirty) this.drawStatic();
    const g = this.ctx;
    g.setTransform(this.ratio, 0, 0, this.ratio, 0, 0);
    g.drawImage(this.back, 0, 0, this.w, this.h);
    const active = this.files[this.focus],
      maxY = this.h;
    for (let l = 0; l < this.links.length; l++) {
      const [from, to] = this.links[l],
        a = this.files[from],
        b = this.files[to];
      if (!a.screen || !b.screen) continue;
      const [x, y] = a.screen,
        [u, v] = b.screen;
      const gap = Math.hypot(x - u, y - v);
      const lift = Math.min(193, 23 + gap * 0.34);
      const mid = (x + u) / 2,
        peak = Math.min(y, v) - lift;
      const hi = !!this.trail || from === this.hot || to === this.hot;
      const color = this.reach ? '#ffab74' : from === this.focus ? '#ffb76e' : '#b8fff3';
      g.strokeStyle = color;
      g.lineWidth = hi ? 2.2 : 1.05;
      g.globalAlpha = hi ? 0.99 : this.reach ? 0.44 : 0.66;
      g.beginPath();
      g.moveTo(x, y);
      g.quadraticCurveTo(mid, peak, u, v);
      g.stroke();
      const p = (l * 0.382 + t / (1750 + (l % 8) * 153)) % 1,
        q = 1 - p;
      g.globalAlpha = hi ? 1 : 0.86;
      g.fillStyle = color;
      g.shadowBlur = 7;
      g.shadowColor = color;
      g.beginPath();
      g.arc(
        x * q * q + 2 * q * p * mid + u * p * p,
        y * q * q + 2 * q * p * peak + v * p * p,
        hi ? 3 : 2.05,
        0,
        Math.PI * 2,
      );
      g.fill();
      g.shadowBlur = 0;
    }
    g.globalAlpha = 1;
    const used = [];
    const label = (point, text, c, primary, offset = 26) => {
      const [x, y] = point;
      if (x < 6 || x > this.w - 6 || y < -10 || y > maxY + 5) return;
      g.font = (primary ? '600 12px ' : '500 11px ') + '"Cascadia Mono",Consolas,monospace';
      const width = g.measureText(text).width + (primary ? 32 : 24),
        h = primary ? 28 : 23;
      const X = Math.max(4, Math.min(this.w - width - 4, x - width / 2)),
        Y = y - h - offset;
      if (
        !primary &&
        (Y < 62 ||
          Y > this.h - 80 ||
          used.some((r) => X < r[2] + 9 && X + width > r[0] - 9 && Y < r[3] + 8 && Y + h > r[1] - 8))
      )
        return;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x, Y + h);
      g.strokeStyle = c + '98';
      g.stroke();
      g.fillStyle = c;
      g.beginPath();
      g.arc(x, y, primary ? 3 : 2, 0, 7);
      g.fill();
      g.beginPath();
      g.roundRect(X, Y, width, h, primary ? 7 : 5);
      g.fillStyle = primary ? '#121922' : '#0c111be6';
      g.fill();
      g.strokeStyle = c + (primary ? 'd8' : '65');
      g.stroke();
      g.fillStyle = c;
      g.textBaseline = 'middle';
      g.fillText(text, X + (primary ? 16 : 12), Y + h / 2 + 0.5);
      used.push([X, Y, X + width, Y + h]);
    };
    const shorten = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
    if (this.trail) {
      this.trail.forEach((id, i) => {
        const f = this.files[id],
          [x, y] = f.screen;
        label(f.screen, shorten(f.name, 21), '#ffddb4', false, 22);
        g.fillStyle = '#ffc786';
        g.strokeStyle = '#281b11';
        g.lineWidth = 1.6;
        g.beginPath();
        g.arc(x, y, 11, 0, 7);
        g.fill();
        g.stroke();
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillStyle = '#1c1511';
        g.font = 'bold 12px Consolas, monospace';
        g.fillText(i + 1, x, y);
        g.textAlign = 'start';
      });
    } else if (active?.screen) label(active.screen, shorten(active.name, 27), '#f5f9ff', true, 32);
    for (const b of this.sites) {
      if (this.trail || (this.w < 540 && b.items.length < 5)) continue;
      const point = this.project(b.x, b.z - 0.5 * b.depth);
      label(point, shorten(b.name, 18), this.reach ? '#b9c3d2' : b.color, false, 15);
    }
    if (this.hot >= 0) {
      const m = this.mesh.find((m) => m.id === this.hot);
      if (m)
        for (const f of m.faces) {
          g.beginPath();
          f.forEach((a) => g.lineTo(...a));
          g.closePath();
          g.fillStyle = '#ffffff47';
          g.fill();
          g.strokeStyle = '#fff';
          g.stroke();
        }
    }
  }
  pick(x, y) {
    for (let j = this.mesh.length - 1; j >= 0; j--) {
      const m = this.mesh[j];
      for (const p of m.faces) {
        let inside = false;
        for (let a = 0, b = p.length - 1; a < p.length; b = a++) {
          if (
            p[a][1] > y !== p[b][1] > y &&
            x < ((p[b][0] - p[a][0]) * (y - p[a][1])) / (p[b][1] - p[a][1]) + p[a][0]
          )
            inside = !inside;
        }
        if (inside) return m.id;
      }
    }
    return -1;
  }
  magnify(r, x = this.w / 2, y = this.h / 2) {
    const next = Math.max(0.45, Math.min(5, this.zoom * r)),
      factor = next / this.zoom;
    this.panX = (this.panX - x + this.w / 2) * factor + x - this.w / 2;
    this.panY = (this.panY - y + this.h / 2) * factor + y - this.h / 2;
    this.zoom = next;
    this.dirty = true;
  }
  bind() {
    let drag = null,
      moved = false,
      dist = 0;
    const el = this.el,
      touches = new Map();
    const distance = () => {
      const [a, b] = [...touches.values()];
      return Math.hypot(a.x - b.x, a.y - b.y);
    };
    const hide = () => {
      this.hot = -1;
      this.onHover?.(null);
      this.dirty = true;
    };
    el.onpointerdown = (e) => {
      hide();
      el.setPointerCapture(e.pointerId);
      touches.set(e.pointerId, e);
      if (touches.size === 2) {
        dist = distance();
        moved = true;
        return;
      }
      drag = e;
      moved = false;
    };
    el.onpointermove = (e) => {
      if (!drag) {
        const id = this.pick(e.offsetX, e.offsetY);
        if (id !== this.hot) {
          this.hot = id;
          if (this.reduce) this.dirty = true;
        }
        el.style.cursor = id >= 0 ? 'pointer' : 'grab';
        this.onHover?.(this.files[id], e);
        return;
      }
      touches.set(e.pointerId, e);
      if (touches.size > 1) {
        const d = distance();
        if (dist > 1) this.magnify(d / dist);
        dist = d;
        return;
      }
      const dx = e.clientX - drag.clientX,
        dy = e.clientY - drag.clientY;
      if (!moved && Math.abs(dx) + Math.abs(dy) < 4) return;
      moved = true;
      el.style.cursor = 'grabbing';
      if (e.shiftKey || drag.button === 2) {
        this.panX += dx;
        this.panY += dy;
      } else {
        this.angle += dx * 0.007;
        this.pitch = Math.max(0.18, Math.min(1.33, this.pitch + dy * 0.006));
      }
      drag = e;
      this.dirty = true;
    };
    el.onpointerup = (e) => {
      touches.delete(e.pointerId);
      if (!moved && drag) {
        const id = this.pick(e.offsetX, e.offsetY);
        if (id >= 0) this.select(id);
      }
      drag = [...touches.values()][0] || null;
      el.style.cursor = 'grab';
    };
    el.onpointercancel = () => {
      touches.clear();
      drag = null;
      hide();
    };
    el.onpointerleave = hide;
    el.oncontextmenu = (e) => e.preventDefault();
    el.onwheel = (e) => {
      e.preventDefault();
      this.magnify(Math.exp(-Math.max(-220, Math.min(220, e.deltaY)) * 0.0015), e.offsetX, e.offsetY);
    };
  }
}
