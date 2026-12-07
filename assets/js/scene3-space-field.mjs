import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.164.1/build/three.module.min.js";

const prefersReducedMotion = typeof window !== "undefined"
  && typeof window.matchMedia === "function"
  && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const clamp01 = (value) => Math.max(0, Math.min(1, value));
const mix = (from, to, amount) => from + (to - from) * amount;

const smoothstep = (edge0, edge1, value) => {
  if (edge0 === edge1) {
    return value >= edge1 ? 1 : 0;
  }

  const t = clamp01((value - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
};

const wrapRange = (value, min, max) => {
  const span = max - min;

  if (!Number.isFinite(span) || span <= 0) {
    return value;
  }

  let wrapped = (value - min) % span;

  if (wrapped < 0) {
    wrapped += span;
  }

  return min + wrapped;
};

// radians per second.
const PLANET_SPIN_SPEED = 0.05;

// colour that distance mixes into things out here.
const SPACE_HAZE = "rgb(44, 38, 92)";

const RIM_VERTEX = /* glsl */ `
  varying vec3 vNormal;
  varying vec3 vView;
  varying vec2 vUv;
  void main() {
    vec4 viewPosition = modelViewMatrix * vec4(position, 1.0);
    vNormal = normalize(normalMatrix * normal);
    vView = normalize(-viewPosition.xyz);
    vUv = uv;
    gl_Position = projectionMatrix * viewPosition;
  }
`;

// glow around the planet, drawn on the back of a larger shell: nothing at the
// shell's outline, strongest where it meets the planet. uEdge is that angle.
const HALO_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  uniform float uEdge;
  varying vec3 vNormal;
  varying vec3 vView;
  void main() {
    float depth = clamp(-dot(vNormal, vView) / uEdge, 0.0, 1.0);
    gl_FragColor = vec4(uColor, pow(depth, 2.4) * uOpacity);
    #include <colorspace_fragment>
  }
`;

// thin air over the planet's own edge.
const LIMB_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  varying vec3 vNormal;
  varying vec3 vView;
  void main() {
    float facing = clamp(dot(vNormal, vView), 0.0, 1.0);
    gl_FragColor = vec4(uColor, pow(1.0 - facing, 2.6) * smoothstep(0.0, 0.16, facing) * uOpacity);
    #include <colorspace_fragment>
  }
`;

// clouds that thin out toward the edge so their shell has no visible outline.
const CLOUD_FRAGMENT = /* glsl */ `
  uniform sampler2D uMap;
  uniform vec2 uRepeat;
  uniform vec2 uOffset;
  uniform float uOpacity;
  varying vec3 vNormal;
  varying vec3 vView;
  varying vec2 vUv;
  void main() {
    vec4 texel = texture2D(uMap, vUv * uRepeat + uOffset);
    float facing = clamp(dot(vNormal, vView), 0.0, 1.0);
    gl_FragColor = vec4(texel.rgb, texel.a * smoothstep(0.05, 0.75, facing) * uOpacity);
    #include <colorspace_fragment>
  }
`;

const randomBetween = (min, max) => min + Math.random() * (max - min);

// the belt's centre line, in screen units from -1 to 1 (up is positive): a
// shallow arc rising to the right.
export const beltHeight = (x) => -0.16 + 0.34 * x - 0.1 * x * x;
const beltSlope = (x) => 0.34 - 0.2 * x;

export const beltLayout = (narrow) => {
  const gaussian = () => (Math.random() + Math.random() + Math.random() - 1.5) / 1.5;
  const rocks = Array.from({ length: narrow ? 300 : 480 }, () => {
    const x = randomBetween(-1.15, 1.05);
    // mostly packed along the centre line, thicker in places, with a few strays.
    const thickness = 0.11 + 0.05 * Math.sin(x * 4.3 + 1.2);
    const across = gaussian() * (Math.random() < 0.1 ? 0.5 : thickness * 1.5);
    const big = Math.pow(Math.random(), 5); // many pebbles, a few boulders.
    return {
      x,
      across,
      size: (0.17 + big * 1.2 + Math.random() * 0.16) * (narrow ? 0.85 : 1),
      opacity: randomBetween(0.7, 0.9),
      // distant things hardly move: little approach, drift and spin.
      depth: randomBetween(39, 51),
      travelDistance: randomBetween(1.5, 2.5),
      flow: randomBetween(0.02, 0.04),
      radialDrift: randomBetween(0.5, 1),
      stretch: randomBetween(0.85, 1.15),
      rotation: randomBetween(0, Math.PI * 2),
      spin: randomBetween(-0.15, 0.15),
    };
  });
  const dust = Array.from({ length: 13 }, (_, i) => {
    const x = -1.12 + i * 0.19 + randomBetween(-0.05, 0.05);
    return {
      x,
      y: beltHeight(x) + gaussian() * 0.04,
      depth: 56,
      width: randomBetween(9, 14) * (narrow ? 0.6 : 1),
      height: randomBetween(2.6, 4.4),
      opacity: randomBetween(0.14, 0.26),
    };
  });
  return { rocks, dust };
};

const isIPadLike = typeof navigator !== "undefined"
  && (
    /iPad|iPhone|iPod/.test(navigator.platform)
    || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
  );

export class Scene3SpaceField {
  constructor({ host, shell }) {
    this.host = host;
    this.shell = shell;
    this.width = 0;
    this.height = 0;
    this.progress = 0;
    this.enabled = false;

    if (!this.host || prefersReducedMotion || isIPadLike) {
      this._enableFallback();
      return;
    }

    try {
      this._init();
    } catch (error) {
      console.warn("Scene3SpaceField WebGL disabled:", error);
      this.destroy();
      this._enableFallback();
    }
  }

  _enableFallback() {
    this.shell?.classList.add("scene3-shell--fallback");
  }

  _disableFallback() {
    this.shell?.classList.remove("scene3-shell--fallback");
  }

  _init() {
    this.renderer = new THREE.WebGLRenderer({
      alpha: true,
      antialias: true,
      powerPreference: "high-performance",
      premultipliedAlpha: true,
    });
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.domElement.setAttribute("aria-hidden", "true");
    this.renderer.domElement.style.width = "100%";
    this.renderer.domElement.style.height = "100%";
    this.renderer.domElement.style.display = "block";
    this.host.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(42, 1, 0.1, 160);
    this.camera.position.set(0, 0, 24);

    const ambient = new THREE.AmbientLight(0x8ab6ff, 1.35);
    const rimLight = new THREE.DirectionalLight(0xa8d7ff, 1.8);
    rimLight.position.set(-6, 4, 12);
    const fillLight = new THREE.DirectionalLight(0xffd29e, 0.75);
    fillLight.position.set(8, -2, 10);

    this.scene.add(ambient, rimLight, fillLight);

    this.root = new THREE.Group();
    this.scene.add(this.root);
    this._trailSourceWorld = new THREE.Vector3();
    this._trailPlanetEdgeWorld = new THREE.Vector3();
    this._trailHeadWorld = new THREE.Vector3();
    this._trailTailWorld = new THREE.Vector3();
    this._trailMidWorld = new THREE.Vector3();
    this._trailSourceScreen = new THREE.Vector3();
    this._trailPlanetEdgeScreen = new THREE.Vector3();
    this._trailHeadScreen = new THREE.Vector3();
    this._trailTailScreen = new THREE.Vector3();
    this._beltDirectionWorld = new THREE.Vector3();
    this._beltRightWorld = new THREE.Vector3();
    this._beltUpWorld = new THREE.Vector3();
    this._asteroidPositionWorld = new THREE.Vector3();
    this._largeTargetWorld = new THREE.Vector3();
    this._largeRouteWorld = new THREE.Vector3();
    this._planetSourceState = {};

    this._createPreviewPlanet();
    this._createAsteroidSprites();
    this.farDust = this._createParticleField({
      count: 760,
      color: 0xd8e8ff,
      size: 0.14,
      opacity: 0.3,
      xRange: 13,
      yRange: 8,
      zRange: [-54, -24],
      zEndRange: [18, 30],
      travel: 1.85,
      sway: 0.12,
      expandStart: 0.64,
      expandEnd: 1.56,
      rotationScale: 0.05,
    });
    this.midParticles = this._createParticleField({
      count: 260,
      color: 0xf3f7ff,
      size: 0.22,
      opacity: 0.48,
      xRange: 8.8,
      yRange: 5.6,
      zRange: [-34, -12],
      zEndRange: [24, 38],
      travel: 2.65,
      sway: 0.16,
      expandStart: 0.72,
      expandEnd: 1.86,
      rotationScale: -0.04,
    });
    this._createStreaks(0);

    this.enabled = true;
    this._disableFallback();
    this.resize();
    this.setProgress(0);
    this._startPlanetSpin();
  }

  _createEarthTexture() {
    const canvas = document.createElement("canvas");
    const size = 512;

    canvas.width = size;
    canvas.height = size;

    const ctx = canvas.getContext("2d");
    const fillGradient = ctx.createLinearGradient(0, 0, size, size);
    fillGradient.addColorStop(0, "#63b8ff");
    fillGradient.addColorStop(0.52, "#2d8ad1");
    fillGradient.addColorStop(1, "#0f4b8d");
    ctx.fillStyle = fillGradient;
    ctx.fillRect(0, 0, size, size);

    const glow = ctx.createRadialGradient(size * 0.44, size * 0.36, size * 0.04, size * 0.44, size * 0.36, size * 0.56);
    glow.addColorStop(0, "rgba(255,255,255,0.48)");
    glow.addColorStop(0.45, "rgba(255,255,255,0.08)");
    glow.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, size, size);

    ctx.fillStyle = "rgba(101, 213, 154, 0.82)";
    ctx.beginPath();
    ctx.ellipse(size * 0.34, size * 0.4, size * 0.12, size * 0.08, -0.3, 0, Math.PI * 2);
    ctx.fill();

    ctx.beginPath();
    ctx.ellipse(size * 0.64, size * 0.58, size * 0.18, size * 0.09, 0.24, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "rgba(179, 244, 200, 0.48)";
    ctx.beginPath();
    ctx.ellipse(size * 0.5, size * 0.3, size * 0.08, size * 0.04, 0.4, 0, Math.PI * 2);
    ctx.fill();

    const texture = new THREE.CanvasTexture(canvas);
    texture.needsUpdate = true;
    return texture;
  }

  _createEarth() {
    const earthTexture = this._createEarthTexture();
    const geometry = new THREE.SphereGeometry(2.4, 48, 48);

    this.earthMaterial = new THREE.MeshStandardMaterial({
      map: earthTexture,
      color: 0xffffff,
      roughness: 0.94,
      metalness: 0,
      emissive: 0x184781,
      emissiveIntensity: 0.16,
      transparent: true,
      opacity: 1,
    });

    this.atmosphereMaterial = new THREE.MeshBasicMaterial({
      color: 0x9be0ff,
      transparent: true,
      opacity: 0.32,
      side: THREE.BackSide,
      depthWrite: false,
    });

    this.earthGroup = new THREE.Group();
    this.earthMesh = new THREE.Mesh(geometry, this.earthMaterial);
    this.earthAtmosphere = new THREE.Mesh(
      geometry.clone(),
      this.atmosphereMaterial,
    );
    this.earthAtmosphere.scale.setScalar(1.09);

    this.earthGroup.add(this.earthMesh, this.earthAtmosphere);
    this.root.add(this.earthGroup);
    this.earthTexture = earthTexture;
  }

  _createPreviewPlanet() {
    const textureLoader = new THREE.TextureLoader();
    this.previewPlanetTexture = textureLoader.load("assets/images/scenes/scene3-target-planet-surface-texture.webp");
    this.previewPlanetAtmosphereTexture = textureLoader.load("assets/images/scenes/scene3-target-planet-atmosphere.webp");

    this.previewPlanetTexture.colorSpace = THREE.SRGBColorSpace;
    this.previewPlanetTexture.wrapS = THREE.RepeatWrapping;
    this.previewPlanetTexture.wrapT = THREE.ClampToEdgeWrapping;
    this.previewPlanetTexture.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy?.() || 1);

    this.previewPlanetAtmosphereTexture.colorSpace = THREE.SRGBColorSpace;
    this.previewPlanetAtmosphereTexture.wrapS = THREE.RepeatWrapping;
    this.previewPlanetAtmosphereTexture.wrapT = THREE.ClampToEdgeWrapping;
    // the image has transparent bands of about 12% at the top and bottom, which
    // showed as empty ellipses at the poles. sample only its opaque middle.
    this.previewPlanetAtmosphereTexture.repeat.y = 0.75;
    this.previewPlanetAtmosphereTexture.offset.y = 0.125;
    this.previewPlanetAtmosphereTexture.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy?.() || 1);

    this.previewPlanetGeometry = new THREE.SphereGeometry(4.1, 64, 64);

    this.previewPlanetMaterial = new THREE.MeshStandardMaterial({
      map: this.previewPlanetTexture,
      color: 0xffffff,
      roughness: 0.82,
      metalness: 0.01,
      emissive: 0x6f58d8,
      emissiveIntensity: 0.38,
      transparent: true,
      opacity: 1,
      depthWrite: true,
      depthTest: true,
    });

    const rimMaterial = (fragmentShader, uniforms, side = THREE.FrontSide) => new THREE.ShaderMaterial({
      vertexShader: RIM_VERTEX,
      fragmentShader,
      uniforms,
      side,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    // the halo shell is 1.14 times the planet: its outline meets the planet's at
    // cos = sqrt(1 - (1 / 1.14)^2).
    this.previewPlanetAtmosphereMaterial = rimMaterial(HALO_FRAGMENT, {
      uColor: { value: new THREE.Color(0x9db4ff) },
      uOpacity: { value: 0.8 },
      uEdge: { value: Math.sqrt(1 - (1 / 1.14) ** 2) },
    }, THREE.BackSide);

    this.previewPlanetLimbMaterial = rimMaterial(LIMB_FRAGMENT, {
      uColor: { value: new THREE.Color(0xc3d2ff) },
      uOpacity: { value: 0.7 },
    });

    this.previewPlanetCloudMaterial = rimMaterial(CLOUD_FRAGMENT, {
      uMap: { value: this.previewPlanetAtmosphereTexture },
      uRepeat: { value: this.previewPlanetAtmosphereTexture.repeat },
      uOffset: { value: this.previewPlanetAtmosphereTexture.offset },
      uOpacity: { value: 0.22 },
    });

    this.previewPlanetRingGeometry = new THREE.RingGeometry(5.9, 7.6, 96);
    this.previewPlanetRingMaterial = new THREE.MeshBasicMaterial({
      color: 0xf2dfbf,
      transparent: true,
      opacity: 0.52,
      side: THREE.DoubleSide,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
    });

    this.previewPlanetGroup = new THREE.Group();
    this.previewPlanetMesh = new THREE.Mesh(
      this.previewPlanetGeometry,
      this.previewPlanetMaterial,
    );
    this.previewPlanetMesh.renderOrder = 31;
    this.previewPlanetAtmosphere = new THREE.Mesh(
      this.previewPlanetGeometry,
      this.previewPlanetAtmosphereMaterial,
    );
    this.previewPlanetAtmosphere.scale.setScalar(1.14);

    this.previewPlanetClouds = new THREE.Mesh(
      this.previewPlanetGeometry,
      this.previewPlanetCloudMaterial,
    );
    this.previewPlanetClouds.scale.setScalar(1.045);
    this.previewPlanetClouds.renderOrder = 32;

    this.previewPlanetRing = new THREE.Mesh(
      this.previewPlanetRingGeometry,
      this.previewPlanetRingMaterial,
    );
    this.previewPlanetRing.rotation.x = Math.PI * 0.47;
    this.previewPlanetRing.rotation.y = -0.16;
    this.previewPlanetRing.position.set(0, 0.08, 0);
    // after the planet and its clouds: the near half passes in front of the planet
    // and the planet's depth hides the far half.
    this.previewPlanetRing.renderOrder = 32.5;
    this.previewPlanetAtmosphere.renderOrder = 33;
    this.previewPlanetLimb = new THREE.Mesh(this.previewPlanetGeometry, this.previewPlanetLimbMaterial);
    this.previewPlanetLimb.scale.setScalar(1.004);
    this.previewPlanetLimb.renderOrder = 33;

    this.previewPlanetGroup.add(this.previewPlanetRing, this.previewPlanetMesh, this.previewPlanetClouds, this.previewPlanetLimb, this.previewPlanetAtmosphere);
    this.root.add(this.previewPlanetGroup);
  }

  _createAsteroidSprites() {
    const textureLoader = new THREE.TextureLoader();
    const loadTexture = (path) => {
      const texture = textureLoader.load(path);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.minFilter = THREE.LinearMipmapLinearFilter;
      texture.magFilter = THREE.LinearFilter;
      texture.generateMipmaps = true;
      texture.anisotropy = Math.min(4, this.renderer.capabilities.getMaxAnisotropy?.() || 1);
      return texture;
    };
    const asteroidSources = [
      "assets/images/scenes/scene3-asteroid-small-01.webp",
      "assets/images/scenes/scene3-asteroid-small-02.webp",
      "assets/images/scenes/scene3-asteroid-small-03.webp",
      "assets/images/scenes/scene3-asteroid-small-04.webp",
      "assets/images/scenes/scene3-asteroid-small-05.webp",
    ].map(loadTexture);
    const mediumAsteroidSources = [
      "assets/images/scenes/scene3-asteroid-medium-01.webp",
      "assets/images/scenes/scene3-asteroid-medium-02.webp",
    ].map(loadTexture);
    const largeAsteroidSources = [
      "assets/images/scenes/scene3-asteroid-large-01.webp",
      "assets/images/scenes/scene3-asteroid-large-02.webp",
    ].map(loadTexture);

    this.asteroidTextures = [...asteroidSources, ...mediumAsteroidSources, ...largeAsteroidSources];
    this.asteroidGroup = new THREE.Group();
    this.root.add(this.asteroidGroup);
    this.asteroidSprites = [];

    const layer = {
      count: 220,
      zStart: [-62, -38],
      travelDistance: [3, 7],
      laneX: [-1.08, 1.08],
      laneY: [-0.82, 0.82],
      driftX: [0.995, 1.005],
      driftY: [0.995, 1.005],
      base: [0.285, 0.855], // mean 0.57, +-50%
      stretch: [0.96, 1.08],
      squash: [0.94, 1.04],
      rotation: [-0.2, 0.2],
      spin: [0.04, 0.16],
      radialDrift: [1.6, 3.8],
      color: 0xf2ece4,
      renderOrder: 29,
    };

    const farSources = [1, 2, 3, 4, 5].map((n) =>
      this._hazedTexture(`assets/images/scenes/scene3-asteroid-small-0${n}.webp`, { size: 96, blur: 0.8, haze: 0.26 }));
    this.asteroidTextures.push(...farSources);

    const makeEntry = () => {
      const texture = farSources[Math.floor(Math.random() * farSources.length)];
      const material = new THREE.SpriteMaterial({
        map: texture,
        transparent: true,
        opacity: 1,
        alphaTest: 0.035,
        depthWrite: false,
        depthTest: false,
        toneMapped: false,
        color: layer.color,
      });
      const sprite = new THREE.Sprite(material);
      sprite.renderOrder = layer.renderOrder;
      this.asteroidGroup.add(sprite);

      return {
        sprite,
        laneX: randomBetween(layer.laneX[0], layer.laneX[1]),
        laneY: randomBetween(layer.laneY[0], layer.laneY[1]),
        driftX: randomBetween(layer.driftX[0], layer.driftX[1]),
        driftY: randomBetween(layer.driftY[0], layer.driftY[1]),
        zStart: randomBetween(layer.zStart[0], layer.zStart[1]),
        travelDistance: randomBetween(layer.travelDistance[0], layer.travelDistance[1]),
        scaleBase: randomBetween(layer.base[0], layer.base[1]),
        stretch: randomBetween(layer.stretch[0], layer.stretch[1]),
        squash: randomBetween(layer.squash[0], layer.squash[1]),
        rotationBase: randomBetween(layer.rotation[0], layer.rotation[1]),
        spin: randomBetween(layer.spin[0], layer.spin[1]),
        radialDrift: randomBetween(layer.radialDrift[0], layer.radialDrift[1]),
        phase: Math.random(),
      };
    };

    for (let index = 0; index < layer.count; index += 1) {
      this.asteroidSprites.push(makeEntry());
    }

    this._createMidAsteroids();

    this.mediumAsteroidGroup = new THREE.Group();
    this.root.add(this.mediumAsteroidGroup);
    this.mediumAsteroidSprites = [];

    const mediumLayer = {
      count: 6,
      color: 0xeee5d8,
      renderOrder: 35,
      travelDistance: 148,
    };

    const mediumConfigs = [
      {
        texture: mediumAsteroidSources[0],
        sourceDepth: 11.2,
        sourceNormX: -0.58,
        sourceNormY: -0.42,
        targetDepth: 6.2,
        targetNormX: -0.9,
        targetNormY: -0.7,
        initialRouteOffset: -2.6,
        worldScale: 0.7,
        exitDistance: 12,
        stretch: 1.02,
        squash: 0.96,
        rotationBase: -0.1,
        spin: 0.1,
      },
      {
        texture: mediumAsteroidSources[1],
        sourceDepth: 15.8,
        sourceNormX: -0.44,
        sourceNormY: -0.08,
        targetDepth: 7.8,
        targetNormX: -0.76,
        targetNormY: -0.12,
        initialRouteOffset: -6.8,
        worldScale: 0.85,
        exitDistance: 12,
        stretch: 0.98,
        squash: 0.94,
        rotationBase: 0.08,
        spin: 0.12,
      },
      {
        texture: mediumAsteroidSources[0],
        sourceDepth: 21.6,
        sourceNormX: -0.38,
        sourceNormY: 0.36,
        targetDepth: 9.4,
        targetNormX: -0.62,
        targetNormY: 0.56,
        initialRouteOffset: -8.8,
        worldScale: 0.65,
        exitDistance: 15,
        stretch: 1.04,
        squash: 0.96,
        rotationBase: -0.04,
        spin: 0.09,
      },
      {
        texture: mediumAsteroidSources[1],
        sourceDepth: 12.8,
        sourceNormX: 0.46,
        sourceNormY: -0.34,
        targetDepth: 6.8,
        targetNormX: 0.78,
        targetNormY: -0.62,
        initialRouteOffset: -4.4,
        worldScale: 0.72,
        exitDistance: 12,
        stretch: 1,
        squash: 0.94,
        rotationBase: 0.12,
        spin: 0.11,
      },
      {
        texture: mediumAsteroidSources[0],
        sourceDepth: 18.4,
        sourceNormX: 0.5,
        sourceNormY: 0.06,
        targetDepth: 8.6,
        targetNormX: 0.82,
        targetNormY: 0.08,
        initialRouteOffset: 6.8,
        worldScale: 0.62,
        exitDistance: 14,
        stretch: 1.02,
        squash: 0.95,
        rotationBase: -0.02,
        spin: 0.13,
      },
      {
        texture: mediumAsteroidSources[1],
        sourceDepth: 24.8,
        sourceNormX: 0.42,
        sourceNormY: 0.38,
        targetDepth: 10.2,
        targetNormX: 0.74,
        targetNormY: 0.66,
        initialRouteOffset: -7.6,
        worldScale: 0.60,
        exitDistance: 16,
        stretch: 0.98,
        squash: 0.93,
        rotationBase: 0.05,
        spin: 0.1,
      },
    ];

    const makeMediumEntry = (index) => {
      const config = mediumConfigs[index];
      const material = new THREE.SpriteMaterial({
        map: config.texture,
        transparent: true,
        opacity: 1,
        alphaTest: 0.035,
        depthWrite: false,
        depthTest: false,
        toneMapped: false,
        color: mediumLayer.color,
      });
      const sprite = new THREE.Sprite(material);
      sprite.renderOrder = mediumLayer.renderOrder;
      this.mediumAsteroidGroup.add(sprite);

      return {
        sprite,
        targetDepth: config.targetDepth,
        targetNormX: config.targetNormX,
        targetNormY: config.targetNormY,
        sourceDepth: config.sourceDepth,
        sourceNormX: config.sourceNormX,
        sourceNormY: config.sourceNormY,
        distributedStart: true,
        worldScale: config.worldScale,
        initialRouteOffset: config.initialRouteOffset,
        travelDistance: mediumLayer.travelDistance,
        exitDistance: config.exitDistance,
        stretch: config.stretch,
        squash: config.squash,
        rotationBase: config.rotationBase,
        spin: config.spin,
      };
    };

    for (let index = 0; index < mediumLayer.count; index += 1) {
      this.mediumAsteroidSprites.push(makeMediumEntry(index));
    }

    this.largeAsteroidGroup = new THREE.Group();
    this.root.add(this.largeAsteroidGroup);
    this.largeAsteroidSprites = [];

    const largeLayer = {
      count: 3,
      color: 0xf1e7da,
      renderOrder: 36,
      travelDistance: 236,
    };

    const largeConfigs = [
      {
        texture: largeAsteroidSources[0],
        sourceNormX: -1.22,
        sourceNormY: -1.1,
        targetDepth: 5.2,
        targetNormX: -0.92,
        targetNormY: -0.72,
        routeBackOffset: -12.4,
        initialRouteOffset: 1.2,
        worldScale: 3.83,
        exitDistance: 12,
        stretch: 1.02,
        squash: 0.94,
        rotationBase: -0.08,
        spin: 0.12,
      },
      {
        texture: largeAsteroidSources[1],
        sourceNormX: -1.16,
        sourceNormY: 1.06,
        targetDepth: 5.7,
        targetNormX: -0.84,
        targetNormY: 0.82,
        routeBackOffset: 65.8,
        initialRouteOffset: 1.5,
        worldScale: 4.07,
        exitDistance: 14,
        stretch: 0.98,
        squash: 0.92,
        rotationBase: 0.06,
        spin: 0.16,
      },
      {
        texture: largeAsteroidSources[0],
        sourceNormX: 1.28,
        sourceNormY: 0.08,
        targetDepth: 6.1,
        targetNormX: 0.9,
        targetNormY: 0.18,
        routeBackOffset: 15.6,
        initialRouteOffset: 1.8,
        worldScale: 4.28,
        exitDistance: 16,
        stretch: 1.04,
        squash: 0.96,
        rotationBase: 0.1,
        spin: 0.18,
      },
    ];

    const makeLargeEntry = (index) => {
      const config = largeConfigs[index];
      const material = new THREE.SpriteMaterial({
        map: config.texture,
        transparent: true,
        opacity: 1,
        alphaTest: 0.035,
        depthWrite: false,
        depthTest: false,
        toneMapped: false,
        color: largeLayer.color,
      });
      const sprite = new THREE.Sprite(material);
      sprite.renderOrder = largeLayer.renderOrder;
      this.largeAsteroidGroup.add(sprite);

      return {
        sprite,
        targetDepth: config.targetDepth,
        targetNormX: config.targetNormX,
        targetNormY: config.targetNormY,
        sourceNormX: config.sourceNormX,
        sourceNormY: config.sourceNormY,
        routeBackOffset: config.routeBackOffset,
        worldScale: config.worldScale,
        initialRouteOffset: config.initialRouteOffset,
        travelDistance: largeLayer.travelDistance,
        exitDistance: config.exitDistance,
        stretch: config.stretch,
        squash: config.squash,
        rotationBase: config.rotationBase,
        spin: config.spin,
      };
    };

    for (let index = 0; index < largeLayer.count; index += 1) {
      this.largeAsteroidSprites.push(makeLargeEntry(index));
    }
  }

  _createParticleField({ count, color, size, opacity, xRange, yRange, zRange, zEndRange, travel, sway, expandStart, expandEnd, rotationScale }) {
    const geometry = new THREE.BufferGeometry();
    const positions = new Float32Array(count * 3);
    const data = [];
    const centerExclusion = 0.18;

    for (let index = 0; index < count; index += 1) {
      const angle = randomBetween(0, Math.PI * 2);
      const radialX = Math.cos(angle);
      const radialY = Math.sin(angle);
      const drift = randomBetween(0.6, 1.4);
      const edgeBias = randomBetween(centerExclusion, 1.16);
      const targetX = radialX * xRange * expandEnd * edgeBias;
      const targetY = radialY * yRange * expandEnd * edgeBias;
      const forwardDepth = randomBetween(
        Math.abs(zRange[0]) * 0.62,
        Math.abs(zRange[0]) * 0.92 + zEndRange[1] * 0.14,
      );
      const endDistance = Math.hypot(targetX, targetY, forwardDepth);
      const startDistance = Math.max(0.85, endDistance * randomBetween(0.022, 0.058));
      const point = {
        phase: randomBetween(0, Math.PI * 2),
        drift,
        dirX: targetX / endDistance,
        dirY: targetY / endDistance,
        dirZ: forwardDepth / endDistance,
        startDistance,
        endDistance,
      };

      data.push(point);
      positions[index * 3] = point.dirX * point.startDistance;
      positions[index * 3 + 1] = point.dirY * point.startDistance;
      positions[index * 3 + 2] = point.dirZ * point.startDistance;
    }

    geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));

    const material = new THREE.PointsMaterial({
      color,
      size,
      transparent: true,
      opacity,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
      toneMapped: false,
    });

    const points = new THREE.Points(geometry, material);
    this.root.add(points);

    if (!this.streakTexture) {
      this.streakTexture = this._createStreakTexture();
    }

    const trailGroup = new THREE.Group();
    this.root.add(trailGroup);
    const trails = [];

    for (let index = 0; index < count; index += 1) {
      const trailMaterial = new THREE.SpriteMaterial({
        map: this.streakTexture,
        color,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        depthTest: true,
        toneMapped: false,
        blending: THREE.AdditiveBlending,
      });
      const trailSprite = new THREE.Sprite(trailMaterial);
      trailSprite.renderOrder = 5;
      trailGroup.add(trailSprite);
      trails.push({
        sprite: trailSprite,
        baseLength: randomBetween(size * 6.5, size * 11.5),
        baseThickness: randomBetween(size * 0.42, size * 0.7),
        lag: randomBetween(0.048, 0.088),
      });
    }

    return {
      data,
      geometry,
      material,
      points,
      trailGroup,
      trails,
      positions,
      size,
      xRange,
      yRange,
      travel,
      sway,
      opacity,
      expandStart,
      expandEnd,
      rotationScale,
    };
  }

  _createStreakTexture() {
    const canvas = document.createElement("canvas");
    canvas.width = 192;
    canvas.height = 64;

    const ctx = canvas.getContext("2d");
    const gradient = ctx.createLinearGradient(0, canvas.height * 0.5, canvas.width, canvas.height * 0.5);
    gradient.addColorStop(0, "rgba(255,255,255,0)");
    gradient.addColorStop(0.2, "rgba(233,244,255,0.08)");
    gradient.addColorStop(0.6, "rgba(233,244,255,0.84)");
    gradient.addColorStop(1, "rgba(233,244,255,0)");

    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.ellipse(canvas.width * 0.5, canvas.height * 0.5, canvas.width * 0.46, canvas.height * 0.18, 0, 0, Math.PI * 2);
    ctx.fill();

    const texture = new THREE.CanvasTexture(canvas);
    texture.needsUpdate = true;
    return texture;
  }

  _createStreaks(count) {
    const texture = this._createStreakTexture();

    this.streakTexture = texture;
    this.streakGroup = new THREE.Group();
    this.root.add(this.streakGroup);
    this.streaks = [];

    for (let index = 0; index < count; index += 1) {
      const rawLaneX = randomBetween(-0.46, 0.46);
      const rawLaneY = randomBetween(-0.34, 0.34);
      const laneX = Math.abs(rawLaneX) < 0.12
        ? (rawLaneX < 0 ? -0.12 : 0.12)
        : rawLaneX;
      const laneY = Math.abs(rawLaneY) < 0.08
        ? (rawLaneY < 0 ? -0.08 : 0.08)
        : rawLaneY;

      const material = new THREE.SpriteMaterial({
        map: texture,
        color: 0xe9f5ff,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        depthTest: false,
        toneMapped: false,
        blending: THREE.AdditiveBlending,
        rotation: -0.2,
      });

      const sprite = new THREE.Sprite(material);
      this.streakGroup.add(sprite);
      this.streaks.push({
        sprite,
        laneX,
        laneY,
        driftX: randomBetween(1.04, 1.22),
        driftY: randomBetween(1.02, 1.16),
        z: randomBetween(-40, -18),
        endZ: randomBetween(14, 22),
        scaleX: randomBetween(0.9, 1.6),
        scaleY: randomBetween(0.045, 0.08),
        phase: randomBetween(0, 1),
        speed: randomBetween(1.8, 2.8),
      });
    }
  }

  _updatePreviewPlanet(progress) {
    const visibility = 1 - smoothstep(0.9, 0.98, progress) * 0.16;
    const travel = smoothstep(0.1, 0.78, progress);
    let targetX = 8.35;
    let targetY = 3.95;
    let targetScale = 5.6;

    if (this.width < 700) {
      targetX = 0;
      targetY = 0.95;
      targetScale = 3.2;
    } else if (this.width < 900) {
      targetX = 7.1;
      targetY = 3.35;
      targetScale = 4.7;
    }

    this.previewPlanetGroup.visible = visibility > 0.01;
    this.previewPlanetGroup.position.set(
      mix(9.6, targetX, travel),
      mix(4.6, targetY, travel),
      mix(-36, -6.8, travel),
    );

    const scale = mix(0.68, targetScale, travel);
    this.previewPlanetGroup.scale.setScalar(scale);
    this.previewPlanetGroup.rotation.z = mix(-0.02, 0.03, travel);
    this._planetTravelYaw = mix(0.16, 0.92, travel);
    this._cloudTravelYaw = mix(0.24, 1.36, travel);
    this._applyPlanetSpin();
    this.previewPlanetMesh.rotation.x = mix(0.08, 0.18, travel);
    this.previewPlanetClouds.rotation.x = mix(0.04, 0.12, travel);
    this.previewPlanetRing.rotation.z = mix(0.04, 0.16, travel);
    this.previewPlanetTexture.offset.x = progress * 0.01;
    this.previewPlanetAtmosphereTexture.offset.x = progress * 0.016;

    this.previewPlanetMaterial.opacity = visibility;
    this.previewPlanetMaterial.emissiveIntensity = mix(0.28, 0.44, travel) * visibility;
    this.previewPlanetCloudMaterial.uniforms.uOpacity.value = mix(0.14, 0.28, travel) * visibility;
    this.previewPlanetAtmosphereMaterial.uniforms.uOpacity.value = 0.8 * visibility;
    this.previewPlanetLimbMaterial.uniforms.uOpacity.value = 0.7 * visibility;
    this.previewPlanetRingMaterial.opacity = 0.28 * visibility;
  }

  _applyPlanetSpin() {
    const spin = this._spin ?? 0;
    this.previewPlanetMesh.rotation.y = (this._planetTravelYaw ?? 0.16) + spin;
    this.previewPlanetClouds.rotation.y = (this._cloudTravelYaw ?? 0.24) + spin * 1.35;
  }

  // slow idle rotation, rendered only while the scene is on screen.
  _startPlanetSpin() {
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      return;
    }

    let previous = null;
    const step = (now) => {
      if (previous !== null) {
        this._spin = (this._spin ?? 0) + Math.min(now - previous, 100) / 1000 * PLANET_SPIN_SPEED;
        this._applyPlanetSpin();
        this.renderer.render(this.scene, this.camera);
      }
      previous = now;
      this._spinFrame = requestAnimationFrame(step);
    };

    this._spinObserver = new IntersectionObserver((entries) => {
      const entry = entries.at(-1);
      cancelAnimationFrame(this._spinFrame);
      previous = null;
      if (entry.isIntersecting && this.enabled) {
        this._spinFrame = requestAnimationFrame(step);
      }
    });
    this._spinObserver.observe(this.host);
  }

  _getPlanetSourceState() {
    const sourceX = this.previewPlanetGroup?.position.x ?? 9.6;
    const sourceY = this.previewPlanetGroup?.position.y ?? 4.6;
    const sourceZ = (this.previewPlanetGroup?.position.z ?? -36) - 0.9;
    const sourceWorld = this._trailSourceWorld.set(sourceX, sourceY, sourceZ);
    const sourceScreen = this._trailSourceScreen.copy(sourceWorld).project(this.camera);
    const planetRadiusWorld = 4.1 * (this.previewPlanetGroup?.scale.x ?? 1);
    const planetEdgeWorld = this._trailPlanetEdgeWorld.set(sourceX + planetRadiusWorld, sourceY, sourceZ);
    const planetEdgeScreen = this._trailPlanetEdgeScreen.copy(planetEdgeWorld).project(this.camera);
    const planetRadiusPx = Math.max(
      1,
      Math.hypot(
        (planetEdgeScreen.x - sourceScreen.x) * this.width * 0.5,
        (planetEdgeScreen.y - sourceScreen.y) * this.height * 0.5,
      ),
    );
    const directionWorld = this._beltDirectionWorld.copy(this.camera.position).sub(sourceWorld);
    const sourceToCameraDistance = Math.max(0.001, directionWorld.length());
    directionWorld.multiplyScalar(1 / sourceToCameraDistance);

    const state = this._planetSourceState;
    state.sourceX = sourceX;
    state.sourceY = sourceY;
    state.sourceZ = sourceZ;
    state.sourceWorld = sourceWorld;
    state.sourceScreen = sourceScreen;
    state.planetRadiusPx = planetRadiusPx;
    state.sourceToCameraDistance = sourceToCameraDistance;
    state.directionWorld = directionWorld;
    state.rightWorld = this._beltRightWorld.setFromMatrixColumn(this.camera.matrixWorld, 0).normalize();
    state.upWorld = this._beltUpWorld.setFromMatrixColumn(this.camera.matrixWorld, 1).normalize();
    return state;
  }

  _updateParticleField(field, progress, opacityBoost = 1, sourceState = this._getPlanetSourceState()) {
    const positions = field.positions;
    const { sourceX, sourceY, sourceZ, sourceScreen, planetRadiusPx } = sourceState;

    field.points.rotation.z = progress * field.rotationScale;
    field.material.opacity = field.opacity * opacityBoost;
    field.points.visible = false;
    if (field.trailGroup) {
      field.trailGroup.visible = field.material.opacity > 0.01;
    }

    for (let index = 0; index < field.data.length; index += 1) {
      const point = field.data[index];
      const trail = field.trails?.[index];
      const cycle = (progress * field.travel * point.drift + point.phase / (Math.PI * 2)) % 1;
      const approach = smoothstep(0, 0.985, cycle);
      const maxDistance = Math.max(
        point.startDistance + 0.2,
        (this.camera.position.z - 2.2 - sourceZ) / Math.max(0.08, point.dirZ),
      );
      const headDistance = Math.min(mix(point.startDistance, point.endDistance, approach), maxDistance);
      const headX = sourceX + point.dirX * headDistance;
      const headY = sourceY + point.dirY * headDistance;
      const headZ = sourceZ + point.dirZ * headDistance;

      positions[index * 3] = headX;
      positions[index * 3 + 1] = headY;
      positions[index * 3 + 2] = headZ;

      if (trail) {
        const tailApproach = Math.max(0, approach - trail.lag);
        const tailDistance = Math.min(mix(point.startDistance, point.endDistance, tailApproach), headDistance);
        const tailX = sourceX + point.dirX * tailDistance;
        const tailY = sourceY + point.dirY * tailDistance;
        const tailZ = sourceZ + point.dirZ * tailDistance;
        const headWorld = this._trailHeadWorld.set(headX, headY, headZ);
        const tailWorld = this._trailTailWorld.set(tailX, tailY, tailZ);
        const midWorld = this._trailMidWorld.copy(headWorld).lerp(tailWorld, 0.5);
        const headScreen = this._trailHeadScreen.copy(headWorld).project(this.camera);
        const tailScreen = this._trailTailScreen.copy(tailWorld).project(this.camera);
        const dx = (headScreen.x - sourceScreen.x) * this.width * 0.5;
        const dy = (headScreen.y - sourceScreen.y) * this.height * 0.5;
        const trailDx = (headScreen.x - tailScreen.x) * this.width * 0.5;
        const trailDy = (headScreen.y - tailScreen.y) * this.height * 0.5;
        const screenDistance = Math.hypot(dx, dy);
        const alignmentVisibility = smoothstep(3, 14, screenDistance);
        const planetExitVisibility = smoothstep(
          planetRadiusPx + 10,
          planetRadiusPx + 34,
          screenDistance,
        );
        const length = Math.max(
          trail.baseLength * mix(0.82, 1.94, approach),
          headWorld.distanceTo(tailWorld) * 1.1,
        );

        trail.sprite.position.copy(midWorld);
        trail.sprite.scale.set(
          length,
          trail.baseThickness + approach * field.size * 0.34,
          1,
        );
        trail.sprite.material.rotation = Math.atan2(dy, dx);
        trail.sprite.material.opacity = field.material.opacity
          * mix(0.22, 0.78, approach)
          * alignmentVisibility
          * planetExitVisibility
          * smoothstep(2, 12, Math.hypot(trailDx, trailDy));
      }
    }

    field.geometry.attributes.position.needsUpdate = true;
  }

  _updateStreaks(progress) {
    const visibility = smoothstep(0.08, 0.2, progress) * (1 - smoothstep(0.92, 1, progress) * 0.08);
    const cameraDrift = smoothstep(0.08, 0.9, progress);
    const focusX = mix(-1.2, 1.5, cameraDrift);
    const focusY = mix(-0.6, 0.15, cameraDrift);
    const halfFovTan = Math.tan((this.camera.fov * Math.PI) / 360);

    this.streakGroup.visible = visibility > 0.01;

    this.streaks.forEach((streak) => {
      const sprite = streak.sprite;
      const cycle = (progress * streak.speed + streak.phase) % 1;
      const approach = smoothstep(0, 0.992, cycle);
      const tailApproach = Math.max(0, approach - 0.12);

      const projectPose = (sampleApproach) => {
        const z = mix(streak.z, streak.endZ, sampleApproach);
        const distance = Math.max(1, this.camera.position.z - z);
        const halfHeight = halfFovTan * distance * 1.06;
        const halfWidth = halfHeight * this.camera.aspect * 1.06;
        const laneX = streak.laneX * mix(1, streak.driftX, sampleApproach);
        const laneY = streak.laneY * mix(1, streak.driftY, sampleApproach);

        return {
          x: focusX + laneX * halfWidth,
          y: focusY + laneY * halfHeight,
          z,
        };
      };

      const head = projectPose(approach);
      const tail = projectPose(tailApproach);
      const dx = head.x - tail.x;
      const dy = head.y - tail.y;
      const trailLength = Math.max(streak.scaleX, Math.hypot(dx, dy) * 1.28);

      sprite.position.set(
        (head.x + tail.x) * 0.5,
        (head.y + tail.y) * 0.5,
        (head.z + tail.z) * 0.5,
      );
      sprite.scale.set(
        trailLength,
        streak.scaleY + approach * 0.06,
        1,
      );
      sprite.material.rotation = Math.atan2(dy, dx);
      sprite.material.opacity = visibility * mix(0.12, 0.48, approach);
    });
  }

  // a rock painted with distance baked in: smaller, softer and veiled in haze.
  _hazedTexture(path, { size, blur, haze }) {
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;

    const image = new Image();
    image.onload = () => {
      // kept in memory rather than on the GPU, so a lost GPU context cannot blank it.
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      // fill the square like the plain png does on a sprite, leaving only the
      // blur's own margin, so the rock keeps its size on screen.
      ctx.filter = `blur(${blur}px)`;
      ctx.drawImage(image, blur, blur, size - blur * 2, size - blur * 2);
      ctx.filter = "none";
      ctx.globalCompositeOperation = "source-atop";
      ctx.globalAlpha = haze;
      ctx.fillStyle = SPACE_HAZE;
      ctx.fillRect(0, 0, size, size);
      texture.needsUpdate = true;
      if (this.enabled) this.renderer.render(this.scene, this.camera);
    };
    image.src = path;
    return texture;
  }

  // an asteroid belt far behind the planet, with a thin glow of dust along it.
  // it reads as distant through haze, softness and slow movement, not size.
  _createMidAsteroids() {
    const textures = [1, 2, 3, 4, 5].map((n) =>
      this._hazedTexture(`assets/images/scenes/scene3-asteroid-small-0${n}.webp`, { size: 128, blur: 0.9, haze: 0.42 }));
    const dust = this._createDustTexture();
    this.asteroidTextures = [...(this.asteroidTextures ?? []), ...textures, dust];

    this.midAsteroidGroup = new THREE.Group();
    this.root.add(this.midAsteroidGroup);

    const narrow = (this.host.clientWidth || window.innerWidth) < 700;
    const layout = beltLayout(narrow);
    const makeSprite = (options) => {
      const material = new THREE.SpriteMaterial({
        transparent: true,
        depthWrite: false,
        depthTest: false,
        toneMapped: false,
        ...options,
      });
      const sprite = new THREE.Sprite(material);
      this.midAsteroidGroup.add(sprite);
      return sprite;
    };

    // the whole belt is drawn before the planet (31), so the planet never has
    // to pass through it. one run of dust lies behind the rocks and a thinner
    // veil over them, like air in between.
    const dustPuff = (puff, opacity, renderOrder) => {
      const sprite = makeSprite({ map: dust, opacity });
      sprite.renderOrder = renderOrder;
      return { sprite, ...puff };
    };
    this.beltDust = [
      ...layout.dust.map((puff) => dustPuff(puff, puff.opacity, 29.4)),
      ...layout.dust.map((puff) => dustPuff(puff, puff.opacity * 0.5, 29.6)),
    ];

    this.midAsteroidSprites = layout.rocks.map((rock) => {
      const sprite = makeSprite({ map: textures[Math.floor(Math.random() * textures.length)], opacity: rock.opacity });
      // dim and bluish with distance, varied so copies do not show.
      sprite.material.color.setHSL(randomBetween(0.6, 0.76), 0.24, randomBetween(0.52, 0.72));
      sprite.renderOrder = 29.5; // above the far rocks, always behind the planet.
      return { sprite, ...rock };
    });
  }

  // a soft round smudge of dust, painted once.
  _createDustTexture() {
    const canvas = document.createElement("canvas");
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, "rgba(176, 160, 214, 1)");
    g.addColorStop(0.5, "rgba(150, 136, 200, 0.4)");
    g.addColorStop(1, "rgba(130, 120, 190, 0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
  }

  _updateMidAsteroids(travel, originX, originY, forward, right, up, halfFovTan) {
    if (!this.midAsteroidSprites?.length) {
      return;
    }

    const place = (sprite, x, y, depth) => {
      const halfHeight = halfFovTan * depth * 1.14;
      sprite.position
        .copy(this.camera.position)
        .addScaledVector(forward, depth)
        .addScaledVector(right, x * halfHeight * this.camera.aspect)
        .addScaledVector(up, y * halfHeight);
    };

    this.beltDust.forEach((puff) => {
      place(puff.sprite, puff.x, puff.y, puff.depth);
      puff.sprite.scale.set(puff.width, puff.height, 1);
      puff.sprite.material.rotation = Math.atan(beltSlope(puff.x) / this.camera.aspect);
    });

    this.midAsteroidSprites.forEach((entry) => {
      const depth = entry.depth - entry.travelDistance * travel;
      // the rocks orbit: they slide along the belt as the scene goes by.
      const x = entry.x + entry.flow * travel;
      const y = beltHeight(x) + entry.across;
      const dx = x - originX;
      const dy = y - originY;
      const length = Math.hypot(dx, dy) || 1;
      const drift = entry.radialDrift * travel * 0.025;

      place(entry.sprite, x + (dx / length) * drift, y + (dy / length) * drift, depth);
      entry.sprite.scale.set(entry.size * entry.stretch, entry.size / entry.stretch, 1);
      entry.sprite.material.rotation = entry.rotation + travel * entry.spin;
    });
  }

  _updateAsteroidSprites(progress, sourceState = this._getPlanetSourceState()) {
    if (!this.asteroidSprites?.length) {
      return;
    }

    const travel = smoothstep(0.02, 0.98, progress);
    const cameraDrift = smoothstep(0.08, 0.9, progress);
    const focusX = mix(-1.2, 1.5, cameraDrift);
    const focusY = mix(-0.6, 0.15, cameraDrift);
    const halfFovTan = Math.tan((this.camera.fov * Math.PI) / 360);
    const rawPlanetScreenX = sourceState.sourceScreen?.x ?? 0;
    const rawPlanetScreenY = sourceState.sourceScreen?.y ?? 0;
    const planetScreenX = Math.max(-0.82, Math.min(0.82, rawPlanetScreenX));
    const planetScreenY = Math.max(-0.74, Math.min(0.74, rawPlanetScreenY));
    const forwardWorld = this._beltDirectionWorld
      .set(focusX, focusY, -10)
      .sub(this.camera.position)
      .normalize();
    const rightWorld = this._beltRightWorld.setFromMatrixColumn(this.camera.matrixWorld, 0).normalize();
    const upWorld = this._beltUpWorld.setFromMatrixColumn(this.camera.matrixWorld, 1).normalize();

    this.asteroidGroup.visible = true;

    this.asteroidSprites.forEach((entry) => {
      const depthDistance = Math.max(6, (this.camera.position.z - entry.zStart) - entry.travelDistance * travel);
      const halfHeight = halfFovTan * depthDistance * 1.14;
      const halfWidth = halfHeight * this.camera.aspect * 1.14;
      const baseNormX = entry.laneX * entry.driftX;
      const baseNormY = entry.laneY * entry.driftY;
      const radialNormDx = baseNormX - planetScreenX;
      const radialNormDy = baseNormY - planetScreenY;
      const radialNormLength = Math.hypot(radialNormDx, radialNormDy) || 1;
      const currentNormX = baseNormX + ((radialNormDx / radialNormLength) * entry.radialDrift * travel * 0.06);
      const currentNormY = baseNormY + ((radialNormDy / radialNormLength) * entry.radialDrift * travel * 0.06);
      const screenRadius = Math.hypot(
        currentNormX,
        currentNormY,
      );
      const centerScale = mix(0.66, 1, smoothstep(0.08, 0.72, screenRadius));

      entry.sprite.position
        .copy(this.camera.position)
        .addScaledVector(forwardWorld, depthDistance)
        .addScaledVector(rightWorld, currentNormX * halfWidth)
        .addScaledVector(upWorld, currentNormY * halfHeight);
      entry.sprite.scale.set(
        entry.scaleBase * centerScale * entry.stretch,
        entry.scaleBase * centerScale * entry.squash,
        1,
      );
      entry.sprite.material.opacity = 0.9;
      entry.sprite.material.rotation = entry.rotationBase
        + travel * entry.spin
        + entry.phase * Math.PI * 2;
    });

    this._updateMidAsteroids(travel, planetScreenX, planetScreenY, forwardWorld, rightWorld, upWorld, halfFovTan);

    const updateRouteSprites = (entries, group, sceneProgress) => {
      if (!entries?.length) {
        return;
      }

      group.visible = progress < 0.96;

      if (!group.visible) {
        return;
      }

      entries.forEach((entry) => {
      const localProgress = sceneProgress;
      const targetHalfHeight = halfFovTan * entry.targetDepth * 1.1;
      const targetHalfWidth = targetHalfHeight * this.camera.aspect * 1.1;
      const targetWorld = this._largeTargetWorld
        .copy(this.camera.position)
        .addScaledVector(forwardWorld, entry.targetDepth)
        .addScaledVector(rightWorld, entry.targetNormX * targetHalfWidth)
        .addScaledVector(upWorld, entry.targetNormY * targetHalfHeight);

      const planetRadiusWorld = 4.1 * (this.previewPlanetGroup?.scale.x ?? 1);
      const baseSourceWorld = entry.distributedStart
        ? this._asteroidPositionWorld
          .copy(this.camera.position)
          .addScaledVector(forwardWorld, entry.sourceDepth)
          .addScaledVector(rightWorld, entry.sourceNormX * (halfFovTan * entry.sourceDepth * this.camera.aspect * 1.02))
          .addScaledVector(upWorld, entry.sourceNormY * (halfFovTan * entry.sourceDepth * 1.02))
        : this._asteroidPositionWorld
          .copy(sourceState.sourceWorld)
          .addScaledVector(rightWorld, entry.sourceNormX * planetRadiusWorld)
          .addScaledVector(upWorld, entry.sourceNormY * planetRadiusWorld);

      const routeWorld = this._largeRouteWorld
        .copy(targetWorld)
        .sub(baseSourceWorld);
      const baseRouteLength = Math.max(0.001, routeWorld.length());
      routeWorld.multiplyScalar(1 / baseRouteLength);

      const startWorld = entry.distributedStart
        ? baseSourceWorld
        : baseSourceWorld.addScaledVector(routeWorld, -entry.routeBackOffset);
      const routeLength = entry.distributedStart
        ? baseRouteLength
        : baseRouteLength + entry.routeBackOffset;

      const distanceAlongRoute = entry.initialRouteOffset
        + (entry.travelDistance * localProgress);
      const visible = distanceAlongRoute <= routeLength + entry.exitDistance;

      entry.sprite.visible = visible;

      if (!visible) {
        return;
      }

      entry.sprite.position
        .copy(startWorld)
        .addScaledVector(routeWorld, distanceAlongRoute);
      entry.sprite.scale.set(
        entry.worldScale * entry.stretch,
        entry.worldScale * entry.squash,
        1,
      );
      entry.sprite.material.opacity = 1;
      entry.sprite.material.rotation = entry.rotationBase
        + localProgress * entry.spin;
    });
    };

    updateRouteSprites(this.mediumAsteroidSprites, this.mediumAsteroidGroup, clamp01(progress / 0.98));

    if (!this.largeAsteroidSprites?.length) {
      return;
    }

    const largeSceneProgress = clamp01(progress / 0.96);

    updateRouteSprites(this.largeAsteroidSprites, this.largeAsteroidGroup, largeSceneProgress);
  }

  _resize() {
    if (!this.host || !this.renderer || !this.camera) {
      return;
    }

    const width = Math.max(1, Math.round(this.host.clientWidth));
    const height = Math.max(1, Math.round(this.host.clientHeight));

    if (width === this.width && height === this.height) {
      return;
    }

    this.width = width;
    this.height = height;

    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  setProgress(progress) {
    this.progress = clamp01(progress);

    if (!this.enabled) {
      return;
    }

    this._resize();

    const spaceVisibility = smoothstep(0.02, 0.14, this.progress) * (1 - smoothstep(0.88, 1, this.progress) * 0.18);
    const farOpacity = mix(0.32, 1, spaceVisibility);
    const midOpacity = mix(0.18, 1, spaceVisibility);
    const cameraDrift = smoothstep(0.08, 0.9, this.progress);

    this.camera.position.x = mix(0.4, -0.35, cameraDrift);
    this.camera.position.y = mix(-0.45, 0.15, cameraDrift);
    this.camera.lookAt(mix(-1.2, 1.5, cameraDrift), mix(-0.6, 0.15, cameraDrift), -10);
    this.camera.updateMatrixWorld();

    this._updatePreviewPlanet(this.progress);
    const sourceState = this._getPlanetSourceState();
    this._updateAsteroidSprites(this.progress, sourceState);
    this._updateParticleField(this.farDust, this.progress, farOpacity, sourceState);
    this._updateParticleField(this.midParticles, this.progress, midOpacity * 1.08, sourceState);
    if (this.streakGroup) {
      this.streakGroup.visible = false;
    }
    this.renderer.render(this.scene, this.camera);
  }

  resize() {
    this._resize();

    if (this.enabled) {
      this.renderer.render(this.scene, this.camera);
    }
  }

  destroy() {
    this.enabled = false;
    this._spinObserver?.disconnect();
    cancelAnimationFrame(this._spinFrame);

    this.streaks?.forEach(({ sprite }) => {
      sprite.material?.dispose?.();
    });
    this.asteroidSprites?.forEach(({ sprite }) => {
      sprite.material?.dispose?.();
    });
    this.mediumAsteroidSprites?.forEach(({ sprite }) => {
      sprite.material?.dispose?.();
    });
    this.midAsteroidSprites?.forEach(({ sprite }) => {
      sprite.material?.dispose?.();
    });
    this.beltDust?.forEach(({ sprite }) => {
      sprite.material?.dispose?.();
    });
    this.largeAsteroidSprites?.forEach(({ sprite }) => {
      sprite.material?.dispose?.();
    });
    this.streakTexture?.dispose?.();
    this.asteroidTextures?.forEach((texture) => texture?.dispose?.());
    this.farDust?.geometry?.dispose?.();
    this.farDust?.material?.dispose?.();
    this.midParticles?.geometry?.dispose?.();
    this.midParticles?.material?.dispose?.();
    this.earthMaterial?.dispose?.();
    this.atmosphereMaterial?.dispose?.();
    this.earthTexture?.dispose?.();
    this.previewPlanetTexture?.dispose?.();
    this.previewPlanetAtmosphereTexture?.dispose?.();
    this.previewPlanetLimbMaterial?.dispose?.();
    this.previewPlanetGeometry?.dispose?.();
    this.previewPlanetRingGeometry?.dispose?.();
    this.previewPlanetMaterial?.dispose?.();
    this.previewPlanetCloudMaterial?.dispose?.();
    this.previewPlanetAtmosphereMaterial?.dispose?.();
    this.previewPlanetRingMaterial?.dispose?.();
    this.renderer?.dispose?.();

    if (this.renderer?.domElement?.parentNode) {
      this.renderer.domElement.parentNode.removeChild(this.renderer.domElement);
    }

    this.renderer = null;
    this.scene = null;
    this.camera = null;
    this.root = null;
  }
}
