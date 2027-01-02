import { mapSize } from "./maps.js";
import * as T from "three";
import { graphicsSettings, initialQuality, loadQuality } from "./graphics.js";
export function view(canvas) {
  let quality = initialQuality(location.search, loadQuality());
  const renderer = new T.WebGLRenderer({
    canvas,
    antialias: quality !== "low",
  });
  renderer.shadowMap.type = T.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;
  const scene = new T.Scene(),
    camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 600);
  scene.background = new T.Color(0xa6d7ef);
  scene.fog = new T.Fog(0xcbe4ea, 180, 285);
  const sun = new T.DirectionalLight(0xffefd7, 2);
  sun.position.set(-80, 130, 40);
  sun.castShadow = true;
  Object.assign(sun.shadow.camera, {
    left: -80,
    right: 80,
    top: 80,
    bottom: -80,
    far: 300,
  });
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.0002;
  sun.shadow.normalBias = 0.045;
  scene.add(sun, new T.HemisphereLight(0xfffaff, 0xb4caac, 1.65));
  const center = new T.Vector3(),
    keys = new Set();
  let yaw = 0.18,
    tilt = 0.87,
    drag,
    span,
    mapScale = 1;
  function reset() {
    yaw = 0.18;
    tilt = 0.87;
    center.set(0, 0, 0);
    camera.zoom = 1;
  }
  function resize() {
    renderer.setSize(innerWidth, innerHeight);
    span = Math.max(113, (64 * innerWidth) / innerHeight);
    camera.right = span / 2;
    camera.left = -span / 2;
    camera.top = ((span / 2) * innerHeight) / innerWidth;
    camera.bottom = -camera.top;
  }
  function applyQuality() {
    const { pixelRatio, shadows } = graphicsSettings(quality, devicePixelRatio);
    const changed = renderer.shadowMap.enabled !== shadows;
    renderer.setPixelRatio(pixelRatio);
    renderer.shadowMap.enabled = shadows;
    renderer.shadowMap.needsUpdate = true;
    // Shaders are compiled for the shadow state: rebuild them with it.
    if (changed)
      scene.traverse((obj) => {
        if (!obj.material) return;
        for (const material of [obj.material].flat())
          material.needsUpdate = true;
      });
    resize();
  }
  applyQuality();
  function pan(x, z) {
    center.x = T.MathUtils.clamp(
      center.x + x * Math.cos(yaw) + z * Math.sin(yaw),
      -70 * mapScale,
      70 * mapScale,
    );
    center.z = T.MathUtils.clamp(
      center.z + z * Math.cos(yaw) - x * Math.sin(yaw),
      -55 * mapScale,
      55 * mapScale,
    );
  }
  function zoom(scale) {
    camera.zoom = T.MathUtils.clamp(camera.zoom * scale, 0.72 / mapScale, 6);
  }
  addEventListener("resize", resize);
  canvas.onwheel = (e) => zoom(Math.exp(-e.deltaY * 0.001));
  canvas.oncontextmenu = (e) => e.preventDefault();
  canvas.onpointerdown = (e) => {
    drag = e;
    canvas.setPointerCapture(e.pointerId);
  };
  canvas.onlostpointercapture = () => (drag = null);
  canvas.onpointermove = (e) => {
    if (!drag) return;
    const x = e.clientX - drag.clientX,
      y = e.clientY - drag.clientY,
      k = span / innerWidth / camera.zoom;
    if (drag.button === 2 || e.shiftKey) {
      yaw -= x * 0.006;
      tilt = T.MathUtils.clamp(tilt + y * 0.005, 0.39, 1.52);
    } else pan(-x * k, (-y * k) / Math.sin(tilt));
    drag = e;
  };
  addEventListener("keydown", (e) => {
    if (!e.target.matches("input, select, textarea")) keys.add(e.code);
  });
  addEventListener("keyup", (e) => keys.delete(e.code));
  addEventListener("blur", () => keys.clear());
  let lastView;
  function draw(dt, dirty = false) {
    const held = (c) => +keys.has("Key" + c);
    yaw += (held("E") - held("Q")) * dt;
    const speed = (dt * 32) / camera.zoom;
    pan((held("D") - held("A")) * speed, (held("S") - held("W")) * speed);
    camera.position
      .setFromSphericalCoords(145, Math.PI / 2 - tilt, yaw)
      .add(center);
    camera.lookAt(center);
    camera.updateProjectionMatrix();
    const key = [
      camera.zoom,
      center.x,
      center.z,
      yaw,
      tilt,
      innerWidth,
      innerHeight,
    ].join(",");
    if (dirty || lastView !== key || renderer.shadowMap.needsUpdate) {
      renderer.render(scene, camera);
      renderer.shadowMap.needsUpdate = false;
      lastView = key;
    }
  }
  return {
    renderer,
    scene,
    camera,
    draw,
    reset,
    setMapSize(size) {
      mapScale = mapSize(size).scale;
      const shadow = sun.shadow.camera;
      shadow.left = shadow.bottom = -80 * mapScale;
      shadow.right = shadow.top = 80 * mapScale;
      shadow.updateProjectionMatrix();
      renderer.shadowMap.needsUpdate = true;
      scene.fog.far = 285 * mapScale;
    },
    zoom,
    center,
    get yaw() {
      return yaw;
    },
    get quality() {
      return quality;
    },
    setQuality(next) {
      quality = next;
      applyQuality();
    },
  };
}
