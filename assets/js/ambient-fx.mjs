// Ambient art for the home scroll scenes. Each effect is a 2D canvas inside a
// scene's pinned box, draws only while that scene is on screen and sits behind
// the copy. Glows are painted once into small sprites and then reused.

import { Scene1SparkLayer } from './scene1-sparks.mjs';

const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

const rand = (min, max) => min + Math.random() * (max - min);
const pick = (list) => list[Math.floor(Math.random() * list.length)];
const TAU = Math.PI * 2;
// the site's dark mode is the night sky.
const isNight = () => document.documentElement.classList.contains('dark-mode');

function sprite(width, height, paint) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    paint(canvas.getContext('2d'), width, height);
    return canvas;
}

// a round glow fading out from the middle. rgb is "r,g,b".
function glow(rgb, size = 128, core = 0) {
    return sprite(size, size, (ctx) => {
        const r = size / 2;
        const g = ctx.createRadialGradient(r, r, 0, r, r, r);
        g.addColorStop(0, `rgba(${rgb},1)`);
        if (core) g.addColorStop(core, `rgba(${rgb},0.85)`);
        g.addColorStop(0.55, `rgba(${rgb},0.28)`);
        g.addColorStop(1, `rgba(${rgb},0)`);
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, size, size);
    });
}

function stamp(ctx, image, x, y, width, height = width) {
    ctx.drawImage(image, x - width / 2, y - height / 2, width, height);
}

class Layer {
    // resolution: share of the screen's pixels to paint. soft art needs fewer.
    constructor(host, zIndex, resolution = 1) {
        this.resolution = resolution;
        this.canvas = document.createElement('canvas');
        this.canvas.className = 'ambient-fx';
        this.canvas.setAttribute('aria-hidden', 'true');
        this.canvas.style.zIndex = zIndex;
        host.appendChild(this.canvas);
        this.ctx = this.canvas.getContext('2d');
        this.width = 0;
        this.height = 0;
        this.frame = null;
        this.previous = 0;

        new ResizeObserver(() => this.resize()).observe(this.canvas);
        // several changes can arrive at once: only the latest one is true now.
        new IntersectionObserver((entries) => (entries.at(-1).isIntersecting ? this.start() : this.stop()))
            .observe(host);
    }

    resize() {
        const width = this.canvas.clientWidth;
        const height = this.canvas.clientHeight;
        // mobile browsers resize often: keep the picture when nothing changed.
        if (!width || !height || (width === this.width && height === this.height)) return;

        const ratio = Math.min(window.devicePixelRatio || 1, 1.5) * this.resolution;
        this.width = width;
        this.height = height;
        this.unit = Math.max(0.6, Math.min(1.3, Math.min(width, height) / 760));
        this.canvas.width = Math.round(width * ratio);
        this.canvas.height = Math.round(height * ratio);
        this.ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
        this.populate();
    }

    start() {
        if (this.frame) return;
        this.previous = performance.now();
        const step = (now) => {
            const seconds = Math.min(now - this.previous, 50) / 1000;
            this.previous = now;
            if (this.width && this.needsFrame(seconds)) {
                this.ctx.clearRect(0, 0, this.width, this.height);
                this.draw(seconds, now / 1000);
                this.ctx.globalAlpha = 1;
                this.ctx.globalCompositeOperation = 'source-over';
            }
            this.frame = requestAnimationFrame(step);
        };
        this.frame = requestAnimationFrame(step);
    }

    stop() {
        cancelAnimationFrame(this.frame);
        this.frame = null;
    }

    populate() {}
    needsFrame() { return true; }
    draw() {}
}

// burning meteors: a hot head, a wide tapering tail and shed sparks.
class Meteors {
    constructor({ every, size }) {
        this.every = every;
        this.size = size;
        this.items = [];
        this.sparks = [];
        this.wait = 0.2;
        this.palettes = [
            { head: glow('255,214,150', 128, 0.18), tail: '255,150,70', spark: glow('255,190,110', 32) },
            { head: glow('170,235,255', 128, 0.18), tail: '90,190,255', spark: glow('160,225,255', 32) },
            { head: glow('255,175,235', 128, 0.18), tail: '230,100,220', spark: glow('255,170,230', 32) },
        ];
    }

    spawn(width, height, unit) {
        const speed = rand(360, 620) * unit;
        const angle = rand(0.45, 0.7); // downward, toward the lower left.
        const scale = rand(...this.size) * unit;
        this.items.push({
            x: rand(width * 0.3, width * 1.15),
            y: rand(-60, height * 0.28),
            vx: -Math.cos(angle) * speed,
            vy: Math.sin(angle) * speed,
            scale,
            length: rand(170, 320) * scale,
            age: 0,
            life: rand(1.4, 2.2),
            paint: pick(this.palettes),
        });
    }

    draw(ctx, seconds, width, height, unit) {
        this.wait -= seconds;
        if (this.wait <= 0) {
            this.spawn(width, height, unit);
            this.wait = rand(...this.every);
        }

        ctx.globalCompositeOperation = 'lighter';
        this.items = this.items.filter((m) => (m.age += seconds) < m.life);
        for (const m of this.items) {
            m.x += m.vx * seconds;
            m.y += m.vy * seconds;
            const speed = Math.hypot(m.vx, m.vy);
            const ux = m.vx / speed;
            const uy = m.vy / speed;
            const fade = Math.min(1, m.age * 5, (m.life - m.age) * 2.5);
            const tailX = m.x - ux * m.length;
            const tailY = m.y - uy * m.length;

            // a wide soft tail under a thin bright one.
            for (const [half, alpha, color] of [[13, 0.45, m.paint.tail], [4, 0.95, '255,250,240']]) {
                const g = ctx.createLinearGradient(m.x, m.y, tailX, tailY);
                g.addColorStop(0, `rgba(${color},${alpha})`);
                g.addColorStop(1, `rgba(${m.paint.tail},0)`);
                ctx.globalAlpha = fade;
                ctx.fillStyle = g;
                ctx.beginPath();
                ctx.moveTo(m.x - uy * half * m.scale, m.y + ux * half * m.scale);
                ctx.lineTo(tailX, tailY);
                ctx.lineTo(m.x + uy * half * m.scale, m.y - ux * half * m.scale);
                ctx.fill();
            }

            stamp(ctx, m.paint.head, m.x, m.y, 74 * m.scale);
            stamp(ctx, m.paint.head, m.x, m.y, 26 * m.scale);

            if (this.sparks.length < 160 && Math.random() < seconds * 45) {
                this.sparks.push({
                    x: m.x - ux * rand(5, 40),
                    y: m.y - uy * rand(5, 40),
                    vx: m.vx * 0.12 + rand(-45, 45),
                    vy: m.vy * 0.12 + rand(-45, 45),
                    size: rand(5, 12) * m.scale,
                    age: 0,
                    life: rand(0.4, 1),
                    image: m.paint.spark,
                });
            }
        }

        this.sparks = this.sparks.filter((s) => (s.age += seconds) < s.life);
        for (const s of this.sparks) {
            s.x += s.vx * seconds;
            s.y += s.vy * seconds;
            ctx.globalAlpha = 1 - s.age / s.life;
            stamp(ctx, s.image, s.x, s.y, s.size);
        }
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'source-over';
    }
}

// twinkling stars, a few of them large with a cross-shaped flare.
class Stars {
    // flareScale and flareSpread: size of the large stars, and how much it varies.
    // irregular: the large stars flash at random moments instead of in a cycle.
    constructor(skyShare = 1, flareScale = 1, flareSpread = 0, irregular = false) {
        this.skyShare = skyShare;
        this.irregular = irregular;
        this.flareScale = flareScale;
        this.flareSpread = flareSpread;
        this.items = [];
        this.halo = glow('190,215,255', 128);
        this.core = glow('255,255,255', 64, 0.25);
        // a ray that fades toward both ends.
        this.beam = sprite(128, 8, (ctx) => {
            const g = ctx.createLinearGradient(0, 0, 128, 0);
            g.addColorStop(0, 'rgba(220,235,255,0)');
            g.addColorStop(0.5, 'rgba(255,255,255,1)');
            g.addColorStop(1, 'rgba(220,235,255,0)');
            ctx.fillStyle = g;
            ctx.fillRect(0, 3, 128, 2);
        });
    }

    populate(width, height) {
        const count = Math.round(Math.min(150, (width * height) / 7000));
        this.items = Array.from({ length: count }, (_, i) => ({
            x: rand(0, width),
            y: rand(0, height * this.skyShare),
            size: rand(0.6, 2),
            speed: rand(0.8, 2.8),
            phase: rand(0, TAU),
            flare: i % 14 === 0,
            scale: this.flareScale * rand(1 - this.flareSpread, 1 + this.flareSpread),
            wait: rand(0, 6),
            age: 0,
            life: 0,
            peak: 0,
        }));
    }

    // a large star's brightness when nothing repeats: dim, then a flash of random
    // length and strength after a random wait, now and then twice in a row.
    flash(s, seconds, time) {
        if ((s.wait -= seconds) <= 0) {
            s.age = 0;
            s.life = rand(0.25, 2.2);
            s.peak = rand(0.35, 1);
            s.wait = s.life + (Math.random() < 0.25 ? 0.05 : rand(0.8, 7));
        }
        s.age += seconds;
        const burst = s.age < s.life ? Math.sin((s.age / s.life) * Math.PI) ** 2 * s.peak : 0;
        const breathe = 0.1 + 0.06 * Math.sin(time * s.speed + s.phase) * Math.sin(time * s.speed * 0.37 + s.phase * 2.3);
        return Math.min(1, breathe + burst);
    }

    draw(ctx, time) {
        const seconds = Math.min(0.1, Math.max(0, time - (this.last ?? time)));
        this.last = time;
        ctx.globalCompositeOperation = 'lighter';
        ctx.fillStyle = '#eaf2ff';
        for (const s of this.items) {
            let shine = 0.5 + 0.5 * Math.sin(time * s.speed + s.phase);
            if (this.irregular) {
                shine = s.flare
                    ? this.flash(s, seconds, time)
                    : 0.5 + 0.5 * Math.sin(time * s.speed + s.phase) * Math.sin(time * s.speed * 0.41 + s.phase * 1.7);
            }
            ctx.globalAlpha = 0.25 + 0.7 * shine;
            ctx.fillRect(s.x, s.y, s.size, s.size);
            if (s.flare) {
                // bloom: a wide faint halo, a bright heart and soft rays.
                const swell = shine * shine;
                const reach = (14 + 36 * swell) * s.scale;
                ctx.globalAlpha = 0.2 + 0.45 * swell;
                stamp(ctx, this.halo, s.x, s.y, (30 + 50 * swell) * s.scale);
                ctx.globalAlpha = 0.6 + 0.4 * swell;
                stamp(ctx, this.core, s.x, s.y, (7 + 9 * swell) * s.scale);
                stamp(ctx, this.beam, s.x, s.y, reach * 2, 5 * Math.max(0.6, s.scale));
                ctx.save();
                ctx.translate(s.x, s.y);
                ctx.rotate(Math.PI / 2);
                stamp(ctx, this.beam, 0, 0, reach * 2, 5 * Math.max(0.6, s.scale));
                ctx.restore();
            }
        }
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'source-over';
    }
}

// a spiral galaxy seen face on, as three pictures that turn at slightly
// different speeds: its nebulae, its star dust and its brighter stars.
function paintGalaxy() {
    const SIZE = 640;
    const MID = SIZE / 2;
    const bell = () => (Math.random() + Math.random() + Math.random() - 1.5) / 1.5;
    // a point on one of two arms. t: 0 at the core, 1 at the tip.
    const onArm = (t, spread) => {
        const angle = (Math.random() < 0.5 ? 0 : Math.PI) + Math.log(1 + t * 9) * 2.35 + bell() * spread;
        const radius = 18 + t * 250 + bell() * 22;
        return [MID + Math.cos(angle) * radius, MID + Math.sin(angle) * radius];
    };
    const layer = (paint) => sprite(SIZE, SIZE, (ctx) => {
        ctx.globalCompositeOperation = 'lighter';
        paint(ctx);
    });
    const puff = (ctx, image, x, y, width, alpha) => {
        ctx.globalAlpha = alpha;
        stamp(ctx, image, x, y, width);
    };

    const nebulae = layer((ctx) => {
        const disk = glow('110,120,230', 256);
        const blue = glow('90,150,255', 64);
        const violet = glow('165,105,235', 64);
        const rose = glow('255,105,170', 64, 0.15);
        const teal = glow('80,215,225', 64);
        puff(ctx, disk, MID, MID, SIZE * 0.95, 0.2);
        for (let i = 0; i < 520; i++) {
            const t = Math.pow(Math.random(), 0.9);
            puff(ctx, pick([blue, blue, violet]), ...onArm(t, 0.26), rand(26, 74), 0.075 * (1 - t * 0.6));
        }
        // star-forming knots: small bright clouds strung along the arms.
        for (let i = 0; i < 46; i++) {
            const t = rand(0.15, 0.85);
            puff(ctx, pick([rose, rose, teal]), ...onArm(t, 0.14), rand(10, 30), rand(0.2, 0.45));
        }
        // wider glowing gas clouds resting on the arms.
        const rosy = glow('215,80,175', 128);
        const sea = glow('55,175,215', 128);
        for (let i = 0; i < 12; i++) {
            puff(ctx, i % 2 ? rosy : sea, ...onArm(rand(0.2, 0.9), 0.3), rand(80, 150), rand(0.12, 0.2));
        }
        // dust lanes darken the inner edge of the arms.
        ctx.globalCompositeOperation = 'destination-out';
        const dark = glow('0,0,0', 64);
        for (let i = 0; i < 150; i++) {
            const t = rand(0.06, 0.8);
            const [x, y] = onArm(t, 0.08);
            puff(ctx, dark, MID + (x - MID) * 0.84, MID + (y - MID) * 0.84, rand(12, 26), 0.28);
        }
        ctx.globalCompositeOperation = 'lighter';
        puff(ctx, glow('255,214,170', 256), MID, MID, 230, 0.55);
        puff(ctx, glow('255,244,220', 128, 0.2), MID, MID, 84, 0.8);
    });

    const dust = layer((ctx) => {
        for (let i = 0; i < 5200; i++) {
            const loose = Math.random() < 0.25; // faint stars between the arms.
            const t = Math.pow(Math.random(), 1.1);
            const [x, y] = onArm(t, loose ? 1.5 : 0.32);
            ctx.fillStyle = t < 0.25 ? '#ffe2c4' : pick(['#a8c0ff', '#cdb4ff', '#eef4ff']);
            ctx.globalAlpha = (1 - t * 0.8) * (loose ? 0.25 : rand(0.25, 0.7));
            const size = rand(0.7, 1.7);
            ctx.fillRect(x, y, size, size);
        }
    });

    const stars = layer((ctx) => {
        const point = glow('230,238,255', 32, 0.2);
        for (let i = 0; i < 170; i++) {
            const t = Math.random();
            puff(ctx, point, ...onArm(t, 0.3), rand(3, 7), rand(0.35, 0.85) * (1 - t * 0.5));
        }
    });

    // the few stars that twinkle, in the picture's own coordinates.
    const glints = Array.from({ length: 9 }, () => {
        const [x, y] = onArm(rand(0.1, 0.8), 0.25);
        return { x: x - MID, y: y - MID, speed: rand(0.7, 1.9), phase: rand(0, TAU) };
    });
    return { SIZE, nebulae, dust, stars, glints, point: glow('255,255,255', 32, 0.25) };
}

// the asteroid belt's backdrop: coloured nebulae and a far galaxy. the rocks
// live in scene3-space-field.mjs, on the camera's own path.
class DeepSpace extends Layer {
    constructor(host, zIndex) {
        super(host, zIndex);
        // the large stars are half size here, give or take.
        this.stars = new Stars(1, 0.5, 0.3);
        this.clouds = [glow('190,70,210', 256), glow('40,170,200', 256), glow('95,80,235', 256), glow('255,120,90', 256)];
        this.galaxy = paintGalaxy();
        this.turned = 0;
    }

    populate() {
        this.stars.populate(this.width, this.height);
    }

    drawGalaxy(seconds, time) {
        const { ctx, width, height, galaxy } = this;
        const narrow = width < 700;
        const span = (narrow ? 330 : 400) * this.unit;
        this.turned += seconds; // from zero, so the three pictures stay aligned.

        // a faint veil of its own around it.
        ctx.save();
        ctx.translate(width * (narrow ? 0.76 : 0.34), height * (narrow ? 0.72 : 0.22));
        ctx.rotate(-0.42);
        ctx.globalAlpha = 0.16;
        stamp(ctx, this.clouds[2], 0, 0, span * 1.6, span * 0.8);
        ctx.globalAlpha = 0.09;
        stamp(ctx, this.clouds[0], -span * 0.28, span * 0.08, span * 0.9, span * 0.5);
        ctx.scale(1, 0.46); // seen at a slant.

        // far away: faint, and turning very slowly.
        for (const [image, speed, alpha] of [[galaxy.nebulae, 0.014, 0.62], [galaxy.dust, 0.017, 0.6], [galaxy.stars, 0.02, 0.7]]) {
            ctx.save();
            ctx.rotate(this.turned * speed);
            ctx.globalAlpha = alpha;
            stamp(ctx, image, 0, 0, span);
            ctx.restore();
        }
        const turn = this.turned * 0.02;
        const scale = span / galaxy.SIZE;
        for (const g of galaxy.glints) {
            const shine = Math.pow(0.5 + 0.5 * Math.sin(time * g.speed + g.phase), 3);
            ctx.globalAlpha = 0.15 + 0.75 * shine;
            const x = (g.x * Math.cos(turn) - g.y * Math.sin(turn)) * scale;
            const y = (g.x * Math.sin(turn) + g.y * Math.cos(turn)) * scale;
            stamp(ctx, galaxy.point, x, y, 3 + 5 * shine, (3 + 5 * shine) / 0.46);
        }
        ctx.restore();
    }

    draw(seconds, time) {
        const { ctx, width, height } = this;
        const big = Math.max(width, height);

        ctx.globalCompositeOperation = 'lighter';
        [[0.12, 0.3, 0.75, 0], [0.82, 0.72, 0.65, 1], [0.55, 0.08, 0.6, 2], [0.28, 0.88, 0.45, 3]]
            .forEach(([x, y, s, c], i) => {
                ctx.globalAlpha = 0.3 + 0.08 * Math.sin(time * 0.35 + i * 2);
                stamp(ctx, this.clouds[c],
                    width * x + Math.sin(time * 0.07 + i) * 40,
                    height * y + Math.cos(time * 0.05 + i) * 30,
                    big * s, big * s * 0.62);
            });

        this.drawGalaxy(seconds, time);
        this.stars.draw(ctx, time);
    }
}

// the landing world's sky: aurora curtains, a ringed planet, a moon, meteors and
// glowing motes drifting up from the ground.
class AlienSky extends Layer {
    constructor(host, zIndex) {
        super(host, zIndex);
        // half size, give or take a quarter, twinkling without a pattern.
        this.stars = new Stars(0.6, 0.5, 0.25, true);
        this.auroraShift = rand(0, TAU);
        this.meteors = new Meteors({ every: [1.4, 3.2], size: [0.4, 0.85] });
        this.curtains = ['80,255,190', '90,180,255', '215,110,255'].map((rgb) =>
            sprite(8, 256, (ctx) => {
                const g = ctx.createLinearGradient(0, 0, 0, 256);
                g.addColorStop(0, `rgba(${rgb},0)`);
                g.addColorStop(0.45, `rgba(${rgb},0.25)`);
                g.addColorStop(0.84, `rgba(${rgb},0.9)`);
                g.addColorStop(1, `rgba(${rgb},0)`);
                ctx.fillStyle = g;
                ctx.fillRect(0, 0, 8, 256);
            }));
        const planet = sprite(360, 260, (ctx) => {
            const ring = (from, to) => {
                ctx.save();
                ctx.translate(180, 130);
                ctx.rotate(-0.32);
                for (const [radius, color, line] of [[150, 'rgba(255,214,170,0.5)', 14], [132, 'rgba(200,160,255,0.55)', 9], [166, 'rgba(150,200,255,0.35)', 5]]) {
                    ctx.strokeStyle = color;
                    ctx.lineWidth = line;
                    ctx.beginPath();
                    ctx.ellipse(0, 0, radius, radius * 0.26, 0, from, to);
                    ctx.stroke();
                }
                ctx.restore();
            };
            ring(Math.PI, TAU); // the half behind the planet.
            ctx.save();
            ctx.beginPath();
            ctx.arc(180, 130, 86, 0, TAU);
            ctx.clip();
            const body = ctx.createRadialGradient(145, 90, 10, 180, 130, 100);
            body.addColorStop(0, '#ffe3c4');
            body.addColorStop(0.35, '#e58fb0');
            body.addColorStop(0.75, '#6a46a8');
            body.addColorStop(1, '#1d1446');
            ctx.fillStyle = body;
            ctx.fillRect(90, 40, 180, 180);
            for (let i = 0; i < 9; i++) {
                ctx.fillStyle = i % 2 ? 'rgba(255,236,214,0.14)' : 'rgba(48,20,90,0.2)';
                ctx.beginPath();
                ctx.ellipse(180, 60 + i * 18, 120, rand(3, 8), -0.32, 0, TAU);
                ctx.fill();
            }
            ctx.restore();
            ring(0, Math.PI); // and the half in front of it.
        });
        // far away: softer, and washed toward the colour of the sky, most of all
        // low down. it stays solid, so that comets pass behind it.
        this.planet = sprite(360, 260, (ctx) => {
            ctx.filter = 'blur(1.1px)';
            ctx.drawImage(planet, 0, 0);
            ctx.filter = 'none';
            ctx.globalCompositeOperation = 'source-atop';
            ctx.fillStyle = 'rgba(54,46,106,0.54)';
            ctx.fillRect(0, 0, 360, 260);
            const low = ctx.createLinearGradient(0, 60, 0, 220);
            low.addColorStop(0, 'rgba(54,46,106,0)');
            low.addColorStop(1, 'rgba(54,46,106,0.55)');
            ctx.fillStyle = low;
            ctx.fillRect(0, 0, 360, 260);
        });
        this.moon = sprite(96, 96, (ctx) => {
            const body = ctx.createRadialGradient(36, 32, 4, 48, 48, 46);
            body.addColorStop(0, '#f4fbff');
            body.addColorStop(0.6, '#93b6dd');
            body.addColorStop(1, '#33466f');
            ctx.fillStyle = body;
            ctx.beginPath();
            ctx.arc(48, 48, 44, 0, TAU);
            ctx.fill();
            ctx.fillStyle = 'rgba(50,70,120,0.28)';
            for (const [x, y, r] of [[60, 38, 9], [38, 62, 12], [66, 66, 6], [34, 34, 5]]) {
                ctx.beginPath();
                ctx.arc(x, y, r, 0, TAU);
                ctx.fill();
            }
        });
        this.halo = glow('200,160,255', 256);
        this.moteImages = [glow('130,255,220', 32), glow('255,200,140', 32), glow('210,150,255', 32)];
        this.motes = [];
    }

    populate() {
        this.stars.populate(this.width, this.height);
        this.motes = Array.from({ length: this.width < 700 ? 30 : 70 }, () => ({
            x: rand(0, this.width),
            y: rand(this.height * 0.62, this.height),
            speed: rand(8, 26),
            size: rand(4, 13),
            phase: rand(0, TAU),
            image: pick(this.moteImages),
        }));
    }

    draw(seconds, time) {
        const { ctx, width, height } = this;
        const narrow = width < 700;
        this.stars.draw(ctx, time);

        // comets are farther than the planet, so they are painted first.
        this.meteors.draw(ctx, seconds, width, height * 0.8, this.unit);

        // on narrow screens the copy fills the top, so the planet moves down.
        const px = width * 0.8;
        const py = height * (narrow ? 0.62 : 0.22) + Math.sin(time * 0.4) * 2;
        const ps = (narrow ? 250 : 330) * this.unit;
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = 0.16;
        stamp(ctx, this.halo, px, py, ps * 1.25);
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = 1;
        stamp(ctx, this.planet, px, py, ps, ps * (260 / 360));
        ctx.globalAlpha = 0.95;
        stamp(ctx, this.moon, width * (narrow ? 0.16 : 0.62), height * (narrow ? 0.6 : 0.1) - Math.sin(time * 0.3) * 5, 52 * this.unit);

        // the aurora is in this world's own air, in front of all of that. only a
        // patch of a curtain shows at a time, then fades away again.
        ctx.globalCompositeOperation = 'lighter';
        this.curtains.forEach((curtain, i) => {
            const swell = Math.sin(time * 0.13 + i * 2.4 + this.auroraShift);
            const show = Math.max(0, (swell - 0.3) / 0.7);
            if (!show) return;
            const centre = width * (0.22 + 0.28 * i + 0.14 * Math.sin(time * 0.045 + i * 3));
            const reach = width * (narrow ? 0.55 : 0.32);
            const step = 4;
            // one hanging sheet: its hem waves slowly and its rays are only a
            // faint grain, so neighbouring columns never read as separate drops.
            for (let x = Math.floor((centre - reach) / step) * step; x < centre + reach; x += step) {
                // never below zero: canvas ignores a negative alpha and would
                // paint this column with the previous, solid one.
                const edge = Math.max(0, 1 - ((x - centre) / reach) ** 2);
                const hem = height * (0.31 + 0.07 * i)
                    + height * 0.05 * Math.sin(x * 0.0052 + time * 0.22 + i * 2.1)
                    + height * 0.018 * Math.sin(x * 0.014 - time * 0.31 + i);
                const tall = height * (0.21 + 0.04 * Math.sin(x * 0.009 + time * 0.17 + i * 4));
                const ray = 0.84 + 0.16 * Math.sin(x * 0.058 + time * 0.7 + i * 4) * Math.sin(x * 0.021 - time * 0.4);
                ctx.globalAlpha = 0.34 * ray * edge * show;
                ctx.drawImage(curtain, x, hem - tall, step, tall * 1.1);
            }
        });

        for (const m of this.motes) {
            m.y -= m.speed * seconds;
            if (m.y < height * 0.55) m.y = height + 10;
            const pulse = 0.5 + 0.5 * Math.sin(time * 2 + m.phase);
            ctx.globalAlpha = (0.2 + 0.7 * pulse) * Math.min(1, (m.y - height * 0.55) / 80);
            stamp(ctx, m.image, m.x + Math.sin(time * 0.8 + m.phase) * 14, m.y, m.size);
        }
    }
}

// the sun's rays behind the clouds.
class Climb extends Layer {
    constructor(host, zIndex) {
        super(host, zIndex, 0.4);
        // all rays painted once: turning one picture is far cheaper than
        // blending eleven screen-sized ones every frame.
        this.rays = sprite(512, 512, (ctx) => {
            ctx.translate(256, 256);
            for (let i = 0; i < 11; i++) {
                const reach = i % 2 ? 256 : 170;
                const g = ctx.createLinearGradient(0, 0, reach, 0);
                g.addColorStop(0, 'rgba(255,238,200,0.9)');
                g.addColorStop(1, 'rgba(255,238,200,0)');
                ctx.fillStyle = g;
                ctx.save();
                ctx.rotate((i / 11) * TAU);
                ctx.beginPath();
                ctx.moveTo(0, -2);
                ctx.lineTo(reach, -reach * 0.09);
                ctx.lineTo(reach, reach * 0.09);
                ctx.lineTo(0, 2);
                ctx.fill();
                ctx.restore();
            }
        });
        this.sun = glow('255,236,190', 256, 0.08);
        this.energy = 0;
        this.moved = 0;
        this.dirty = true;
        this.lastScroll = window.scrollY;
    }

    // redrawing over this scene's blurred layers is costly even when nothing
    // changes, so repaint only while the page scrolls and as the rush dies out.
    needsFrame(seconds) {
        if (this.night !== isNight()) {
            this.night = isNight();
            this.dirty = true;
        }
        this.moved = Math.abs(window.scrollY - this.lastScroll);
        this.lastScroll = window.scrollY;
        this.energy = Math.max(this.energy * Math.pow(0.18, seconds), Math.min(1, this.moved / 30));
        const needed = this.dirty || this.energy > 0.04;
        this.dirty = false;
        return needed;
    }

    populate() {
        this.dirty = true;
    }

    draw(seconds, time) {
        const { ctx, width, height } = this;
        if (isNight()) return; // the moon has no rays.

        ctx.globalCompositeOperation = 'lighter';
        // centred on the sun the scene already draws, wherever it is on this screen.
        const disc = this.canvas.parentElement.querySelector('.scene2-shell__sun-disc')?.getBoundingClientRect();
        const origin = this.canvas.getBoundingClientRect();
        const sx = disc ? disc.left + disc.width / 2 - origin.left : width * 0.86;
        const sy = disc ? disc.top + disc.height / 2 - origin.top : height * 0.16;
        ctx.save();
        ctx.translate(sx, sy);
        ctx.rotate(time * 0.04);
        ctx.globalAlpha = 0.11 + 0.03 * Math.sin(time * 0.9);
        stamp(ctx, this.rays, 0, 0, Math.max(width, height) * 1.2);
        ctx.restore();
        ctx.globalAlpha = 0.5 + 0.08 * Math.sin(time * 1.3);
        stamp(ctx, this.sun, sx, sy, 260 * this.unit);


    }
}

// distance is more than size: far clouds are soft, flat and soaked in the blue
// of the sky; "near" ones sit at the focus, crisp and white. LensCloud is the
// blurred layer in front of the focus.
const CLOUD_DEPTHS = {
    far: { width: 300, blur: 1.6, haze: 0.66, tint: '#5aa4ec', alpha: 0.78, wind: 0.012 },
    mid: { width: 520, blur: 0.7, haze: 0.32, tint: '#5599e6', alpha: 0.92, wind: 0.03 },
    near: { width: 1024, blur: 0, haze: 0.03, tint: '#74b6f2', alpha: 0.92, wind: 0.06 },
};

// painted shapes: a tall heap, a long flat bank, a torn wisp and a small lopsided puff.
const CLOUD_SHAPES = {
    heap: 'scene2-cloud-puff-01',
    bank: 'scene2-cloud-puff-02',
    torn: 'scene2-cloud-puff-03',
    puff: 'scene2-cloud-puff-04',
};

function loadCloud(shape, onload) {
    const image = new Image();
    image.onload = () => onload(image);
    image.src = `assets/images/scenes/${CLOUD_SHAPES[shape]}.webp`;
}

// x, y: centre as a share of the screen. w: width as a share of the screen's width.
// neighbours differ in shape so none of them reads as a copy.
const CLOUDS_WIDE = {
    back: [
        { depth: 'far', shape: 'puff', x: 0.50, y: 0.30, w: 0.11 }, { depth: 'far', shape: 'bank', x: 0.70, y: 0.46, w: 0.16 },
        { depth: 'far', shape: 'torn', x: 0.93, y: 0.34, w: 0.17, flip: true }, { depth: 'far', shape: 'heap', x: 0.36, y: 0.58, w: 0.10, flip: true },
        { depth: 'mid', shape: 'bank', x: 0.82, y: 0.64, w: 0.34, flip: true }, { depth: 'mid', shape: 'puff', x: 0.52, y: 0.78, w: 0.19 },
        { depth: 'mid', shape: 'torn', x: 0.66, y: 0.14, w: 0.24 },
    ],
    // near ones hug the right edge: they pass by without hiding the rocket or the copy.
    front: [{ depth: 'near', shape: 'heap', x: 1.02, y: 0.9, w: 0.32 }, { depth: 'near', shape: 'puff', x: 0.97, y: 0.12, w: 0.22, flip: true }],
};
const CLOUDS_NARROW = {
    back: [
        { depth: 'far', shape: 'puff', x: 0.22, y: 0.18, w: 0.24 }, { depth: 'far', shape: 'bank', x: 0.82, y: 0.34, w: 0.36 },
        { depth: 'far', shape: 'torn', x: 0.40, y: 0.52, w: 0.40, flip: true },
        { depth: 'mid', shape: 'puff', x: 0.86, y: 0.66, w: 0.44, flip: true }, { depth: 'mid', shape: 'bank', x: 0.16, y: 0.76, w: 0.70 },
    ],
    front: [{ depth: 'near', shape: 'heap', x: 1.08, y: 0.9, w: 0.68 }],
};

class Clouds extends Layer {
    constructor(host, zIndex, side) {
        super(host, zIndex, 0.75);
        this.section = host.closest('section');
        this.side = side;
        this.items = [];
        this.baked = {};
        this.dirty = true;
        this.lastScroll = window.scrollY;
        const used = new Set([...CLOUDS_WIDE[side], ...CLOUDS_NARROW[side]].map((c) => c.shape));
        used.forEach((shape) => loadCloud(shape, (image) => {
            for (const depth of Object.keys(CLOUD_DEPTHS)) this.baked[`${shape}.${depth}`] = this.bake(image, CLOUD_DEPTHS[depth]);
            this.dirty = true;
        }));
    }

    // paints one distance's look once.
    bake(image, { width, blur, haze, tint }) {
        const height = Math.round(width * image.naturalHeight / image.naturalWidth);
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (blur) ctx.filter = `blur(${blur}px)`;
        ctx.drawImage(image, 0, 0, width, height);
        ctx.filter = 'none';
        ctx.globalCompositeOperation = 'source-atop';
        ctx.globalAlpha = haze;
        ctx.fillStyle = tint;
        ctx.fillRect(0, 0, width, height);
        return canvas;
    }

    populate() {
        const layout = this.width < 700 ? CLOUDS_NARROW : CLOUDS_WIDE;
        this.items = layout[this.side].map((c) => ({ ...c, px: c.x * this.width, py: c.y * this.height }));
        this.dirty = true;
    }

    // clouds hold their place. the wind moves them sideways a little as the story
    // is scrolled, so repainting is only needed while the page scrolls.
    needsFrame() {
        const moved = Math.abs(window.scrollY - this.lastScroll) > 0.5;
        this.lastScroll = window.scrollY;
        const needed = this.dirty || moved;
        this.dirty = false;
        return needed;
    }

    draw() {
        const { ctx, width, height } = this;
        const section = this.canvas.closest('section') ?? this.section;
        const range = section.offsetHeight - window.innerHeight;
        const done = range > 0 ? Math.min(1, Math.max(0, 1 - (window.scrollY - section.offsetTop) / range)) : 0;
        for (const c of this.items) {
            const image = this.baked[`${c.shape}.${c.depth}`];
            if (!image) continue;
            const look = CLOUD_DEPTHS[c.depth];
            const w = c.w * width;
            const h = w * image.height / image.width;
            ctx.save();
            ctx.globalAlpha = look.alpha;
            ctx.translate(c.px - (done - 0.5) * look.wind * width, c.py);
            if (c.flip) ctx.scale(-1, 1);
            ctx.drawImage(image, -w / 2, -h / 2, w, h);
            ctx.restore();
        }
    }
}

// a cloud right in front of the lens: bigger than the screen, far out of focus
// and gone within a moment, like the big blurred leaves in scene1. one at a
// time and only now and then; once it appears it finishes its pass.
class LensCloud extends Layer {
    constructor(host, zIndex) {
        super(host, zIndex, 0.35); // nothing but blur to paint.
        this.soft = [];
        this.pass = null;
        this.wait = 0.4;
        this.dirty = false;
        this.lastScroll = window.scrollY;
        for (const shape of ['torn', 'heap', 'puff']) {
            loadCloud(shape, (image) => {
                // painted small and blurred, then stretched: a very cheap deep blur.
                const canvas = document.createElement('canvas');
                canvas.width = 192;
                canvas.height = Math.round(144 * image.naturalHeight / image.naturalWidth) + 48;
                const ctx = canvas.getContext('2d', { willReadFrequently: true });
                ctx.filter = 'blur(5px)';
                ctx.drawImage(image, 24, 24, 144, canvas.height - 48);
                this.soft.push(canvas);
            });
        }
    }

    populate() {
        this.pass = null;
        this.dirty = true;
    }

    needsFrame(seconds) {
        const scrolling = Math.abs(window.scrollY - this.lastScroll) > 0.5;
        this.lastScroll = window.scrollY;
        this.wait -= seconds;

        if (!this.pass && this.soft.length && scrolling && this.wait <= 0) this.pass = this.launch();
        const needed = !!this.pass || this.dirty; // dirty: clear what was left behind.
        this.dirty = false;
        return needed;
    }

    launch() {
        const { width, height } = this;
        const narrow = width < 700;
        const w = width * (narrow ? rand(1.5, 2) : rand(1, 1.4));
        const image = pick(this.soft);
        const h = w * image.height / image.width;
        const level = rand(0.2, 0.85) * height;
        // the camera stands still, so even the closest cloud only rides the wind:
        // from right to left, level.
        return {
            image,
            w,
            h,
            from: [width + w * 0.5, level],
            to: [-w * 0.5, level + rand(-0.03, 0.03) * height],
            age: 0,
            life: rand(2.2, 3.2),
            alpha: rand(0.35, 0.55),
            flip: Math.random() < 0.5,
        };
    }

    draw(seconds) {
        const p = this.pass;
        if (!p) return;
        p.age += seconds;
        const t = p.age / p.life;
        if (t >= 1) {
            this.pass = null;
            this.wait = rand(2.5, 5);
            return;
        }
        const { ctx } = this;
        ctx.save();
        ctx.globalAlpha = p.alpha * (isNight() ? 0.4 : 1) * Math.min(1, t * 6, (1 - t) * 6);
        ctx.translate(p.from[0] + (p.to[0] - p.from[0]) * t, p.from[1] + (p.to[1] - p.from[1]) * t);
        if (p.flip) ctx.scale(-1, 1);
        ctx.drawImage(p.image, -p.w / 2, -p.h / 2, p.w, p.h);
        ctx.restore();
    }
}

// launch smoke in layers around the launch pad. it tells the scroll's story:
// every puff is placed from the scroll position alone, so it stops when the
// page stops and winds back when the visitor scrolls back.
//
// times are shares of the TakeOff scene's scroll: ignition, then lift-off at
// about 0.52, after which the rocket climbs and the smoke thins out.
const SMOKE_LOOKS = {
    // 1. far behind: wide pale haze, almost the colour of the sky.
    farHaze: {
        shade: { tint: '#a9d4f2', haze: 0.72, blur: 5, under: 'rgba(80,130,175,0.2)' },
        count: 14, born: [0.28, 0.62], life: [0.34, 0.5], size: [0.8, 2.3], spread: [0.3, 1.3], rise: [0.25, 0.75], alpha: 0.6, ground: -0.14,
    },
    // 2. behind the pad: cool billows that climb. the rocket's column lives here.
    back: {
        shade: { tint: '#b9cfe2', haze: 0.45, blur: 2, under: 'rgba(70,95,130,0.4)' },
        count: 26, born: [0.24, 0.64], life: [0.26, 0.42], size: [0.35, 1.25], spread: [0.15, 0.85], rise: [0.12, 0.55], alpha: 0.75, ground: -0.06,
        column: true,
    },
    // 3. is the painted smoke the scene already has.
    // 4. in front of the pad: lit warm by the flame, rolling along the ground.
    front: {
        shade: { tint: '#ffdcb4', haze: 0.34, blur: 0.8, under: 'rgba(96,78,70,0.55)' },
        count: 30, born: [0.22, 0.62], life: [0.2, 0.34], size: [0.22, 0.85], spread: [0.4, 1.9], rise: [-0.02, 0.16], alpha: 0.92, ground: 0.07,
    },
    // 5. closest to the viewer: big, soft and quick to roll past.
    near: {
        shade: { tint: '#f2e6da', haze: 0.3, blur: 7, under: 'rgba(90,85,95,0.35)' },
        count: 12, born: [0.36, 0.62], life: [0.2, 0.32], size: [0.6, 2.1], spread: [1.1, 3.4], rise: [-0.12, 0.08], alpha: 0.55, ground: 0.34,
    },
};

// close enough that neighbours overlap into one column rather than beads.
const COLUMN_PUFFS = 64;
const COLUMN_STEP = 0.07;
const easeOut = (t) => 1 - (1 - t) * (1 - t);

class LaunchSmoke extends Layer {
    constructor(host, zIndex, side, scene) {
        super(host, zIndex, 0.5);
        this.look = SMOKE_LOOKS[side];
        this.scene = scene;
        this.section = scene.closest('section');
        this.sprites = [];
        this.puffs = [];
        this.column = [];
        this.progress = null;
        this.painted = null;
        this.rest = null;
        const find = (selector) => scene.querySelector(selector);
        this.parts = {
            vehicle: find('.scene1-stage__vehicle'),
            rocket: find('.scene1-stage__rocket'),
        };
        for (const shape of ['puff', 'heap']) {
            loadCloud(shape, (image) => {
                this.sprites.push(this.bake(image, this.look.shade));
                this.painted = null;
            });
        }
        this.seed();
    }

    bake(image, { tint, haze, blur, under }) {
        const canvas = document.createElement('canvas');
        canvas.width = 256;
        canvas.height = Math.round(224 * image.naturalHeight / image.naturalWidth) + 32;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        ctx.filter = `blur(${blur}px)`;
        ctx.drawImage(image, 16, 16, 224, canvas.height - 32);
        ctx.filter = 'none';
        ctx.globalCompositeOperation = 'source-atop';
        ctx.globalAlpha = haze;
        ctx.fillStyle = tint;
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        // a darker underside gives each puff volume.
        ctx.globalAlpha = 1;
        const g = ctx.createLinearGradient(0, canvas.height * 0.3, 0, canvas.height);
        g.addColorStop(0, 'rgba(0,0,0,0)');
        g.addColorStop(1, under);
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        return canvas;
    }

    // every puff's whole life is decided once.
    seed() {
        const { count, born, life, size, spread, rise, alpha } = this.look;
        const shape = () => ({
            angle: rand(-0.35, 0.35), turn: rand(-0.5, 0.5), flip: Math.random() < 0.5, pick: Math.random(),
        });
        this.puffs = Array.from({ length: count }, (_, i) => ({
            // spread over the burn, thicker around lift-off. left and right alternate.
            born: born[0] + (born[1] - born[0]) * Math.pow((i + Math.random()) / count, 0.85),
            life: rand(...life),
            side: i % 2 ? 1 : -1,
            from: size[0] * rand(0.7, 1.2),
            to: size[1] * rand(0.75, 1.25),
            reach: rand(...spread),
            rise: rand(...rise),
            start: rand(0, 0.14),
            lift: rand(-0.04, 0.05),
            alpha: alpha * rand(0.75, 1),
            ...shape(),
        }));
        // the column: puffs waiting at set heights for the rocket to pass them.
        this.column = this.look.column ? Array.from({ length: COLUMN_PUFFS }, (_, i) => ({
            height: 0.06 + i * COLUMN_STEP + rand(-0.02, 0.02),
            offset: rand(-0.05, 0.05),
            drift: rand(-0.14, 0.14),
            to: rand(0.45, 0.8),
            passed: null,
            ...shape(),
        })) : [];
    }

    populate() {
        this.painted = null;
        this.rest = null;
    }

    target() {
        const top = this.section.offsetTop;
        const range = this.section.offsetHeight - window.innerHeight;
        // the journey climbs: the scene starts at its bottom.
        return range > 0 ? Math.min(1, Math.max(0, 1 - (window.scrollY - top) / range)) : 0;
    }

    // repaints only when the story moved on.
    needsFrame(seconds) {
        if (!this.sprites.length) return false;
        const target = this.target();
        // eases like the scene's own animation does.
        this.progress = this.progress === null ? target : this.progress + (target - this.progress) * (1 - Math.exp(-seconds * 6));
        if (Math.abs(target - this.progress) < 0.0008) this.progress = target;
        const needed = this.painted === null || Math.abs(this.progress - this.painted) > 0.0005;
        if (needed) this.painted = this.progress;
        return needed;
    }

    stampPuff(p, x, y, width, alpha, turned) {
        const { ctx } = this;
        const image = this.sprites[Math.floor(p.pick * this.sprites.length)];
        const height = width * image.height / image.width;
        ctx.save();
        ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
        ctx.translate(x, y);
        ctx.rotate(p.angle + p.turn * turned);
        if (p.flip) ctx.scale(-1, 1);
        ctx.drawImage(image, -width / 2, -height / 2, width, height);
        ctx.restore();
    }

    draw() {
        const { vehicle, rocket } = this.parts;
        if (!vehicle || !rocket) return;
        const origin = this.canvas.getBoundingClientRect();
        const pad = vehicle.getBoundingClientRect();
        const body = rocket.getBoundingClientRect();
        const unit = Math.max(90, pad.height);
        const x = pad.left + pad.width * 0.5 - origin.left;
        const y = pad.bottom - pad.height * 0.12 - origin.top;
        const now = this.progress;

        for (const p of this.puffs) {
            const t = (now - p.born) / p.life;
            if (t <= 0 || t >= 1) continue;
            const out = easeOut(t);
            this.stampPuff(p,
                x + p.side * (p.start + p.reach * out) * unit,
                y + (this.look.ground + p.lift - p.rise * out) * unit,
                (p.from + (p.to - p.from) * out) * unit,
                p.alpha * Math.min(1, t * 6) * Math.pow(1 - t, 1.2),
                t);
        }

        // how high the rocket sits over the pad, compared with before lift-off.
        const height = pad.bottom - body.bottom;
        if (now < 0.3 || this.rest === null) this.rest = height;
        const lifted = (height - this.rest) / unit;
        const foot = body.bottom - origin.top + (height - this.rest); // nozzle at rest.
        for (const p of this.column) {
            if (lifted <= p.height) {
                p.passed = null; // the rocket is below it again.
                continue;
            }
            if (p.passed === null) p.passed = now;
            const t = Math.min(1, Math.max(0, now - p.passed) / 0.3);
            this.stampPuff(p,
                x + (p.offset + p.drift * t) * unit + (body.left + body.width * 0.5 - pad.left - pad.width * 0.5),
                foot - p.height * unit,
                (0.28 + (p.to - 0.28) * easeOut(t)) * unit,
                0.5 * (1 - Math.pow(t, 1.6)) * Math.min(1, (1 - now) * 5),
                t);
        }
    }
}

// a small canvas that follows something in a scene. repainting only a patch is
// far cheaper than a full-screen layer over the blurred ones.
class Patch {
    constructor(host, zIndex) {
        this.host = host;
        this.canvas = document.createElement('canvas');
        this.canvas.setAttribute('aria-hidden', 'true');
        Object.assign(this.canvas.style, { position: 'absolute', left: '0', top: '0', pointerEvents: 'none', zIndex });
        host.appendChild(this.canvas);
        this.ctx = this.canvas.getContext('2d');
        this.size = 0;
        this.frame = null;
        this.previous = 0;
        new IntersectionObserver((entries) => (entries.at(-1).isIntersecting ? this.start() : this.stop()))
            .observe(host);
    }

    // centres the patch on (x, y) of the host. resizes only when it has to.
    place(x, y, size) {
        if (Math.abs(size - this.size) > 2) {
            this.size = Math.round(size);
            this.canvas.width = this.canvas.height = this.size;
            this.canvas.style.width = this.canvas.style.height = `${this.size}px`;
        }
        this.canvas.style.transform = `translate(${x - this.size / 2}px, ${y - this.size / 2}px)`;
    }

    start() {
        if (this.frame) return;
        this.previous = performance.now();
        const step = (now) => {
            this.frame = requestAnimationFrame(step);
            // half the display rate is plenty here, and every repaint makes the
            // browser blend this scene's filtered layers again.
            if (now - this.previous < 30) return;
            const seconds = Math.min(now - this.previous, 66) / 1000;
            this.previous = now;
            this.tick(seconds);
        };
        this.frame = requestAnimationFrame(step);
    }

    stop() {
        cancelAnimationFrame(this.frame);
        this.frame = null;
    }
}

// glints around the sun. like pepper in food: few and small, drifting out along
// its rays, and now and then one sharp flash so they are really noticed.
class SunGlints extends Patch {
    constructor(host, zIndex, sun) {
        super(host, zIndex);
        this.sun = sun;
        this.glints = [];
        this.flash = null;
        this.nextGlint = 0.3;
        this.nextFlash = 1.6;
        this.core = glow('255,250,232', 64, 0.22);
        this.halo = glow('255,226,160', 128);
        // moonlight bleeding past the rim: strongest at the edge of the disc
        // (0.38 of this sprite's radius) and gone well before the sprite ends.
        this.bloom = sprite(256, 256, (ctx) => {
            const g = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
            // faint over the disc itself, so its craters stay visible.
            g.addColorStop(0, 'rgba(214,228,255,0.04)');
            g.addColorStop(0.32, 'rgba(214,228,255,0.1)');
            g.addColorStop(0.39, 'rgba(200,218,255,0.55)');
            g.addColorStop(0.5, 'rgba(165,192,255,0.22)');
            g.addColorStop(0.7, 'rgba(140,170,250,0.06)');
            g.addColorStop(1, 'rgba(130,160,240,0)');
            ctx.fillStyle = g;
            ctx.fillRect(0, 0, 256, 256);
        });
        this.beam = sprite(128, 8, (ctx) => {
            const g = ctx.createLinearGradient(0, 0, 128, 0);
            g.addColorStop(0, 'rgba(255,230,180,0)');
            g.addColorStop(0.5, 'rgba(255,255,245,1)');
            g.addColorStop(1, 'rgba(255,230,180,0)');
            ctx.fillStyle = g;
            ctx.fillRect(0, 3, 128, 2);
        });
    }

    // a point on the ring around the sun, as angle and distance.
    spot(near, far) {
        return { angle: rand(0, TAU), distance: rand(near, far) };
    }

    star(x, y, reach, alpha) {
        const { ctx } = this;
        ctx.globalAlpha = alpha;
        stamp(ctx, this.core, x, y, reach * 0.55);
        stamp(ctx, this.beam, x, y, reach * 2, 4);
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(Math.PI / 2);
        stamp(ctx, this.beam, 0, 0, reach * 2, 4);
        ctx.restore();
    }

    // stars around the moon: they stay put and breathe. no halo, no burst.
    twinkle(seconds, middle, radius) {
        this.clock = (this.clock ?? 0) + seconds;
        // the moon is 0.432 of its element wide (see the clip-path in the css).
        const moon = this.sun.getBoundingClientRect().width * 0.432;
        this.ctx.globalAlpha = 0.92 + 0.08 * Math.sin(this.clock * 0.9);
        stamp(this.ctx, this.bloom, middle, middle, moon / 0.38);
        this.stars ??= Array.from({ length: 11 }, () => ({
            ...this.spot(0.45, 1.35), phase: rand(0, TAU), speed: rand(0.9, 2.4), reach: rand(0.025, 0.07) * radius,
        }));
        for (const star of this.stars) {
            const shine = 0.5 + 0.5 * Math.sin(this.clock * star.speed + star.phase);
            this.star(middle + Math.cos(star.angle) * star.distance * radius, middle + Math.sin(star.angle) * star.distance * radius,
                star.reach, 0.2 + 0.75 * shine * shine);
        }
    }

    tick(seconds) {
        const pin = this.host.getBoundingClientRect();
        const box = this.sun.getBoundingClientRect();
        const radius = Math.max(box.width, 80);
        this.place(box.left + box.width / 2 - pin.left, box.top + box.height / 2 - pin.top, radius * 3);
        const { ctx, size } = this;
        ctx.clearRect(0, 0, size, size);
        ctx.globalCompositeOperation = 'lighter';
        const middle = size / 2;

        if (isNight()) {
            this.twinkle(seconds, middle, radius);
            return;
        }

        if ((this.nextGlint -= seconds) <= 0 && this.glints.length < 5) {
            this.glints.push({ ...this.spot(0.22, 0.65), age: 0, life: rand(1.4, 2.6), reach: rand(0.05, 0.1) * radius });
            this.nextGlint = rand(0.35, 0.9);
        }
        this.glints = this.glints.filter((g) => (g.age += seconds) < g.life);
        for (const g of this.glints) {
            const t = g.age / g.life;
            const d = (g.distance + 0.35 * t) * radius; // slowly outward.
            const shine = Math.sin(t * Math.PI) * (0.65 + 0.35 * Math.sin(g.age * 22));
            this.star(middle + Math.cos(g.angle) * d, middle + Math.sin(g.angle) * d, g.reach, Math.max(0, shine) * 0.85);
        }

        if ((this.nextFlash -= seconds) <= 0) {
            this.flash = { ...this.spot(0.15, 0.55), age: 0, life: 0.55 };
            this.nextFlash = rand(3.2, 6);
        }
        const f = this.flash;
        if (f && (f.age += seconds) < f.life) {
            // up in an instant, gone more slowly.
            const t = f.age / f.life;
            const burst = t < 0.18 ? t / 0.18 : Math.pow(1 - (t - 0.18) / 0.82, 2);
            const x = middle + Math.cos(f.angle) * f.distance * radius;
            const y = middle + Math.sin(f.angle) * f.distance * radius;
            ctx.globalAlpha = 0.6 * burst;
            stamp(ctx, this.halo, x, y, radius * 0.6 * (0.6 + 0.4 * burst));
            this.star(x, y, radius * 0.42 * burst + 4, burst);
        }
    }
}

// the stars of scene2's night sky, behind the clouds. painted once: they do
// not move, and the few that twinkle are in SunGlints.
class NightStars extends Layer {
    constructor(host, zIndex) {
        super(host, zIndex);
        this.dirty = true;
        new MutationObserver(() => { this.dirty = true; })
            .observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    }

    populate() {
        this.dirty = true;
    }

    needsFrame() {
        const needed = this.dirty;
        this.dirty = false;
        return needed;
    }

    draw() {
        if (!isNight()) return;
        const { ctx, width, height } = this;
        const count = Math.round(Math.min(220, (width * height) / 4200));
        for (let i = 0; i < count; i++) {
            // a fixed scatter, so repainting never reshuffles the sky.
            const at = (n) => (Math.sin(i * 12.9898 + n * 78.233) * 43758.5453 % 1 + 1) % 1;
            const y = Math.pow(at(2), 1.4) * height * 0.75;
            const size = 0.6 + at(3) * at(3) * 1.8;
            ctx.globalAlpha = (0.35 + 0.65 * at(4)) * (1 - y / (height * 0.85));
            ctx.fillStyle = at(5) > 0.85 ? '#ffe9c8' : '#e4eeff';
            ctx.fillRect(at(1) * width, y, size, size);
        }
    }
}

// scene1's own sparks, tilted to follow scene2's rocket: the same shapes and
// colours, and like there they flow with the scroll.
class TiltedSparks extends Scene1SparkLayer {
    // the host is rotated, so measure it by its layout box.
    resize() {
        if (!this.canvas || !this.ctx || !this.host) return;
        this.width = this.host.offsetWidth;
        this.height = this.host.offsetHeight;
        this.canvas.width = Math.round(this.width * this.pixelRatio);
        this.canvas.height = Math.round(this.height * this.pixelRatio);
        this.canvas.style.width = `${this.width}px`;
        this.canvas.style.height = `${this.height}px`;
        this.ctx.setTransform(this.pixelRatio, 0, 0, this.pixelRatio, 0, 0);
        this.render();
    }

    _getEmitterPoint() {
        return { x: this.width / 2, y: this.height / 2 };
    }

    _emissionStrength() {
        return this.burn ?? 0;
    }
}

function followWithSparks(pin, rocket, flame) {
    const host = document.createElement('div');
    host.id = 'scene2-sparks';
    host.setAttribute('aria-hidden', 'true');
    // local units of scene1's sparks. scaled up to this rocket by transform.
    Object.assign(host.style, { position: 'absolute', left: '0', top: '0', width: '320px', height: '720px', pointerEvents: 'none', zIndex: '5' });
    pin.appendChild(host);
    rocket.id ||= 'scene2-rocket-core';
    flame.id ||= 'scene2-rocket-flame';
    const sparks = new TiltedSparks({ hostSelector: '#scene2-sparks', fireSelector: `#${flame.id}` });
    if (!sparks.enabled) return;

    const section = pin.closest('section');
    let progress = null;
    let painted = '';
    let placed = '';
    let sharpness = 0;
    let frame = null;
    let previous = 0;

    const step = (now) => {
        const seconds = Math.min(now - previous, 50) / 1000;
        previous = now;
        const area = pin.getBoundingClientRect();
        const body = rocket.getBoundingClientRect();
        const fire = flame.getBoundingClientRect();
        const cx = body.left + body.width / 2;
        const cy = body.top + body.height / 2;
        const dx = fire.left + fire.width / 2 - cx;
        const dy = fire.top + fire.height / 2 - cy;
        const length = Math.hypot(dx, dy) || 1;
        // the nozzle sits just behind the rocket's middle, toward the flame.
        const nx = cx + (dx / length) * body.width * 0.07 - area.left;
        const ny = cy + (dy / length) * body.width * 0.07 - area.top;
        const scale = body.width / 420;
        const burning = ny > -body.width && ny < area.height + body.width * 0.2 && Number(getComputedStyle(flame).opacity) > 0.15;

        // keep the picture sharp at the size it is shown.
        const ratio = Math.min(2, Math.max(0.75, scale * (window.devicePixelRatio || 1)));
        if (Math.abs(ratio - sharpness) > 0.1) {
            sharpness = sparks.pixelRatio = ratio;
            sparks.resize();
        }

        const transform = `translate(${(nx - 160).toFixed(1)}px, ${(ny - 360).toFixed(1)}px) rotate(${Math.atan2(-dx, dy).toFixed(3)}rad) scale(${scale.toFixed(3)})`;
        if (burning && transform !== placed) host.style.transform = placed = transform;

        const range = section.offsetHeight - window.innerHeight;
        const target = range > 0 ? Math.min(1, Math.max(0, 1 - (window.scrollY - section.offsetTop) / range)) : 0;
        progress = progress === null ? target : progress + (target - progress) * (1 - Math.exp(-seconds * 6));
        const state = `${burning} ${progress.toFixed(4)}`;
        if (state !== painted) {
            painted = state;
            sparks.burn = burning ? 1 : 0;
            sparks.setProgress(progress);
        }
        frame = requestAnimationFrame(step);
    };

    new IntersectionObserver((entries) => {
        cancelAnimationFrame(frame);
        if (entries.at(-1).isIntersecting) {
            previous = performance.now();
            frame = requestAnimationFrame(step);
        }
    }).observe(pin);
}

export function startAmbientFx() {
    if (reducedMotion) return;

    const pinned = (id) => document.querySelector(`#${id} .pin-bg`);
    const sky = pinned('UprisingRocket');
    const belt = pinned('AsteroidBelt');
    const landing = pinned('DreamLanding');

    const anchor = document.querySelector('#scene1-terrain-anchor');
    const takeOff = pinned('TakeOff');
    if (anchor && takeOff) {
        // vehicle is 4, hill and painted smoke are 5.
        new LaunchSmoke(anchor.parentElement, 2, 'farHaze', takeOff);
        new LaunchSmoke(anchor.parentElement, 3, 'back', takeOff);
        new LaunchSmoke(anchor.parentElement, 6, 'front', takeOff);
        new LaunchSmoke(anchor.parentElement, 7, 'near', takeOff);
    }

    if (sky) {
        new Clouds(sky, 2, 'back');   // behind the painted cloud layers and the rocket.
        new Clouds(sky, 15, 'front'); // in front of them.
        new Climb(sky, 15);
        new LensCloud(sky, 17);       // before the lens, still under the copy (20).
        const sun = sky.querySelector('.scene2-shell__sun-disc');
        const rocket = sky.querySelector('.scene2-shell__rocket-core');
        const flame = sky.querySelector('.scene2-shell__rocket-flame');
        if (sun) new SunGlints(sky, 3, sun); // beside the sun, behind the near clouds.
        // above the flame, below the clouds that pass in front of the rocket.
        if (rocket && flame) followWithSparks(sky, rocket, flame);
        new NightStars(sky, 1);
    }
    // above the backdrop pictures, below the planet, the rocket and the copy.
    if (belt) new DeepSpace(belt, 3);
    if (landing) new AlienSky(landing, 3);
}
