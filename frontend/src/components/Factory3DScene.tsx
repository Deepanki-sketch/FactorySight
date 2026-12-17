import React, { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { AssemblyLineId, FactoryStateSnapshot, LineStatus } from "../types";

export type CameraPreset = "overview" | "line1" | "line2" | "line3" | "agents";

interface Factory3DSceneProps {
  factoryState: FactoryStateSnapshot;
  activeAgentStep?: string;
  height?: number;
  initialPreset?: CameraPreset;
  externalPreset?: CameraPreset;
  interactiveControls?: boolean;
  cinematicStage?: number | null;
}

const STATUS_COLORS: Record<LineStatus, number> = {
  NOMINAL: 0x64866a,
  WARNING: 0xd9a441,
  CRITICAL: 0xc94b40,
  DERATED: 0xd9a441,
  SHUTDOWN: 0x87939a,
  LOAD_BOOSTED: 0xe66a38,
};

function thermalColorFromTemp(tempC: number | null, status: LineStatus, stale: boolean): number {
  if (stale) return 0xd9a441;
  if (status === "SHUTDOWN") return 0x87939a;
  if (tempC === null) return 0xd9a441;
  if (tempC >= 86 || status === "CRITICAL") return 0xc94b40;
  if (tempC >= 76 || status === "WARNING" || status === "DERATED") return 0xd9a441;
  if (status === "LOAD_BOOSTED") return 0xe66a38;
  return 0x64866a;
}

function makeThermalHaloTexture(hexColor: string): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext("2d")!;
  const grad = ctx.createRadialGradient(128, 128, 10, 128, 128, 122);
  grad.addColorStop(0, hexColor);
  grad.addColorStop(0.38, `${hexColor}77`);
  grad.addColorStop(0.72, `${hexColor}1e`);
  grad.addColorStop(1, "rgba(14,28,39,0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

function makeBannerTexture(title: string, subtitle: string): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 1280;
  canvas.height = 180;
  const ctx = canvas.getContext("2d")!;

  ctx.fillStyle = "#172a38";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.strokeStyle = "#394b56";
  ctx.lineWidth = 5;
  ctx.strokeRect(3, 3, canvas.width - 6, canvas.height - 6);

  ctx.fillStyle = "#e66a38";
  ctx.fillRect(3, 3, 12, canvas.height - 6);

  ctx.fillStyle = "#eae6dc";
  ctx.font = "700 40px 'Space Grotesk', Inter, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText(title, canvas.width / 2, 78);

  ctx.fillStyle = "#87939a";
  ctx.font = "500 22px 'JetBrains Mono', monospace";
  ctx.fillText(subtitle, canvas.width / 2, 130);

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

function makeLineLabelTexture(
  label: string,
  status: string,
  metrics: string,
  colorHex: string
): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 580;
  canvas.height = 152;
  const ctx = canvas.getContext("2d")!;

  ctx.fillStyle = "rgba(14, 28, 39, 0.94)";
  ctx.fillRect(0, 0, 580, 152);

  ctx.strokeStyle = "#394b56";
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, 576, 148);

  ctx.fillStyle = colorHex;
  ctx.fillRect(2, 2, 576, 6);

  ctx.fillStyle = "#f5f1e8";
  ctx.font = "700 27px 'Space Grotesk', Inter, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText(label, 290, 46);

  ctx.fillStyle = colorHex;
  ctx.font = "700 22px 'JetBrains Mono', monospace";
  ctx.fillText(status, 290, 86);

  ctx.fillStyle = "#eae6dc";
  ctx.font = "500 20px 'JetBrains Mono', monospace";
  ctx.fillText(metrics, 290, 124);

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

function presetCoords(preset: CameraPreset): { pos: [number, number, number]; target: [number, number, number] } {
  switch (preset) {
    case "line1":
      return { pos: [-11.8, 6.9, 11.8], target: [-7.6, 1.9, -0.4] };
    case "line2":
      return { pos: [0, 7.1, 12.2], target: [0, 1.9, -0.4] };
    case "line3":
      return { pos: [11.8, 6.9, 11.8], target: [7.6, 1.9, -0.4] };
    case "agents":
      return { pos: [0, 10.6, 14.5], target: [0, 7.2, -3.2] };
    case "overview":
    default:
      return { pos: [0, 13.0, 22.4], target: [0, 2.0, 0] };
  }
}

export const Factory3DScene: React.FC<Factory3DSceneProps> = ({
  factoryState,
  activeAgentStep,
  height = 540,
  initialPreset = "overview",
  externalPreset,
  interactiveControls = true,
  cinematicStage = null,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const stateRef = useRef<FactoryStateSnapshot>(factoryState);
  const cinematicRef = useRef<number | null>(cinematicStage);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const desiredCamPos = useRef<THREE.Vector3 | null>(null);
  const desiredCamTarget = useRef<THREE.Vector3 | null>(null);
  const pointerOffset = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const isDraggingRef = useRef(false);
  const thermalOverlayRef = useRef(true);

  const [camPreset, setCamPreset] = useState<CameraPreset>(initialPreset);
  const [thermalOverlay, setThermalOverlay] = useState(true);

  stateRef.current = factoryState;
  thermalOverlayRef.current = thermalOverlay;
  cinematicRef.current = cinematicStage;

  useEffect(() => {
    if (!externalPreset) return;
    setCamPreset(externalPreset);
    const { pos, target } = presetCoords(externalPreset);
    desiredCamPos.current = new THREE.Vector3(...pos);
    desiredCamTarget.current = new THREE.Vector3(...target);
  }, [externalPreset]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0e1c27);
    scene.fog = new THREE.Fog(0x0e1c27, 30, 65);

    const camera = new THREE.PerspectiveCamera(
      41,
      container.clientWidth / container.clientHeight,
      0.1,
      160
    );
    const init = presetCoords(initialPreset);
    camera.position.set(...init.pos);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    container.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.07;
    controls.target.set(...init.target);
    controls.maxPolarAngle = Math.PI / 2.08;
    controls.minDistance = 8;
    controls.maxDistance = 38;
    controls.addEventListener("start", () => {
      isDraggingRef.current = true;
      desiredCamPos.current = null;
      desiredCamTarget.current = null;
    });
    controls.addEventListener("end", () => {
      isDraggingRef.current = false;
    });
    controlsRef.current = controls;

    // Realistic industrial overhead lighting (dims smoothly during early cinematic beats)
    const startDark = cinematicRef.current !== null && cinematicRef.current < 2;
    const ambientLight = new THREE.AmbientLight(0xeae6dc, startDark ? 0.14 : 0.78);
    scene.add(ambientLight);

    const keyLight = new THREE.DirectionalLight(0xf5f1e8, startDark ? 0.28 : 1.45);
    keyLight.position.set(12, 24, 16);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 4;
    keyLight.shadow.camera.far = 55;
    keyLight.shadow.camera.left = -20;
    keyLight.shadow.camera.right = 20;
    keyLight.shadow.camera.top = 20;
    keyLight.shadow.camera.bottom = -20;
    scene.add(keyLight);

    const frontFill = new THREE.DirectionalLight(0xeae6dc, startDark ? 0.14 : 0.75);
    frontFill.position.set(-8, 10, 22);
    scene.add(frontFill);

    const coolSteelRim = new THREE.DirectionalLight(0x87939a, 0.55);
    coolSteelRim.position.set(-16, 12, -14);
    scene.add(coolSteelRim);

    const focusBeam = new THREE.PointLight(0xf5f1e8, startDark ? 0.8 : 0, 22, 1.3);
    focusBeam.position.set(0, 7.5, 0);
    scene.add(focusBeam);

    // Industrial Epoxy Plant Floor + Fine Structural Grid
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(56, 44),
      new THREE.MeshStandardMaterial({ color: 0x11202c, roughness: 0.88, metalness: 0.14 })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);

    const grid = new THREE.GridHelper(42, 42, 0x2a3e4d, 0x182b39);
    grid.position.y = 0.01;
    scene.add(grid);

    // Shared Architectural Materials
    const navySteelMat = new THREE.MeshStandardMaterial({ color: 0x223746, metalness: 0.58, roughness: 0.38 });
    const darkChassisMat = new THREE.MeshStandardMaterial({ color: 0x172a38, metalness: 0.62, roughness: 0.42 });
    const brushedMetalMat = new THREE.MeshStandardMaterial({ color: 0x87939a, metalness: 0.78, roughness: 0.28 });
    const creamPanelMat = new THREE.MeshStandardMaterial({ color: 0xeae6dc, metalness: 0.18, roughness: 0.48 });
    const orangeAccentMat = new THREE.MeshStandardMaterial({ color: 0xe66a38, metalness: 0.35, roughness: 0.35 });

    // Overhead Structural Plant Gantry & Hindsight Control Relay Bridge
    const pillarL = new THREE.Mesh(new THREE.BoxGeometry(0.62, 8.4, 0.62), navySteelMat);
    pillarL.position.set(-12.8, 4.2, -6.9);
    pillarL.castShadow = true;
    const pillarR = pillarL.clone();
    pillarR.position.x = 12.8;
    const crossBeam = new THREE.Mesh(new THREE.BoxGeometry(26.4, 0.52, 0.7), navySteelMat);
    crossBeam.position.set(0, 8.15, -6.9);
    const lowerTruss = new THREE.Mesh(new THREE.BoxGeometry(25.6, 0.24, 0.36), darkChassisMat);
    lowerTruss.position.set(0, 7.35, -6.9);
    scene.add(pillarL, pillarR, crossBeam, lowerTruss);

    // Overhead Plant Identification Banner
    const bannerMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(18.2, 2.75),
      new THREE.MeshBasicMaterial({
        map: makeBannerTexture(
          "FACTORYSIGHT  —  HACK WITH HYDERABAD 4.0",
          "DEVNOVATE  ·  EXECUTOR  ·  REFLECTOR  ·  HINDSIGHT MEMORY"
        ),
      })
    );
    bannerMesh.position.set(0, 5.55, -6.5);
    scene.add(bannerMesh);

    // Gantry-mounted Industrial Hindsight Relay Cabinet (grounded architecture, not floating sci-fi crystals)
    const relayBridge = new THREE.Group();
    relayBridge.position.set(0, 8.55, -6.45);
    const cabinet = new THREE.Mesh(new THREE.BoxGeometry(4.4, 1.05, 1.15), darkChassisMat);
    const cabinetTrim = new THREE.Mesh(new THREE.BoxGeometry(4.45, 0.1, 1.2), orangeAccentMat);
    cabinetTrim.position.y = 0.52;
    const statusLedMat = new THREE.MeshBasicMaterial({ color: 0xe66a38 });
    const statusLed = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.14, 0.08), statusLedMat);
    statusLed.position.set(0, 0, 0.6);
    relayBridge.add(cabinet, cabinetTrim, statusLed);
    scene.add(relayBridge);

    // Overhead Busway Conduits linking Hindsight Bridge to Lines 1, 2, 3
    const conduitMat = new THREE.LineBasicMaterial({ color: 0x87939a, transparent: true, opacity: 0.45 });
    [-7.6, 0, 7.6].forEach((tx) => {
      scene.add(
        new THREE.Line(
          new THREE.BufferGeometry().setFromPoints([
            new THREE.Vector3(tx * 0.25, 8.1, -6.4),
            new THREE.Vector3(tx, 7.2, -6.4),
            new THREE.Vector3(tx, 3.85, -1.5),
          ]),
          conduitMat
        )
      );
    });

    const lineConfigs: { id: AssemblyLineId; x: number; title: string; kind: "spindle" | "drive" | "packaging" }[] = [
      { id: "LINE_1", x: -7.6, title: "LINE 1 — MAIN (SPINDLE)", kind: "spindle" },
      { id: "LINE_2", x: 0, title: "LINE 2 — BACKUP A (DRIVE)", kind: "drive" },
      { id: "LINE_3", x: 7.6, title: "LINE 3 — BACKUP B (PACKAGING)", kind: "packaging" },
    ];

    interface LineRig {
      id: AssemblyLineId;
      title: string;
      stripMat: THREE.MeshStandardMaterial;
      coreMat: THREE.MeshStandardMaterial;
      coreMesh: THREE.Mesh;
      laserMat: THREE.MeshBasicMaterial;
      beaconMat: THREE.MeshBasicMaterial;
      thermalLight: THREE.PointLight;
      thermalFloorMat: THREE.MeshBasicMaterial;
      thermalFloorMesh: THREE.Mesh;
      lastThermalHex: string;
      armTurret: THREE.Group;
      armForearm: THREE.Group;
      crates: THREE.Mesh[];
      labelSprite: THREE.Sprite;
      lastLabelKey: string;
    }

    const rigs: LineRig[] = [];

    lineConfigs.forEach((cfg) => {
      const group = new THREE.Group();
      group.position.set(cfg.x, 0, 0.9);

      // Machined Floor Bay Pad & Burnt-Orange Safety Corner Markers
      const bayPad = new THREE.Mesh(
        new THREE.BoxGeometry(5.9, 0.04, 15.6),
        new THREE.MeshStandardMaterial({ color: 0x162836, roughness: 0.9, metalness: 0.12 })
      );
      bayPad.position.set(0.35, 0.02, 0.1);
      bayPad.receiveShadow = true;
      group.add(bayPad);

      const borderMat = new THREE.MeshBasicMaterial({ color: 0x394b56 });
      const borderL = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.05, 15.6), borderMat);
      borderL.position.set(-2.58, 0.03, 0.1);
      const borderR = borderL.clone();
      borderR.position.x = 3.28;
      group.add(borderL, borderR);

      // Subtle Burnt-Orange Safety Anchor Corners
      for (const cx of [-2.5, 3.2]) {
        for (const cz of [-7.5, 7.7]) {
          const corner = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.06, 0.28), orangeAccentMat);
          corner.position.set(cx, 0.035, cz);
          group.add(corner);
        }
      }

      // Heavy Conveyor Chassis + Industrial Legs
      const bed = new THREE.Mesh(new THREE.BoxGeometry(3.0, 0.72, 13.4), navySteelMat);
      bed.position.y = 0.56;
      bed.castShadow = true;
      bed.receiveShadow = true;
      group.add(bed);

      for (const lz of [-5.4, -1.8, 1.8, 5.4]) {
        const legL = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.55, 0.28), darkChassisMat);
        legL.position.set(-1.18, 0.275, lz);
        const legR = legL.clone();
        legR.position.x = 1.18;
        group.add(legL, legR);
      }

      const belt = new THREE.Mesh(
        new THREE.BoxGeometry(2.38, 0.1, 13.1),
        new THREE.MeshStandardMaterial({ color: 0x0b141d, roughness: 0.92, metalness: 0.15 })
      );
      belt.position.y = 0.95;
      group.add(belt);

      // Semantic Status Side Strips
      const stripMat = new THREE.MeshStandardMaterial({
        color: 0x64866a,
        emissive: 0x64866a,
        emissiveIntensity: 0.5,
      });
      const stripL = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.14, 13.2), stripMat);
      stripL.position.set(-1.52, 0.88, 0);
      const stripR = stripL.clone();
      stripR.position.x = 1.52;
      group.add(stripL, stripR);

      // Line-Specific Distinct Primary Production Station
      let coreMesh: THREE.Mesh;
      const coreMat = new THREE.MeshStandardMaterial({
        color: 0x64866a,
        emissive: 0x64866a,
        emissiveIntensity: 0.45,
        metalness: 0.5,
        roughness: 0.28,
      });

      if (cfg.kind === "spindle") {
        // LINE 1: Precision CNC Spindle Machining Center
        const housing = new THREE.Mesh(new THREE.BoxGeometry(3.8, 2.7, 2.8), navySteelMat);
        housing.position.set(0, 2.0, -1.7);
        housing.castShadow = true;
        const creamHood = new THREE.Mesh(new THREE.BoxGeometry(3.88, 0.32, 2.88), creamPanelMat);
        creamHood.position.set(0, 3.45, -1.7);
        const glassDoor = new THREE.Mesh(
          new THREE.BoxGeometry(2.45, 1.35, 0.08),
          new THREE.MeshStandardMaterial({ color: 0x0d1720, metalness: 0.75, roughness: 0.2, transparent: true, opacity: 0.65 })
        );
        glassDoor.position.set(0, 2.05, -0.28);
        group.add(housing, creamHood, glassDoor);

        for (let f = -3; f <= 3; f++) {
          const fin = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.28, 2.0), brushedMetalMat);
          fin.position.set(f * 0.44, 3.74, -1.7);
          group.add(fin);
        }

        coreMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.56, 1.5, 24), coreMat);
        coreMesh.position.set(0, 2.05, -1.25);
        const collar = new THREE.Mesh(new THREE.TorusGeometry(0.64, 0.09, 10, 24), brushedMetalMat);
        collar.rotation.x = Math.PI / 2;
        collar.position.set(0, 1.65, -1.25);
        group.add(coreMesh, collar);
      } else if (cfg.kind === "drive") {
        // LINE 2: Modular Drive Assembly & Twin-Column Servo Press
        const colL = new THREE.Mesh(new THREE.BoxGeometry(0.56, 3.2, 1.9), navySteelMat);
        colL.position.set(-1.55, 2.25, -1.7);
        const colR = colL.clone();
        colR.position.x = 1.55;
        const crown = new THREE.Mesh(new THREE.BoxGeometry(3.85, 0.65, 2.2), creamPanelMat);
        crown.position.set(0, 3.65, -1.7);
        const driveCabinet = new THREE.Mesh(new THREE.BoxGeometry(1.15, 2.3, 1.4), darkChassisMat);
        driveCabinet.position.set(-2.3, 1.75, -1.7);
        const cabinetAccent = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.14, 1.44), orangeAccentMat);
        cabinetAccent.position.set(-2.3, 2.85, -1.7);
        group.add(colL, colR, crown, driveCabinet, cabinetAccent);

        coreMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.56, 1.65, 20), coreMat);
        coreMesh.position.set(0, 2.35, -1.7);
        const pressHead = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.34, 1.2), brushedMetalMat);
        pressHead.position.set(0, 1.65, -1.7);
        group.add(coreMesh, pressHead);
      } else {
        // LINE 3: Adaptive Packaging & Sealing Tunnel
        const wallL = new THREE.Mesh(new THREE.BoxGeometry(0.48, 2.35, 3.1), navySteelMat);
        wallL.position.set(-1.58, 1.82, -1.6);
        const wallR = wallL.clone();
        wallR.position.x = 1.58;
        const roof = new THREE.Mesh(new THREE.BoxGeometry(3.7, 0.45, 3.2), creamPanelMat);
        roof.position.set(0, 3.15, -1.6);
        const safetyRail = new THREE.Mesh(new THREE.BoxGeometry(3.74, 0.12, 3.24), orangeAccentMat);
        safetyRail.position.set(0, 2.9, -1.6);
        group.add(wallL, wallR, roof, safetyRail);

        coreMesh = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.72, 1.55), coreMat);
        coreMesh.position.set(0, 2.35, -1.6);
        group.add(coreMesh);
      }

      // Status Beacon Tower
      const beaconPole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.46, 10), brushedMetalMat);
      beaconPole.position.set(1.48, 3.68, -1.6);
      const beaconMat = new THREE.MeshBasicMaterial({ color: 0x64866a });
      const beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.28, 16), beaconMat);
      beacon.position.set(1.48, 3.98, -1.6);
      group.add(beaconPole, beacon);

      // Live Thermal Heat-Map Floor Halo + PointLight
      const thermalLight = new THREE.PointLight(0x64866a, 1.4, 9.0);
      thermalLight.position.set(0, 2.1, -1.4);
      group.add(thermalLight);

      const thermalFloorMat = new THREE.MeshBasicMaterial({
        map: makeThermalHaloTexture("#64866a"),
        transparent: true,
        opacity: 0.48,
        depthWrite: false,
      });
      const thermalFloorMesh = new THREE.Mesh(new THREE.PlaneGeometry(5.8, 5.8), thermalFloorMat);
      thermalFloorMesh.rotation.x = -Math.PI / 2;
      thermalFloorMesh.position.set(0, 0.05, -1.4);
      group.add(thermalFloorMesh);

      // Downstream QC Laser Inspection Gate
      const qcArchL = new THREE.Mesh(new THREE.BoxGeometry(0.22, 1.95, 0.22), darkChassisMat);
      qcArchL.position.set(-1.44, 1.48, 3.6);
      const qcArchR = qcArchL.clone();
      qcArchR.position.x = 1.44;
      const qcTop = new THREE.Mesh(new THREE.BoxGeometry(3.12, 0.24, 0.36), navySteelMat);
      qcTop.position.set(0, 2.48, 3.6);
      const laserMat = new THREE.MeshBasicMaterial({ color: 0x64866a, transparent: true, opacity: 0.2 });
      const laserPlane = new THREE.Mesh(new THREE.PlaneGeometry(2.34, 1.28), laserMat);
      laserPlane.position.set(0, 1.72, 3.6);
      group.add(qcArchL, qcArchR, qcTop, laserPlane);

      // Articulated 2-Joint Robotic Arm (Cream + Burnt Orange Industrial Finish)
      const armTurret = new THREE.Group();
      armTurret.position.set(2.2, 0.04, 1.45);
      const armPedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.52, 0.96, 16), darkChassisMat);
      armPedestal.position.y = 0.48;
      const shoulderJoint = new THREE.Mesh(new THREE.SphereGeometry(0.29, 14, 14), brushedMetalMat);
      shoulderJoint.position.y = 1.06;
      const lowerBoom = new THREE.Mesh(new THREE.BoxGeometry(0.24, 1.45, 0.24), creamPanelMat);
      lowerBoom.position.set(-0.22, 1.66, 0);
      lowerBoom.rotation.z = 0.32;

      const armForearm = new THREE.Group();
      armForearm.position.set(-0.44, 2.26, 0);
      const elbow = new THREE.Mesh(new THREE.SphereGeometry(0.21, 12, 12), brushedMetalMat);
      const upperBoom = new THREE.Mesh(new THREE.BoxGeometry(0.18, 1.22, 0.18), orangeAccentMat);
      upperBoom.position.set(-0.46, -0.35, 0);
      upperBoom.rotation.z = -1.05;
      const gripper = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.18, 0.34), brushedMetalMat);
      gripper.position.set(-0.94, -0.62, 0);
      armForearm.add(elbow, upperBoom, gripper);

      armTurret.add(armPedestal, shoulderJoint, lowerBoom, armForearm);
      group.add(armTurret);

      // Line-specific Workpieces / Assemblies
      const crates: THREE.Mesh[] = [];
      for (let i = 0; i < 5; i++) {
        const crateGeo =
          cfg.kind === "packaging"
            ? new THREE.BoxGeometry(1.18, 0.68, 1.18)
            : new THREE.BoxGeometry(1.04, 0.48, 1.04);
        const crate = new THREE.Mesh(
          crateGeo,
          new THREE.MeshStandardMaterial({ color: 0xd8d2c5, metalness: 0.22, roughness: 0.48 })
        );
        if (cfg.kind === "spindle") {
          const billet = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.34, 0.22, 16), brushedMetalMat);
          billet.position.y = 0.32;
          crate.add(billet);
        } else if (cfg.kind === "drive") {
          const driveHousing = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.28, 0.64), navySteelMat);
          driveHousing.position.y = 0.34;
          crate.add(driveHousing);
        } else {
          const tapeBand = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.08, 0.24), orangeAccentMat);
          tapeBand.position.y = 0.36;
          crate.add(tapeBand);
        }
        crate.position.set(0, 1.26, -5.2 + i * 2.6);
        crate.castShadow = true;
        group.add(crate);
        crates.push(crate);
      }

      // Floating High-Contrast Telemetry Sprite
      const labelSprite = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: makeLineLabelTexture(cfg.title, "NOMINAL", "71.5°C | 100% SPD", "#64866a"),
        })
      );
      labelSprite.position.set(0, 5.15, 0.2);
      labelSprite.scale.set(5.3, 1.44, 1);
      group.add(labelSprite);

      scene.add(group);
      rigs.push({
        id: cfg.id,
        title: cfg.title,
        stripMat,
        coreMat,
        coreMesh,
        laserMat,
        beaconMat,
        thermalLight,
        thermalFloorMat,
        thermalFloorMesh,
        lastThermalHex: "#64866a",
        armTurret,
        armForearm,
        crates,
        labelSprite,
        lastLabelKey: "",
      });
    });

    // Load Redistribution Indicator Arcs (Burnt Orange when Lines 2 & 3 absorb Line 1 load)
    const transferParticles: THREE.Mesh[] = [];
    for (let i = 0; i < 10; i++) {
      const p = new THREE.Mesh(
        new THREE.SphereGeometry(0.16, 10, 10),
        new THREE.MeshBasicMaterial({ color: 0xe66a38 })
      );
      p.visible = false;
      scene.add(p);
      transferParticles.push(p);
    }

    let animId = 0;
    const clock = new THREE.Clock();

    const animate = () => {
      animId = requestAnimationFrame(animate);
      const dt = Math.min(clock.getDelta(), 0.05);
      const elapsed = clock.getElapsedTime();
      const snap = stateRef.current;
      const stage = cinematicRef.current;

      // Smooth lighting progression during the timed cinematic intro
      let ambTarget = 0.78;
      let keyTarget = 1.45;
      let fillTarget = 0.75;
      let beamIntensity = 0;
      let beamX = 0;
      let beamY = 7.5;
      let beamZ = 0;
      let conduitTarget = 0.45;

      if (stage === 0) {
        ambTarget = 0.14;
        keyTarget = 0.28;
        fillTarget = 0.14;
        beamIntensity = 0.7;
        conduitTarget = 0.12;
      } else if (stage === 1) {
        ambTarget = 0.34;
        keyTarget = 0.65;
        fillTarget = 0.35;
        beamIntensity = 4.0;
        beamX = -7.6;
        beamY = 6.2;
        beamZ = 0.4;
        conduitTarget = 0.3;
      } else if (stage === 2) {
        ambTarget = 0.52;
        keyTarget = 0.96;
        fillTarget = 0.5;
        beamIntensity = 4.0;
        beamX = 0;
        beamY = 6.2;
        beamZ = 0.4;
        conduitTarget = 0.45;
      } else if (stage === 3) {
        ambTarget = 0.68;
        keyTarget = 1.22;
        fillTarget = 0.64;
        beamIntensity = 4.0;
        beamX = 7.6;
        beamY = 6.2;
        beamZ = 0.4;
        conduitTarget = 0.6;
      } else if (stage !== null && stage >= 4) {
        ambTarget = 0.78;
        keyTarget = 1.45;
        fillTarget = 0.75;
        beamIntensity = stage === 4 ? 4.2 : 1.4;
        beamX = 0;
        beamY = 9.2;
        beamZ = -5.4;
        conduitTarget = stage === 4 ? 0.92 : 0.55;
      }

      ambientLight.intensity = THREE.MathUtils.lerp(ambientLight.intensity, ambTarget, 0.08);
      keyLight.intensity = THREE.MathUtils.lerp(keyLight.intensity, keyTarget, 0.08);
      frontFill.intensity = THREE.MathUtils.lerp(frontFill.intensity, fillTarget, 0.08);
      focusBeam.intensity = THREE.MathUtils.lerp(focusBeam.intensity, beamIntensity, 0.1);
      focusBeam.position.x = THREE.MathUtils.lerp(focusBeam.position.x, beamX, 0.09);
      focusBeam.position.y = THREE.MathUtils.lerp(focusBeam.position.y, beamY, 0.09);
      focusBeam.position.z = THREE.MathUtils.lerp(focusBeam.position.z, beamZ, 0.09);
      conduitMat.opacity = THREE.MathUtils.lerp(conduitMat.opacity, conduitTarget, 0.09);

      if (desiredCamPos.current && desiredCamTarget.current && !isDraggingRef.current) {
        camera.position.lerp(desiredCamPos.current, 0.08);
        controls.target.lerp(desiredCamTarget.current, 0.08);
        if (camera.position.distanceTo(desiredCamPos.current) < 0.05) {
          desiredCamPos.current = null;
          desiredCamTarget.current = null;
        }
      } else if (!isDraggingRef.current) {
        camera.position.x += pointerOffset.current.x * 0.008;
        camera.position.y = Math.max(4.0, camera.position.y + pointerOffset.current.y * 0.004);
      }

      const redistributing =
        snap.lines.LINE_2?.status === "LOAD_BOOSTED" ||
        snap.lines.LINE_3?.status === "LOAD_BOOSTED";

      transferParticles.forEach((p, idx) => {
        p.visible = redistributing;
        if (!redistributing) return;
        const t = (elapsed * 0.78 + idx / transferParticles.length) % 1;
        const targetX = idx % 2 === 0 ? 0 : 7.6;
        p.position.x = THREE.MathUtils.lerp(-7.6, targetX, t);
        p.position.y = 1.8 + Math.sin(t * Math.PI) * 3.2;
        p.position.z = 1.6 - t * 0.9;
      });

      rigs.forEach((rig) => {
        const line = snap.lines[rig.id];
        if (!line) return;
        const statusColor = STATUS_COLORS[line.status] ?? 0x64866a;
        const speedFactor = line.status === "SHUTDOWN" ? 0 : (line.telemetry.speed_pct || 0) / 100;

        rig.stripMat.color.setHex(statusColor);
        rig.stripMat.emissive.setHex(statusColor);
        rig.beaconMat.color.setHex(statusColor);
        rig.laserMat.color.setHex(statusColor);

        const thermalHex = thermalColorFromTemp(
          line.telemetry.temperature_c,
          line.status,
          line.telemetry.stale
        );
        const thermalHexStr = `#${thermalHex.toString(16).padStart(6, "0")}`;
        rig.coreMat.color.setHex(thermalHex);
        rig.coreMat.emissive.setHex(thermalHex);
        rig.thermalLight.color.setHex(thermalHex);

        if (thermalHexStr !== rig.lastThermalHex) {
          rig.lastThermalHex = thermalHexStr;
          rig.thermalFloorMat.map?.dispose();
          rig.thermalFloorMat.map = makeThermalHaloTexture(thermalHexStr);
          rig.thermalFloorMat.needsUpdate = true;
        }

        const showThermal = thermalOverlayRef.current;
        rig.thermalFloorMesh.visible = showThermal;

        if (line.status === "CRITICAL" || line.status === "WARNING") {
          const pulse = 0.65 + Math.sin(elapsed * 7.0) * 0.35;
          rig.coreMat.emissiveIntensity = pulse;
          rig.thermalLight.intensity = showThermal ? 2.4 + Math.sin(elapsed * 7.0) * 0.8 : 1.0;
          rig.thermalFloorMat.opacity = showThermal ? 0.62 + Math.sin(elapsed * 5.5) * 0.18 : 0;
          rig.coreMesh.position.x = Math.sin(elapsed * 42) * (line.status === "CRITICAL" ? 0.06 : 0.025);
        } else {
          rig.coreMat.emissiveIntensity = line.status === "SHUTDOWN" ? 0.15 : 0.4;
          rig.thermalLight.intensity = showThermal ? (line.status === "SHUTDOWN" ? 0.7 : 1.45) : 0.75;
          rig.thermalFloorMat.opacity = showThermal ? (line.status === "SHUTDOWN" ? 0.25 : 0.42) : 0;
          rig.coreMesh.position.x = 0;
        }

        if (speedFactor > 0) {
          rig.armTurret.rotation.y = Math.sin(elapsed * 1.9 * speedFactor) * 0.5;
          rig.armForearm.rotation.z = Math.sin(elapsed * 3.8 * speedFactor) * 0.16;
        } else {
          rig.armTurret.rotation.y = 0;
          rig.armForearm.rotation.z = 0;
        }

        rig.crates.forEach((crate) => {
          if (speedFactor > 0) {
            crate.position.z += dt * 2.75 * speedFactor;
            if (crate.position.z > 6.3) crate.position.z = -6.3;
          }
          const mat = crate.material as THREE.MeshStandardMaterial;
          if (line.status === "LOAD_BOOSTED") mat.color.setHex(0xead9cc);
          else if (line.status === "CRITICAL") mat.color.setHex(0xe5a8a2);
          else if (line.status === "SHUTDOWN") mat.color.setHex(0x4b5b67);
          else mat.color.setHex(0xd8d2c5);
        });

        const tStr =
          line.telemetry.temperature_c !== null
            ? `${line.telemetry.temperature_c.toFixed(1)}°C`
            : "MISSING";
        const vibStr =
          line.telemetry.vibration_mms !== null
            ? `${line.telemetry.vibration_mms.toFixed(1)} mm/s`
            : "N/A";
        const key = `${line.status}|${tStr}|${vibStr}|${line.throughput_uph}|${line.telemetry.speed_pct}|${line.telemetry.stale}`;
        if (key !== rig.lastLabelKey) {
          rig.lastLabelKey = key;
          const hexStr = `#${statusColor.toString(16).padStart(6, "0")}`;
          const statusMap: Record<string, string> = {
            NOMINAL: "RUNNING",
            WARNING: "WARNING",
            CRITICAL: "CRITICAL FAULT",
            DERATED: "SLOWED",
            SHUTDOWN: "STOPPED",
            LOAD_BOOSTED: "EXTRA LOAD",
          };
          const friendlyStatus = statusMap[line.status] || line.status;
          const statusLine = line.telemetry.stale ? `${friendlyStatus} · STALE` : friendlyStatus;
          const newTex = makeLineLabelTexture(
            `${rig.title} · ${line.throughput_uph.toFixed(0)} units/hr`,
            statusLine,
            `${tStr} | ${vibStr} | ${line.telemetry.speed_pct.toFixed(0)}%`,
            hexStr
          );
          const sprMat = rig.labelSprite.material as THREE.SpriteMaterial;
          sprMat.map?.dispose();
          sprMat.map = newTex;
          sprMat.needsUpdate = true;
        }
      });

      controls.update();
      renderer.render(scene, camera);
    };

    animate();

    const handleResize = () => {
      if (!container) return;
      camera.aspect = container.clientWidth / container.clientHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(container.clientWidth, container.clientHeight);
    };
    window.addEventListener("resize", handleResize);

    return () => {
      cancelAnimationFrame(animId);
      window.removeEventListener("resize", handleResize);
      controls.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [initialPreset]);

  const switchCamera = (preset: CameraPreset) => {
    setCamPreset(preset);
    const { pos, target } = presetCoords(preset);
    desiredCamPos.current = new THREE.Vector3(...pos);
    desiredCamTarget.current = new THREE.Vector3(...target);
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
    const ny = ((e.clientY - rect.top) / rect.height - 0.5) * -2;
    pointerOffset.current = { x: nx, y: ny };
  };

  const handleMouseLeave = () => {
    pointerOffset.current = { x: 0, y: 0 };
  };

  return (
    <div
      className="factory-viewport"
      style={{ height: `${height}px` }}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
    >
      <div ref={mountRef} style={{ width: "100%", height: "100%" }} />

      {/* Top Frosted Floating Controls + Live Output */}
      <div className="hud-top">
        {interactiveControls ? (
          <div className="hud-floating" style={{ pointerEvents: "auto" }}>
            <button
              type="button"
              className={`hud-btn ${camPreset === "overview" ? "hud-btn-active" : ""}`}
              onClick={() => switchCamera("overview")}
            >
              Overview
            </button>
            <button
              type="button"
              className={`hud-btn ${camPreset === "line1" ? "hud-btn-active" : ""}`}
              onClick={() => switchCamera("line1")}
            >
              Line 1 Focus
            </button>
            <button
              type="button"
              className={`hud-btn ${camPreset === "agents" ? "hud-btn-active" : ""}`}
              onClick={() => switchCamera("agents")}
            >
              AI Memory Core
            </button>
            <button
              type="button"
              className={`hud-btn ${thermalOverlay ? "hud-btn-thermal" : ""}`}
              onClick={() => setThermalOverlay((v) => !v)}
            >
              Thermal Map: {thermalOverlay ? "ON" : "OFF"}
            </button>
          </div>
        ) : (
          <div />
        )}

        <div className="hud-floating" style={{ pointerEvents: "auto" }}>
          <span className="badge badge-nominal mono">
            Output {factoryState.total_throughput_uph} / {factoryState.target_total_uph} units/hr
          </span>
          <span className="badge badge-neutral mono">
            Scrap {factoryState.total_scrap_rate_pct}%
          </span>
        </div>
      </div>

      {/* Bottom Frosted Status Legend */}
      <div className="hud-floating hud-bottom">
        <div className="pill-row">
          <span className="badge badge-nominal">● Running</span>
          <span className="badge badge-warn">● Warning / Slowed</span>
          <span className="badge badge-crit">● Critical Fault</span>
          <span className="badge badge-orange">● Taking Extra Work</span>
          <span className="badge badge-neutral">● Stopped</span>
        </div>
        {activeAgentStep && (
          <span className="badge badge-orange mono">{activeAgentStep}</span>
        )}
      </div>
    </div>
  );
};
