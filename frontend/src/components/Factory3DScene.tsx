import React, { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { AssemblyLineId, FactoryStateSnapshot, LineStatus } from "../types";

interface Factory3DSceneProps {
  factoryState: FactoryStateSnapshot;
  hindsightMode: string;
  activeAgentStep?: string;
}

const STATUS_COLORS: Record<LineStatus, number> = {
  NOMINAL: 0x10b981,
  WARNING: 0xf59e0b,
  CRITICAL: 0xf43f5e,
  DERATED: 0xfbbf24,
  SHUTDOWN: 0x3b82f6,
  LOAD_BOOSTED: 0x22d3ee,
};

function makeBannerTexture(
  title: string,
  subtitle: string,
  accentColor = "#38bdf8"
): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = 220;
  const ctx = canvas.getContext("2d")!;

  ctx.fillStyle = "#061024";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.strokeStyle = accentColor;
  ctx.lineWidth = 8;
  ctx.strokeRect(8, 8, canvas.width - 16, canvas.height - 16);

  ctx.fillStyle = "#38bdf8";
  ctx.font = "bold 46px Inter, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText(title, canvas.width / 2, 86);

  ctx.fillStyle = "#e2e8f0";
  ctx.font = "bold 28px monospace";
  ctx.fillText(subtitle, canvas.width / 2, 152);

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
  canvas.width = 512;
  canvas.height = 160;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "rgba(7, 15, 32, 0.94)";
  ctx.fillRect(0, 0, 512, 160);
  ctx.strokeStyle = colorHex;
  ctx.lineWidth = 6;
  ctx.strokeRect(4, 4, 504, 152);

  ctx.fillStyle = "#f8fafc";
  ctx.font = "bold 32px Inter, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText(label, 256, 48);

  ctx.fillStyle = colorHex;
  ctx.font = "bold 26px monospace";
  ctx.fillText(status, 256, 92);

  ctx.fillStyle = "#cbd5e1";
  ctx.font = "22px monospace";
  ctx.fillText(metrics, 256, 132);

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

export const Factory3DScene: React.FC<Factory3DSceneProps> = ({
  factoryState,
  hindsightMode,
  activeAgentStep,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const stateRef = useRef<FactoryStateSnapshot>(factoryState);
  const modeRef = useRef<string>(hindsightMode);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const [camPreset, setCamPreset] = useState<"overview" | "line1" | "agents">("overview");

  stateRef.current = factoryState;
  modeRef.current = hindsightMode;

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x030816);
    scene.fog = new THREE.FogExp2(0x030816, 0.022);

    const camera = new THREE.PerspectiveCamera(
      46,
      container.clientWidth / container.clientHeight,
      0.1,
      200
    );
    camera.position.set(0, 14.5, 21.5);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    container.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.target.set(0, 2.2, 0);
    controls.maxPolarAngle = Math.PI / 2.08;
    controls.minDistance = 8;
    controls.maxDistance = 38;
    controlsRef.current = controls;

    // Lighting
    scene.add(new THREE.AmbientLight(0x94a3b8, 0.85));
    const dirLight = new THREE.DirectionalLight(0xe0f2fe, 1.4);
    dirLight.position.set(12, 24, 14);
    dirLight.castShadow = true;
    scene.add(dirLight);

    const cyanRim = new THREE.PointLight(0x38bdf8, 1.8, 35);
    cyanRim.position.set(0, 10, -4);
    scene.add(cyanRim);

    // Industrial Floor & Grid
    const floorGeo = new THREE.PlaneGeometry(38, 28);
    const floorMat = new THREE.MeshStandardMaterial({
      color: 0x0b1222,
      roughness: 0.78,
      metalness: 0.25,
    });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);

    const grid = new THREE.GridHelper(36, 36, 0x1e3a5f, 0x0f2038);
    grid.position.y = 0.01;
    scene.add(grid);

    // Overhead Factory Gantry + Hack with Hyderabad 4.0 / Devnovate x Hindsight Banner
    const gantryMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.7, roughness: 0.3 });
    const pillarL = new THREE.Mesh(new THREE.BoxGeometry(0.6, 8.2, 0.6), gantryMat);
    pillarL.position.set(-12.5, 4.1, -6.5);
    const pillarR = new THREE.Mesh(new THREE.BoxGeometry(0.6, 8.2, 0.6), gantryMat);
    pillarR.position.set(12.5, 4.1, -6.5);
    const crossBeam = new THREE.Mesh(new THREE.BoxGeometry(26, 0.55, 0.7), gantryMat);
    crossBeam.position.set(0, 8.1, -6.5);
    scene.add(pillarL, pillarR, crossBeam);

    const bannerMat = new THREE.MeshBasicMaterial({
      map: makeBannerTexture(
        "FACTORYSIGHT  //  HACK WITH HYDERABAD 4.0",
        "DEVNOVATE  •  POWERED BY HINDSIGHT MEMORY",
        "#38bdf8"
      ),
    });
    const bannerMesh = new THREE.Mesh(new THREE.PlaneGeometry(17.5, 3.6), bannerMat);
    bannerMesh.position.set(0, 6.2, -6.1);
    scene.add(bannerMesh);

    // Three Assembly Lines (Z positions: -3, 1.5, 6) -> actually X positions (-7.5, 0, 7.5) running along Z!
    const lineConfigs: { id: AssemblyLineId; x: number; title: string }[] = [
      { id: "LINE_1", x: -7.5, title: "LINE 1 • SPINDLE" },
      { id: "LINE_2", x: 0, title: "LINE 2 • DRIVE" },
      { id: "LINE_3", x: 7.5, title: "LINE 3 • PACKAGING" },
    ];

    interface LineRig {
      id: AssemblyLineId;
      group: THREE.Group;
      stripMat: THREE.MeshStandardMaterial;
      spindleMat: THREE.MeshStandardMaterial;
      spindleMesh: THREE.Mesh;
      beaconMat: THREE.MeshBasicMaterial;
      armPivot: THREE.Group;
      crates: THREE.Mesh[];
      labelSprite: THREE.Sprite;
      lastLabelKey: string;
    }

    const rigs: LineRig[] = [];

    lineConfigs.forEach((cfg) => {
      const group = new THREE.Group();
      group.position.set(cfg.x, 0, 0.8);

      // Conveyor bed
      const bed = new THREE.Mesh(
        new THREE.BoxGeometry(3.1, 0.85, 13.5),
        new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.65, roughness: 0.35 })
      );
      bed.position.y = 0.45;
      group.add(bed);

      // Belt top
      const belt = new THREE.Mesh(
        new THREE.BoxGeometry(2.5, 0.12, 13.2),
        new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.9 })
      );
      belt.position.y = 0.92;
      group.add(belt);

      // Glowing status strips along edges
      const stripMat = new THREE.MeshStandardMaterial({
        color: 0x10b981,
        emissive: 0x10b981,
        emissiveIntensity: 0.8,
      });
      const stripL = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.16, 13.3), stripMat);
      stripL.position.set(-1.55, 0.82, 0);
      const stripR = stripL.clone();
      stripR.position.x = 1.55;
      group.add(stripL, stripR);

      // Spindle / Machine Processing Arch
      const archMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.7, roughness: 0.25 });
      const arch = new THREE.Mesh(new THREE.BoxGeometry(3.6, 2.7, 2.3), archMat);
      arch.position.set(0, 1.85, -0.8);
      group.add(arch);

      const spindleMat = new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        emissive: 0x0ea5e9,
        emissiveIntensity: 0.5,
        metalness: 0.5,
      });
      const spindleMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.62, 1.35, 20), spindleMat);
      spindleMesh.position.set(0, 1.9, -0.8);
      group.add(spindleMesh);

      // Overhead Status Beacon
      const beaconMat = new THREE.MeshBasicMaterial({ color: 0x10b981 });
      const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.32, 16, 16), beaconMat);
      beacon.position.set(0, 3.55, -0.8);
      group.add(beacon);

      // Articulated Robotic Arm beside belt
      const armPivot = new THREE.Group();
      armPivot.position.set(2.15, 0.9, 2.3);
      const armBase = new THREE.Mesh(
        new THREE.CylinderGeometry(0.35, 0.45, 0.9, 14),
        new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.6 })
      );
      armBase.position.y = 0.45;
      const armBoom = new THREE.Mesh(
        new THREE.BoxGeometry(0.26, 1.75, 0.26),
        new THREE.MeshStandardMaterial({ color: 0x38bdf8, metalness: 0.4, roughness: 0.4 })
      );
      armBoom.position.set(-0.45, 1.45, 0);
      armBoom.rotation.z = 0.45;
      armPivot.add(armBase, armBoom);
      group.add(armPivot);

      // Moving Crates along conveyor
      const crates: THREE.Mesh[] = [];
      for (let i = 0; i < 5; i++) {
        const crate = new THREE.Mesh(
          new THREE.BoxGeometry(1.15, 0.72, 1.15),
          new THREE.MeshStandardMaterial({
            color: 0x64748b,
            emissive: 0x0f172a,
            metalness: 0.35,
            roughness: 0.45,
          })
        );
        crate.position.set(0, 1.35, -5.4 + i * 2.7);
        group.add(crate);
        crates.push(crate);
      }

      // Floating 3D Status Label Sprite
      const labelMat = new THREE.SpriteMaterial({
        map: makeLineLabelTexture(cfg.title, "NOMINAL", "71.5C | 100%", "#10b981"),
      });
      const labelSprite = new THREE.Sprite(labelMat);
      labelSprite.position.set(0, 4.9, 0.2);
      labelSprite.scale.set(5.4, 1.7, 1);
      group.add(labelSprite);

      scene.add(group);
      rigs.push({
        id: cfg.id,
        group,
        stripMat,
        spindleMat,
        spindleMesh,
        beaconMat,
        armPivot,
        crates,
        labelSprite,
        lastLabelKey: "",
      });
    });

    // Background AI Agent Brain Core (Hindsight + Executor + Reflector)
    const aiGroup = new THREE.Group();
    aiGroup.position.set(0, 9.8, 0.2);
    scene.add(aiGroup);

    const hindsightCore = new THREE.Mesh(
      new THREE.OctahedronGeometry(1.15, 0),
      new THREE.MeshStandardMaterial({
        color: 0x8b5cf6,
        emissive: 0x7c3aed,
        emissiveIntensity: 0.9,
        wireframe: false,
        metalness: 0.5,
      })
    );
    const executorNode = new THREE.Mesh(
      new THREE.SphereGeometry(0.62, 20, 20),
      new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x0284c7, emissiveIntensity: 0.9 })
    );
    executorNode.position.set(-3.2, -0.3, 0.6);

    const reflectorNode = new THREE.Mesh(
      new THREE.SphereGeometry(0.62, 20, 20),
      new THREE.MeshStandardMaterial({ color: 0x34d399, emissive: 0x059669, emissiveIntensity: 0.9 })
    );
    reflectorNode.position.set(3.2, -0.3, 0.6);

    aiGroup.add(hindsightCore, executorNode, reflectorNode);

    // Beam lines from Executor/Hindsight to Line 1, Line 2, Line 3
    const beamMat = new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.45 });
    const makeBeam = (start: THREE.Vector3, end: THREE.Vector3) => {
      const geo = new THREE.BufferGeometry().setFromPoints([start, end]);
      return new THREE.Line(geo, beamMat);
    };
    const beams = [
      makeBeam(new THREE.Vector3(-3.2, 9.5, 0.8), new THREE.Vector3(-7.5, 3.6, 0)),
      makeBeam(new THREE.Vector3(0, 9.5, 0.8), new THREE.Vector3(0, 3.6, 0)),
      makeBeam(new THREE.Vector3(3.2, 9.5, 0.8), new THREE.Vector3(7.5, 3.6, 0)),
    ];
    beams.forEach((b) => scene.add(b));

    // Load Redistribution Arc Particles (Line 1 -> Line 2 & Line 3)
    const transferParticles: THREE.Mesh[] = [];
    for (let i = 0; i < 12; i++) {
      const p = new THREE.Mesh(
        new THREE.SphereGeometry(0.22, 10, 10),
        new THREE.MeshBasicMaterial({ color: 0x22d3ee })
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

      // Rotate AI cores smoothly
      hindsightCore.rotation.y += dt * 0.9;
      hindsightCore.rotation.x = Math.sin(elapsed * 0.7) * 0.2;
      executorNode.position.y = -0.3 + Math.sin(elapsed * 2.2) * 0.25;
      reflectorNode.position.y = -0.3 + Math.cos(elapsed * 2.2) * 0.25;

      const l2Boosted = snap.lines.LINE_2?.status === "LOAD_BOOSTED";
      const l3Boosted = snap.lines.LINE_3?.status === "LOAD_BOOSTED";
      const redistributing = l2Boosted || l3Boosted;

      // Animate Load Redistribution Arcs from Line 1 to Lines 2 & 3
      transferParticles.forEach((p, idx) => {
        p.visible = redistributing;
        if (!redistributing) return;
        const t = (elapsed * 0.85 + idx / transferParticles.length) % 1;
        const targetX = idx % 2 === 0 ? 0 : 7.5;
        p.position.x = THREE.MathUtils.lerp(-7.5, targetX, t);
        p.position.y = 1.6 + Math.sin(t * Math.PI) * 3.8;
        p.position.z = 2.5 - t * 1.5;
      });

      rigs.forEach((rig) => {
        const line = snap.lines[rig.id];
        if (!line) return;
        const statusColor = STATUS_COLORS[line.status] ?? 0x10b981;
        const speedFactor = line.status === "SHUTDOWN" ? 0 : (line.telemetry.speed_pct || 0) / 100;

        rig.stripMat.color.setHex(statusColor);
        rig.stripMat.emissive.setHex(statusColor);
        rig.beaconMat.color.setHex(statusColor);

        // Thermal glow + vibration jitter on Line 1 fault
        if (line.status === "CRITICAL" || line.status === "WARNING") {
          const pulse = 0.7 + Math.sin(elapsed * 8) * 0.45;
          rig.spindleMat.color.setHex(line.status === "CRITICAL" ? 0xf43f5e : 0xf59e0b);
          rig.spindleMat.emissive.setHex(line.status === "CRITICAL" ? 0xe11d48 : 0xd97706);
          rig.spindleMat.emissiveIntensity = pulse;
          const shake = line.status === "CRITICAL" ? 0.08 : 0.035;
          rig.spindleMesh.position.x = Math.sin(elapsed * 45) * shake;
        } else if (line.status === "LOAD_BOOSTED") {
          rig.spindleMat.color.setHex(0x22d3ee);
          rig.spindleMat.emissive.setHex(0x06b6d4);
          rig.spindleMat.emissiveIntensity = 0.85;
          rig.spindleMesh.position.x = 0;
        } else if (line.status === "SHUTDOWN") {
          rig.spindleMat.color.setHex(0x3b82f6);
          rig.spindleMat.emissive.setHex(0x1d4ed8);
          rig.spindleMat.emissiveIntensity = 0.25;
          rig.spindleMesh.position.x = 0;
        } else {
          rig.spindleMat.color.setHex(0x38bdf8);
          rig.spindleMat.emissive.setHex(0x0ea5e9);
          rig.spindleMat.emissiveIntensity = 0.45;
          rig.spindleMesh.position.x = 0;
        }

        // Move crates & robot arm
        rig.armPivot.rotation.y = speedFactor > 0 ? Math.sin(elapsed * 2.4 * speedFactor) * 0.65 : 0;
        rig.crates.forEach((crate) => {
          if (speedFactor > 0) {
            crate.position.z += dt * 3.1 * speedFactor;
            if (crate.position.z > 6.4) crate.position.z = -6.4;
          }
          const mat = crate.material as THREE.MeshStandardMaterial;
          if (line.status === "LOAD_BOOSTED") {
            mat.color.setHex(0x38bdf8);
          } else if (line.status === "CRITICAL") {
            mat.color.setHex(0xfb7185);
          } else if (line.status === "SHUTDOWN") {
            mat.color.setHex(0x334155);
          } else {
            mat.color.setHex(0x64748b);
          }
        });

        // Update floating label only when metrics change
        const tStr = line.telemetry.temperature_c !== null ? `${line.telemetry.temperature_c.toFixed(1)}C` : "N/A";
        const key = `${line.status}|${tStr}|${line.throughput_uph}|${line.telemetry.speed_pct}`;
        if (key !== rig.lastLabelKey) {
          rig.lastLabelKey = key;
          const hexStr = `#${statusColor.toString(16).padStart(6, "0")}`;
          const newTex = makeLineLabelTexture(
            `${rig.id.replace("_", " ")} • ${line.throughput_uph.toFixed(0)} UPH`,
            line.status,
            `${tStr} | ${line.telemetry.speed_pct.toFixed(0)}% SPD`,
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
  }, []);

  const switchCamera = (preset: "overview" | "line1" | "agents") => {
    setCamPreset(preset);
    const cam = cameraRef.current;
    const ctrl = controlsRef.current;
    if (!cam || !ctrl) return;
    if (preset === "overview") {
      cam.position.set(0, 14.5, 21.5);
      ctrl.target.set(0, 2.2, 0);
    } else if (preset === "line1") {
      cam.position.set(-12.5, 7.2, 11.5);
      ctrl.target.set(-7.5, 1.8, 0);
    } else {
      cam.position.set(0, 12.2, 12.5);
      ctrl.target.set(0, 8.8, 0);
    }
    ctrl.update();
  };

  return (
    <div style={{ position: "relative", width: "100%", height: "430px", borderRadius: "12px", overflow: "hidden", border: "1px solid rgba(56, 189, 248, 0.25)" }}>
      <div ref={mountRef} style={{ width: "100%", height: "100%" }} />

      {/* Top-Left Overlay: Live Plant Banner & Camera Presets */}
      <div style={{ position: "absolute", top: 12, left: 12, display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
        <span className="badge badge-sky">3D LIVE FACTORY • SIMULATED</span>
        <button className={`btn ${camPreset === "overview" ? "btn-primary" : ""}`} style={{ padding: "4px 9px", fontSize: 11 }} onClick={() => switchCamera("overview")}>
          Overview
        </button>
        <button className={`btn ${camPreset === "line1" ? "btn-primary" : ""}`} style={{ padding: "4px 9px", fontSize: 11 }} onClick={() => switchCamera("line1")}>
          Line 1 Fault Cam
        </button>
        <button className={`btn ${camPreset === "agents" ? "btn-primary" : ""}`} style={{ padding: "4px 9px", fontSize: 11 }} onClick={() => switchCamera("agents")}>
          AI Memory Core
        </button>
      </div>

      {/* Top-Right Overlay: Plant Throughput & Agent Pulse */}
      <div style={{ position: "absolute", top: 12, right: 12, display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 6 }}>
        <div className="badge badge-emerald">
          Plant Output: {factoryState.total_throughput_uph} / {factoryState.target_total_uph} UPH
        </div>
        {activeAgentStep && (
          <div className="badge badge-violet">
            Agents Active: {activeAgentStep}
          </div>
        )}
      </div>

      {/* Bottom Legend */}
      <div style={{ position: "absolute", bottom: 10, left: 12, right: 12, display: "flex", flexWrap: "wrap", justifyContent: "space-between", gap: 8, pointerEvents: "none" }}>
        <div className="pill-row">
          <span className="badge badge-emerald">● Nominal</span>
          <span className="badge badge-amber">● Warning / Derated</span>
          <span className="badge badge-rose">● Critical Fault</span>
          <span className="badge badge-sky">● Isolated / Redistributed</span>
        </div>
        <span className="badge badge-slate">Drag to orbit • Scroll to zoom</span>
      </div>
    </div>
  );
};
