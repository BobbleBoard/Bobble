# Helper code the timeline calls

```js
        const canvas = document.getElementById("global-halftone");
        const ctx = canvas.getContext("2d");
        function rand(seed) {
          let t = seed + 0x6d2b79f5;
          return function () {
            t += 0x6d2b79f5;
            let r = Math.imul(t ^ (t >>> 15), 1 | t);
            r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
            return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
          };
        }
        function clamp(value, min, max) {
          return Math.max(min, Math.min(max, value));
        }
        function mix(a, b, t) {
          return [
            a[0] + (b[0] - a[0]) * t,
            a[1] + (b[1] - a[1]) * t,
            a[2] + (b[2] - a[2]) * t
          ];
        }
        const bgState = {
          phase: 0,        // master timing for warp + ribbon noise
          flow: 0,         // mass advance — pumped during cuts to drag shapes
          density: 1.02,
          radius: 1.0,
          lift: 0.03,
          centerX: 0.5,
          centerY: 0.53,
          palette: 0.46,
          wash: 0.14,
          warp: 0.22,      // domain warp magnitude
          shapeScale: 0.24,
          ribbonScale: 0.06,
          blend: 0,        // bloom intensity 0..1, peaks at cut frame
          ribbon: 0,       // ribbon phase
          massShiftY: 0    // vertical mass shift — accumulates on up/down cuts
        };
        const REST_LIFT = 0.09;
        const REST_WASH = 0.12;
        const REST_PALETTE = 0.16;
        const REST_SHAPE = 0.14;
        const REST_RIBBON = 0.05;
        function smoothstep(edge0, edge1, v) {
          const t = clamp((v - edge0) / (edge1 - edge0), 0, 1);
          return t * t * (3 - 2 * t);
        }
        function hash2(ix, iy) {
          let n = ix * 374761393 + iy * 668265263;
          n = (n ^ (n >>> 13)) * 1274126177;
          return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
        }
        function valueNoise(x, y) {
          const ix = Math.floor(x), iy = Math.floor(y);
          const fx = smoothstep(0, 1, x - ix), fy = smoothstep(0, 1, y - iy);
          const n00 = hash2(ix, iy), n10 = hash2(ix + 1, iy);
          const n01 = hash2(ix, iy + 1), n11 = hash2(ix + 1, iy + 1);
          const nx0 = n00 * (1 - fx) + n10 * fx;
          const nx1 = n01 * (1 - fx) + n11 * fx;
          return nx0 * (1 - fy) + nx1 * fy;
        }
        function fbm(x, y) {
          let value = 0, amp = 0.56, total = 0, px = x, py = y;
          for (let i = 0; i < 4; i += 1) {
            value += valueNoise(px, py) * amp;
            total += amp;
            const rx = px * 1.62 + py * 0.42, ry = py * 1.48 - px * 0.36;
            px = rx + 13.7; py = ry - 8.9;
            amp *= 0.52;
          }
          return value / total;
        }
        function gradientMass(x, y, cx, cy, rx, ry) {
          const dx = (x - cx) / rx, dy = (y - cy) / ry;
          return Math.exp(-(dx * dx + dy * dy));
        }
        function shaderField(x, y, s, mass) {
          const t = s.phase;
          const warpA = (fbm(x * 2.3 + t * 0.24, y * 1.8 - t * 0.16) - 0.5) * s.warp;
          const warpB = (fbm(x * 1.7 - t * 0.12 + 4.6, y * 2.15 + t * 0.2) - 0.5) * s.warp;
          const ux = x + warpA + Math.sin(y * Math.PI * 2.1 + t * 0.9) * 0.035;
          const uy = y + warpB + Math.cos(x * Math.PI * 1.55 - t * 0.75) * 0.03;
          const massA = gradientMass(ux, uy, mass.AX, mass.AY, 0.36, 0.48);
          const massB = gradientMass(ux, uy, mass.BX, mass.BY, 0.3, 0.46);
          const massC = gradientMass(ux, uy, mass.CX, mass.CY, 0.54, 0.22);
          const ribbon = smoothstep(0.18, 0.88, Math.sin((ux * 1.12 - uy * 0.22 + s.ribbon) * Math.PI * 2));
          const nested = fbm(ux * 2.2 + massA * 0.7 + t * 0.12, uy * 2.0 + massB * 0.7 - t * 0.1);
          const shape = clamp(massA * 0.5 + massB * 0.38 + massC * 0.24 + ribbon * 0.18 + nested * 0.22, 0, 1);
          const hue = clamp(shape * 0.65 + ribbon * 0.2 + nested * 0.28 + s.palette * 0.3, 0, 1);
          return { shape, hue, ribbon, nested };
        }
        function paintShaderWash(ctx, w, h, s, mass) {
          const green = [69, 216, 110], cyan = [25, 183, 213], amber = [241, 182, 74];
          const rgba = (c, a) => `rgba(${c[0]|0}, ${c[1]|0}, ${c[2]|0}, ${a.toFixed(3)})`;
          const softEllipse = (cx, cy, rx, ry, color, alpha) => {
            ctx.save();
            ctx.translate(cx, cy);
            ctx.scale(rx, ry);
            const grad = ctx.createRadialGradient(0, 0, 0.08, 0, 0, 1);
            grad.addColorStop(0, rgba(color, alpha));
            grad.addColorStop(0.52, rgba(color, alpha * 0.42));
            grad.addColorStop(1, rgba(color, 0));
            ctx.fillStyle = grad;
            ctx.beginPath();
            ctx.arc(0, 0, 1, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
          };

          ctx.save();
          ctx.globalCompositeOperation = "screen";
          ctx.filter = `blur(${28 + s.blend * 18}px)`;
          softEllipse(mass.AX * w, mass.AY * h, w * (0.32 + s.blend * 0.08), h * 0.42, green, 0.18 + s.blend * 0.10);
          softEllipse(mass.BX * w, mass.BY * h, w * 0.30, h * (0.40 + s.blend * 0.06), cyan, 0.15 + s.blend * 0.09);
          softEllipse(mass.CX * w, mass.CY * h, w * 0.46, h * 0.20, amber, 0.09 + s.blend * 0.05);

          const ribbonY = h * (0.5 + Math.sin(s.phase * 0.72) * 0.16);
          const ribbon = ctx.createLinearGradient(0, 0, w, 0);
          ribbon.addColorStop(0, rgba(green, 0));
          ribbon.addColorStop(0.28, rgba(green, 0.12 + s.blend * 0.05));
          ribbon.addColorStop(0.58, rgba(cyan, 0.13 + s.blend * 0.06));
          ribbon.addColorStop(0.86, rgba(amber, 0.07 + s.blend * 0.03));
          ribbon.addColorStop(1, rgba(cyan, 0));
          ctx.strokeStyle = ribbon;
          ctx.lineWidth = h * (0.18 + s.blend * 0.08);
          ctx.lineCap = "round";
          ctx.beginPath();
          ctx.moveTo(-w * 0.14, ribbonY + Math.sin(s.phase * 0.9) * h * 0.08);
          ctx.bezierCurveTo(w * 0.2, ribbonY - h * 0.24, w * 0.62, ribbonY + h * 0.26, w * 1.14, ribbonY - Math.cos(s.phase * 0.7) * h * 0.10);
          ctx.stroke();
          ctx.restore();
        }
        function drawHalftone(state = bgState) {
          const w = 1600;
          const h = 1220;
          canvas.width = w;
          canvas.height = h;
          canvas.style.width = "4320px";
          canvas.style.height = "3300px";

          const random = rand(9400);
          const colors = [
            [69, 216, 110],
            [25, 183, 213],
            [255, 248, 233],
            [241, 182, 74],
            [92, 132, 99]
          ];
          const dark = [5, 12, 10];
          const light = [244, 239, 226];

          // Apply resting baseline boost — used everywhere downstream.
          const s = {
            phase: state.phase,
            flow: state.flow,
            density: state.density,
            radius: state.radius,
            lift: state.lift + REST_LIFT,
            centerX: state.centerX,
            centerY: state.centerY,
            palette: clamp(state.palette + REST_PALETTE, 0, 1),
            wash: state.wash + REST_WASH,
            warp: state.warp,
            shapeScale: state.shapeScale + REST_SHAPE,
            ribbonScale: state.ribbonScale + REST_RIBBON,
            blend: state.blend,
            ribbon: state.ribbon,
            massShiftY: state.massShiftY || 0
          };

          // Mass positions: smooth continuous paths, no modulo wrap (which used to
          // cause visible teleport-jumps). flow advances monotonically and pulls
          // every mass leftward — the whole field drifts in one direction across
          // the video, accelerating only during cuts.
          const mass = {
            AX: -0.20 - s.flow * 0.045 + Math.sin(s.phase * 0.55)         * 0.06,
            AY:  0.46 + s.massShiftY   + Math.sin(s.phase * 0.62 + 1.1)   * 0.10,
            BX:  1.08 - s.flow * 0.055 + Math.cos(s.phase * 0.48 + 2.3)   * 0.06,
            BY:  0.56 + s.massShiftY   + Math.cos(s.phase * 0.52 + 0.4)   * 0.10,
            CX:  0.58 - s.flow * 0.030 + Math.sin(s.phase * 0.36 + 1.4)   * 0.18,
            CY:  0.38 + s.massShiftY   + Math.cos(s.phase * 0.34 + 0.8)   * 0.08
          };

          const spacing = 5.15 / s.density;
          const radius = 1.02 * s.radius;

          const bg = ctx.createLinearGradient(0, 0, w, h);
          bg.addColorStop(0, "#142017");
          bg.addColorStop(0.52, "#0d1510");
          bg.addColorStop(1, "#060b09");
          ctx.fillStyle = bg;
          ctx.fillRect(0, 0, w, h);
          paintShaderWash(ctx, w, h, s, mass);

          const cx = w * s.centerX;
          const cy = h * s.centerY;
          const maxD = Math.hypot(w * 0.5, h * 0.5);

          for (let y = -spacing; y < h + spacing; y += spacing) {
            const row = y / h;
            for (let x = -spacing; x < w + spacing; x += spacing) {
              const col = x / w;
              const dist = Math.hypot(x - cx, y - cy) / maxD;
              const field = shaderField(col, row, s, mass);
              const shape = field.shape;
              const centerDark = clamp(1 - dist * 2.25, 0, 1) * 0.62;
              const topLight = clamp(1 - row * 1.6, 0, 1);
              const noise = random();
              let energy = 0.18 + topLight * 0.18 + shape * (0.54 + s.blend * 0.26) + s.lift - centerDark * 0.36;
              energy = clamp(energy + (noise - 0.5) * 0.025, 0.05, 0.98);

              const colorSeed = field.hue * 3.2 + s.palette * 1.4 + row * 0.42;
              const colorIndex = ((Math.floor(colorSeed) % colors.length) + colors.length) % colors.length;
              const tonal = mix(dark, light, energy);
              const fieldColor = mix(colors[colorIndex], colors[(colorIndex + 1) % colors.length], smoothstep(0.24, 0.78, field.ribbon));
              const color = mix(tonal, fieldColor, 0.36 + shape * 0.34 + s.wash * 0.24);
              const alpha = clamp(0.18 + energy * 0.72 + s.blend * 0.12, 0.14, 0.98);
              const sizeBase = 0.40 + energy * 1.10 + shape * s.shapeScale + field.ribbon * s.ribbonScale;
              const size = radius * clamp(sizeBase + (noise - 0.5) * 0.045, 0.32, 4.4);

              ctx.fillStyle = `rgba(${color[0]|0}, ${color[1]|0}, ${color[2]|0}, ${alpha.toFixed(3)})`;
              ctx.beginPath();
              ctx.arc(x + (noise - 0.5) * 0.12, y, size, 0, Math.PI * 2);
              ctx.fill();
            }
          }

          // Extra cut-frame wash — green/cyan flash at peak bloom only.
          if (s.blend > 0.01) {
            ctx.fillStyle = `rgba(69, 216, 110, ${(0.08 * s.blend).toFixed(3)})`;
            ctx.fillRect(0, 0, w, h);
            ctx.fillStyle = `rgba(25, 183, 213, ${(0.07 * s.blend).toFixed(3)})`;
            ctx.fillRect(w * 0.18, 0, w * 0.82, h);
          }

          const vignette = ctx.createRadialGradient(cx, cy, h * 0.05, cx, cy, maxD * 0.92);
          vignette.addColorStop(0, "rgba(0,0,0,0.10)");
          vignette.addColorStop(0.46, "rgba(0,0,0,0.03)");
          vignette.addColorStop(1, "rgba(0,0,0,0.40)");
          ctx.fillStyle = vignette;
          ctx.fillRect(0, 0, w, h);
        }
        function springEase(stiffness, damping) {
          const points = [];
          let pos = 0, vel = 0;
          const dt = 1 / 120;
          for (let i = 0; i < 240; i += 1) {
            const force = -stiffness * (pos - 1) - damping * vel;
            vel += force * dt;
            pos += vel * dt;
            points.push(pos);
          }
          return points.map((p, i) => `${i / (points.length - 1)},${clamp(p, -0.2, 1.3)}`).join(" ");
        }
```
