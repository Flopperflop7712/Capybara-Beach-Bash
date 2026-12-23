import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { CustomizationLoadout } from '../../shared/types.ts';
import { detectSoftwareGl } from './engine.ts';
import { VehicleRig, createVehicle } from './models/vehicles.ts';

export class CappyGarageEngine {
  private container: HTMLDivElement;
  private isSoftwareGl: boolean;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private turntable: THREE.Group;
  private rig: VehicleRig | null = null;
  private yaw = 0.55;
  private pitch = 0.28;
  private dragging = false;
  private lastX = 0;
  private lastY = 0;
  private autoRotate = true;
  private disposed = false;
  private frameId = 0;
  private time = 0;
  private lastMs = 0;

  private pointerDown: (e: PointerEvent) => void;
  private pointerMove: (e: PointerEvent) => void;
  private pointerUp: () => void;
  private resizeHandler: () => void;
  private resizeObserver: ResizeObserver | null = null;

  constructor(container: HTMLDivElement, initialLoadout: CustomizationLoadout) {
    this.container = container;
    this.isSoftwareGl = detectSoftwareGl();

    const w = Math.max(1, container.clientWidth || 640);
    const h = Math.max(1, container.clientHeight || 480);

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      alpha: false,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.86;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(w, h);
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.innerHTML = '';
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#6f9fb3');
    this.scene.fog = new THREE.Fog('#6f9fb3', 16, 48);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.38;
    pmrem.dispose();

    this.camera = new THREE.PerspectiveCamera(42, w / h, 0.2, 80);

    const hemi = new THREE.HemisphereLight('#94c2d6', '#7a6144', 0.58);
    this.scene.add(hemi);
    const key = new THREE.DirectionalLight('#ffdfb5', 1.55);
    key.position.set(7, 11, 8);
    key.castShadow = !this.isSoftwareGl;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.left = -6;
    key.shadow.camera.right = 6;
    key.shadow.camera.top = 6;
    key.shadow.camera.bottom = -6;
    this.scene.add(key);
    const rim = new THREE.DirectionalLight('#6eb8b8', 0.34);
    rim.position.set(-7, 4, -6);
    this.scene.add(rim);

    // Tropical water lagoon floor + wooden pier ring turntable
    const pool = new THREE.Mesh(
      new THREE.CircleGeometry(30, 48),
      new THREE.MeshPhysicalMaterial({ color: '#146073', roughness: 0.22, clearcoat: 0.52 })
    );
    pool.rotation.x = -Math.PI * 0.5;
    pool.position.y = -0.35;
    pool.receiveShadow = true;
    this.scene.add(pool);

    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(3.2, 0.24, 12, 48),
      new THREE.MeshStandardMaterial({ color: '#bfa074', roughness: 0.88 })
    );
    ring.rotation.x = Math.PI * 0.5;
    ring.position.y = -0.22;
    this.scene.add(ring);

    const glowRing = new THREE.Mesh(
      new THREE.TorusGeometry(2.65, 0.055, 8, 48),
      new THREE.MeshBasicMaterial({ color: '#4ebad0', transparent: true, opacity: 0.42 })
    );
    glowRing.rotation.x = Math.PI * 0.5;
    glowRing.position.y = -0.25;
    this.scene.add(glowRing);

    this.turntable = new THREE.Group();
    this.scene.add(this.turntable);
    this.setLoadout(initialLoadout);

    this.pointerDown = (e: PointerEvent) => {
      this.dragging = true;
      this.autoRotate = false;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
    };
    this.pointerMove = (e: PointerEvent) => {
      if (!this.dragging) return;
      const dx = e.clientX - this.lastX;
      const dy = e.clientY - this.lastY;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
      this.yaw -= dx * 0.011;
      this.pitch = Math.max(0.08, Math.min(0.85, this.pitch + dy * 0.008));
    };
    this.pointerUp = () => {
      this.dragging = false;
    };

    const dom = this.renderer.domElement;
    dom.style.cursor = 'grab';
    dom.addEventListener('pointerdown', this.pointerDown);
    window.addEventListener('pointermove', this.pointerMove);
    window.addEventListener('pointerup', this.pointerUp);

    this.resizeHandler = () => {
      if (this.disposed) return;
      const nw = Math.max(1, this.container.clientWidth || 640);
      const nh = Math.max(1, this.container.clientHeight || 480);
      this.camera.aspect = nw / nh;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(nw, nh);
    };
    window.addEventListener('resize', this.resizeHandler);
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.resizeHandler());
      this.resizeObserver.observe(this.container);
    }

    this.lastMs = performance.now();
    this.loop();
  }

  public setLoadout(loadout: CustomizationLoadout) {
    if (this.rig) {
      this.turntable.remove(this.rig.group);
    }
    this.rig = createVehicle(loadout, false);
    this.rig.group.position.set(0, -0.05, 0);
    this.turntable.add(this.rig.group);
  }

  private afterDraw(cb: () => void) {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private loop = () => {
    if (this.disposed) return;
    const now = performance.now();
    const dt = Math.min(0.05, (now - this.lastMs) / 1000);
    this.lastMs = now;
    this.time += dt;

    if (this.autoRotate) {
      this.yaw += dt * 0.42;
    }

    const radius = 6.9;
    this.camera.position.set(
      Math.sin(this.yaw) * Math.cos(this.pitch) * radius,
      1.15 + Math.sin(this.pitch) * radius * 0.85,
      Math.cos(this.yaw) * Math.cos(this.pitch) * radius
    );
    this.camera.lookAt(0, 1.0, 0);

    if (this.rig) {
      this.rig.animate(this.time, 0.25, Math.sin(this.time * 1.1) * 0.2, false, false, false);
    }

    this.renderer.render(this.scene, this.camera);
    if (this.isSoftwareGl) this.afterDraw(this.loop);
    else this.frameId = requestAnimationFrame(this.loop);
  };

  public dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    this.renderer.domElement.removeEventListener('pointerdown', this.pointerDown);
    window.removeEventListener('pointermove', this.pointerMove);
    window.removeEventListener('pointerup', this.pointerUp);
    window.removeEventListener('resize', this.resizeHandler);
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    this.renderer.dispose();
  }
}
