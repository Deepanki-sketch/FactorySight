import React, { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { AssemblyLineId, FactoryStateSnapshot, LineStatus } from "../types";

interface Factory3DSceneProps {
  factoryState: FactoryStateSnapshot;
  activeAgentStep?: string;
}

const STATUS_COLORS: Record<LineStatus, number> = {
  NOMINAL: 0x0f766e,
  WARNING: 0xd97706,
  CRITICAL: 0xe11d48,
  DERATED: 0xeab308,
  SHUTDOWN: 0x64748b,
  LOAD_BOOSTED: 0x2563eb,
};

function makeBannerTexture(title: string, subtitle: string): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = 200;
  const ctx = canvas.getContext("2d")!;

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.strokeStyle = "#d6d3c9";
  ctx.lineWidth = 6;
  ctx.strokeRect(6, 6, canvas.width - 12, canvas.height - 12);

  ctx.fillStyle = "#141619";
  ctx.font = "700 44px Inter, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText(title, canvas.width / 2, 86);

  ctx.fillStyle = "#2563eb";
  ctx.font = "600 24px monospace";
  ctx.fillText(subtitle, canvas.width / 2, 142);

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
  canvas.height = 152;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "rgba(255, 255, 255, 0.96)";
  ctx.fillRect(0, 0, 512, 152);
  ctx.strokeStyle = colorHex;
  ctx.lineWidth = 6;
  ctx.strokeRect(4, 4, 504, 144);

  ctx.fillStyle = "#141619";
  ctx.font = "700 30px Inter, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText(label, 256, 46);

  ctx.fillStyle = colorHex;
  ctx.font = "700 24px monospace";
  ctx.fillText(status, 256, 88);

  ctx.fillStyle = "#646a73";
  ctx.font = "600 21px monospace";
  ctx.fillText(metrics, 256, 126);

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

export const Factory3DScene: React.FC<Factory3DSceneProps> = ({
  factoryState,
  activeAgentStep,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const stateRef = useRef<FactoryStateSnapshot>(factoryState);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const [camPreset, setCamPreset] = useState<"overview" | "line1" | "agents">("overview");

  stateRef.current = factoryState;

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xeeece6);
    scene.fog = new THREE.Fog(0xeeece6, 26, 54);

    const camera = new THREE.PerspectiveCamera(
      44,
      container.clientWidth / container.clientHeight,
      0.1,
      160
    );
    camera.position.set(0, 14, 21);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.target.set(0, 2.1, 0);
    controls.maxPolarAngle = Math.PI / 2.1;
    controls.minDistance = 8;
    controls.maxDistance = 36;
    controlsRef.current = controls;

    // Clean Studio Lighting
    scene.add(new THREE.AmbientLight(0xffffff, 1.15));
    const keyLight = new THREE.DirectionalLight(0xfffbeb, 1.3);
    keyLight.position.set(12, 24, 16);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0xe0f2fe, 0.55);
    fillLight.position.set(-14, 12, -8);
    scene.add(fillLight);

    // Architectural Studio Floor
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(44, 34),
      new THREE.MeshStandardMaterial({ color: 0xf7f6f2, roughness: 0.9, metalness: 0.05 })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);

    const grid = new THREE.GridHelper(36, 36, 0xd8d5cc, 0xe8e5dd);
    grid.position.y = 0.01;
    scene.add(grid);

    // Minimalist Steel Gantry + Clean White Banner
    const gantryMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.5, roughness: 0.4 });
    const pillarL = new THREE.Mesh(new THREE.BoxGeometry(0.45, 7.8, 0.45), gantryMat);
    pillarL.position.set(-12, 3.9, -6.4);
    const pillarR = pillarL.clone();
    pillarR.position.x = 12;
    const beam = new THREE.Mesh(new THREE.BoxGeometry(24.6, 0.4, 0.5), gantryMat);
    beam.position.set(0, 7.7, -6.4);
    scene.add(pillarL, pillarR, beam);

    const bannerMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(17.2, 3.35),
      new THREE.MeshBasicMaterial({
        map: makeBannerTexture(
          "FACTORYSIGHT  •  HACK WITH HYDERABAD 4.0",
          "DEVNOVATE  ×  HINDSIGHT MEMORY ARCHITECTURE"
        ),
      })
    );
    bannerMesh.position.set(0, 5.9, -6.1);
    scene.add(bannerMesh);

    const lineConfigs: { id: AssemblyLineId; x: number; title: string }[] = [
      { id: "LINE_1", x: -7.4, title: "LINE 1 • SPINDLE" },
      { id: "LINE_2", x: 0, title: "LINE 2 • DRIVE" },
      { id: "LINE_3", x: 7.4, title: "LINE 3 • PACKAGING" },
    ];

    interface LineRig {
      id: AssemblyLineId;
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

      // Matte graphite conveyor base
      const bed = new THREE.Mesh(
        new THREE.BoxGeometry(3.0, 0.8, 13.2),
        new THREE.MeshStandardMaterial({ color: 0x2b303a, metalness: 0.4, roughness: 0.5 })
      );
      bed.position.y = 0.42;
      bed.castShadow = true;
      bed.receiveShadow = true;
      group.add(bed);

      const belt = new THREE.Mesh(
        new THREE.BoxGeometry(2.35, 0.1, 12.9),
        new THREE.MeshStandardMaterial({ color: 0x1a1d24, roughness: 0.85 })
      );
      belt.position.y = 0.86;
      group.add(belt);

      const stripMat = new THREE.MeshStandardMaterial({
        color: 0x0f766e,
        emissive: 0x0f766e,
        emissiveIntensity: 0.35,
      });
      const stripL = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.14, 13.0), stripMat);
      stripL.position.set(-1.5, 0.78, 0);
      const stripR = stripL.clone();
      stripR.position.x = 1.5;
      group.add(stripL, stripR);

      // Clean brushed aluminum arch
      const arch = new THREE.Mesh(
        new THREE.BoxGeometry(3.4, 2.5, 2.1),
        new THREE.MeshStandardMaterial({ color: 0xdbe0e8, metalness: 0.35, roughness: 0.35 })
      );
      arch.position.set(0, 1.75, -0.8);
      arch.castShadow = true;
      group.add(arch);

      const spindleMat = new THREE.MeshStandardMaterial({
        color: 0x0f766e,
        emissive: 0x0f766e,
        emissiveIntensity: 0.25,
        metalness: 0.4,
      });
      const spindleMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.56, 1.3, 24), spindleMat);
      spindleMesh.position.set(0, 1.85, -0.8);
      group.add(spindleMesh);

      const beaconMat = new THREE.MeshBasicMaterial({ color: 0x0f766e });
      const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.26, 16, 16), beaconMat);
      beacon.position.set(0, 3.25, -0.8);
      group.add(beacon);

      // Minimalist robotic arm
      const armPivot = new THREE.Group();
      armPivot.position.set(2.05, 0.8, 2.2);
      const armBase = new THREE.Mesh(
        new THREE.CylinderGeometry(0.32, 0.4, 0.85, 16),
        new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.5 })
      );
      armBase.position.y = 0.42;
      const armBoom = new THREE.Mesh(
        new THREE.BoxGeometry(0.22, 1.65, 0.22),
        new THREE.MeshStandardMaterial({ color: 0xf8fafc, metalness: 0.25, roughness: 0.3 })
      );
      armBoom.position.set(-0.4, 1.35, 0);
      armBoom.rotation.z = 0.42;
      armPivot.add(armBase, armBoom);
      group.add(armPivot);

      // Matte aluminum / ceramic crates
      const crates: THREE.Mesh[] = [];
      for (let i = 0; i < 5; i++) {
        const crate = new THREE.Mesh(
          new THREE.BoxGeometry(1.1, 0.68, 1.1),
          new THREE.MeshStandardMaterial({ color: 0xfafaf9, metalness: 0.15, roughness: 0.45 })
        );
        crate.position.set(0, 1.28, -5.2 + i * 2.6);
        crate.castShadow = true;
        group.add(crate);
        crates.push(crate);
      }

      const labelSprite = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: makeLineLabelTexture(cfg.title, "NOMINAL", "71.5C | 100%", "#0f766e"),
        })
      );
      labelSprite.position.set(0, 4.65, 0.2);
      labelSprite.scale.set(5.1, 1.55, 1);
      group.add(labelSprite);

      scene.add(group);
      rigs.push({
        id: cfg.id,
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

    // Minimalist Floating AI Nodes (Hindsight, Executor, Reflector)
    const aiGroup = new THREE.Group();
    aiGroup.position.set(0, 9.2, 0.2);
    scene.add(aiGroup);

    const hindsightCore = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.95, 0),
      new THREE.MeshStandardMaterial({ color: 0x2563eb, metalness: 0.4, roughness: 0.25 })
    );
    const executorNode = new THREE.Mesh(
      new THREE.SphereGeometry(0.5, 20, 20),
      new THREE.MeshStandardMaterial({ color: 0x141619, metalness: 0.4, roughness: 0.25 })
    );
    executorNode.position.set(-2.9, -0.25, 0.4);
    const reflectorNode = new THREE.Mesh(
      new THREE.SphereGeometry(0.5, 20, 20),
      new THREE.MeshStandardMaterial({ color: 0x0f766e, metalness: 0.4, roughness: 0.25 })
    );
    reflectorNode.position.set(2.9, -0.25, 0.4);
    aiGroup.add(hindsightCore, executorNode, reflectorNode);

    const beamMat = new THREE.LineBasicMaterial({ color: 0x94a3b8, transparent: true, opacity: 0.45 });
    [
      [new THREE.Vector3(-2.9, 8.95, 0.6), new THREE.Vector3(-7.4, 3.4, 0)],
      [new THREE.Vector3(0, 8.95, 0.6), new THREE.Vector3(0, 3.4, 0)],
      [new THREE.Vector3(2.9, 8.95, 0.6), new THREE.Vector3(7.4, 3.4, 0)],
    ].forEach(([a, b]) => {
      scene.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([a, b]), beamMat));
    });

    // Cobalt Load-Transfer Particles (Line 1 -> Lines 2 & 3)
    const transferParticles: THREE.Mesh[] = [];
    for (let i = 0; i < 10; i++) {
      const p = new THREE.Mesh(
        new THREE.SphereGeometry(0.2, 10, 10),
        new THREE.MeshBasicMaterial({ color: 0x2563eb })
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

      hindsightCore.rotation.y += dt * 0.75;
      executorNode.position.y = -0.25 + Math.sin(elapsed * 2) * 0.18;
      reflectorNode.position.y = -0.25 + Math.cos(elapsed * 2) * 0.18;

      const redistributing =
        snap.lines.LINE_2?.status === "LOAD_BOOSTED" ||
        snap.lines.LINE_3?.status === "LOAD_BOOSTED";

      transferParticles.forEach((p, idx) => {
        p.visible = redistributing;
        if (!redistributing) return;
        const t = (elapsed * 0.8 + idx / transferParticles.length) % 1;
        const targetX = idx % 2 === 0 ? 0 : 7.4;
        p.position.x = THREE.MathUtils.lerp(-7.4, targetX, t);
        p.position.y = 1.6 + Math.sin(t * Math.PI) * 3.5;
        p.position.z = 2.4 - t * 1.4;
      });

      rigs.forEach((rig) => {
        const line = snap.lines[rig.id];
        if (!line) return;
        const statusColor = STATUS_COLORS[line.status] ?? 0x0f766e;
        const speedFactor = line.status === "SHUTDOWN" ? 0 : (line.telemetry.speed_pct || 0) / 100;

        rig.stripMat.color.setHex(statusColor);
        rig.stripMat.emissive.setHex(statusColor);
        rig.beaconMat.color.setHex(statusColor);
        rig.spindleMat.color.setHex(statusColor);
        rig.spindleMat.emissive.setHex(statusColor);

        if (line.status === "CRITICAL" || line.status === "WARNING") {
          rig.spindleMat.emissiveIntensity = 0.55 + Math.sin(elapsed * 7) * 0.35;
          rig.spindleMesh.position.x = Math.sin(elapsed * 42) * (line.status === "CRITICAL" ? 0.075 : 0.03);
        } else {
          rig.spindleMat.emissiveIntensity = line.status === "SHUTDOWN" ? 0.1 : 0.3;
          rig.spindleMesh.position.x = 0;
        }

        rig.armPivot.rotation.y = speedFactor > 0 ? Math.sin(elapsed * 2.2 * speedFactor) * 0.6 : 0;
        rig.crates.forEach((crate) => {
          if (speedFactor > 0) {
            crate.position.z += dt * 2.9 * speedFactor;
            if (crate.position.z > 6.2) crate.position.z = -6.2;
          }
          const mat = crate.material as THREE.MeshStandardMaterial;
          if (line.status === "LOAD_BOOSTED") mat.color.setHex(0xdbeafe);
          else if (line.status === "CRITICAL") mat.color.setHex(0xffe4e6);
          else if (line.status === "SHUTDOWN") mat.color.setHex(0xe2e8f0);
          else mat.color.setHex(0xfafaf9);
        });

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
      cam.position.set(0, 14, 21);
      ctrl.target.set(0, 2.1, 0);
    } else if (preset === "line1") {
      cam.position.set(-12.2, 6.8, 11);
      ctrl.target.set(-7.4, 1.8, 0);
    } else {
      cam.position.set(0, 11.8, 12.2);
      ctrl.target.set(0, 8.2, 0);
    }
    ctrl.update();
  };

  return (
    <div style={{ position: "relative", width: "100%", height: "410px", borderRadius: "10px", overflow: "hidden", border: "1px solid #e4e1d8", background: "#eeece6" }}>
      <div ref={mountRef} style={{ width: "100%", height: "100%" }} />

      <div style={{ position: "absolute", top: 12, left: 12, display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
        <span className="badge">3D STUDIO • SIMULATED</span>
        <button className={`btn ${camPreset === "overview" ? "btn-dark" : ""}`} style={{ padding: "4px 9px", fontSize: 11 }} onClick={() => switchCamera("overview")}>
          Overview
        </button>
        <button className={`btn ${camPreset === "line1" ? "btn-dark" : ""}`} style={{ padding: "4px 9px", fontSize: 11 }} onClick={() => switchCamera("line1")}>
          Line 1 Focus
        </button>
        <button className={`btn ${camPreset === "agents" ? "btn-dark" : ""}`} style={{ padding: "4px 9px", fontSize: 11 }} onClick={() => switchCamera("agents")}>
          Agent Core
        </button>
      </div>

      <div style={{ position: "absolute", top: 12, right: 12, display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 6 }}>
        <div className="badge badge-nominal">
          Output: {factoryState.total_throughput_uph} / {factoryState.target_total_uph} UPH
        </div>
        {activeAgentStep && (
          <div className="badge badge-blue">
            {activeAgentStep}
          </div>
        )}
      </div>

      <div style={{ position: "absolute", bottom: 10, left: 12, right: 12, display: "flex", flexWrap: "wrap", justifyContent: "space-between", gap: 8, pointerEvents: "none" }}>
        <div className="pill-row">
          <span className="badge badge-nominal">● Nominal</span>
          <span className="badge badge-warn">● Warning / Derated</span>
          <span className="badge badge-crit">● Critical Fault</span>
          <span className="badge badge-blue">● Load Balanced</span>
        </div>
        <span className="badge badge-neutral">Drag to orbit • Scroll to zoom</span>
      </div>
    </div>
  );
};
