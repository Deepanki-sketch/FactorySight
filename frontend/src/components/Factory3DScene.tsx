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
  canvas.height = 190;
  const ctx = canvas.getContext("2d")!;

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.strokeStyle = "#d8d4c8";
  ctx.lineWidth = 5;
  ctx.strokeRect(6, 6, canvas.width - 12, canvas.height - 12);

  ctx.fillStyle = "#141619";
  ctx.font = "700 42px Inter, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText(title, canvas.width / 2, 82);

  ctx.fillStyle = "#2563eb";
  ctx.font = "600 23px monospace";
  ctx.fillText(subtitle, canvas.width / 2, 136);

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
  canvas.height = 148;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "rgba(255, 255, 255, 0.96)";
  ctx.fillRect(0, 0, 512, 148);
  ctx.strokeStyle = colorHex;
  ctx.lineWidth = 6;
  ctx.strokeRect(4, 4, 504, 140);

  ctx.fillStyle = "#141619";
  ctx.font = "700 29px Inter, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText(label, 256, 44);

  ctx.fillStyle = colorHex;
  ctx.font = "700 23px monospace";
  ctx.fillText(status, 256, 84);

  ctx.fillStyle = "#646a73";
  ctx.font = "600 20px monospace";
  ctx.fillText(metrics, 256, 122);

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
    scene.fog = new THREE.Fog(0xeeece6, 26, 52);

    const camera = new THREE.PerspectiveCamera(
      43,
      container.clientWidth / container.clientHeight,
      0.1,
      150
    );
    camera.position.set(0, 13.8, 20.8);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.target.set(0, 2.2, 0);
    controls.maxPolarAngle = Math.PI / 2.1;
    controls.minDistance = 8;
    controls.maxDistance = 35;
    controlsRef.current = controls;

    scene.add(new THREE.AmbientLight(0xffffff, 1.15));
    const keyLight = new THREE.DirectionalLight(0xfffbeb, 1.3);
    keyLight.position.set(12, 24, 15);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0xe0f2fe, 0.55);
    fillLight.position.set(-14, 12, -8);
    scene.add(fillLight);

    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(44, 34),
      new THREE.MeshStandardMaterial({ color: 0xf8f7f3, roughness: 0.9, metalness: 0.04 })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);

    const grid = new THREE.GridHelper(36, 36, 0xd8d5cc, 0xeae7df);
    grid.position.y = 0.01;
    scene.add(grid);

    // Architectural Gantry + Banner
    const gantryMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.45, roughness: 0.4 });
    const pillarL = new THREE.Mesh(new THREE.BoxGeometry(0.42, 7.6, 0.42), gantryMat);
    pillarL.position.set(-11.8, 3.8, -6.3);
    const pillarR = pillarL.clone();
    pillarR.position.x = 11.8;
    const beam = new THREE.Mesh(new THREE.BoxGeometry(24, 0.36, 0.46), gantryMat);
    beam.position.set(0, 7.5, -6.3);
    scene.add(pillarL, pillarR, beam);

    const bannerMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(16.8, 3.15),
      new THREE.MeshBasicMaterial({
        map: makeBannerTexture(
          "FACTORYSIGHT  •  HACK WITH HYDERABAD 4.0",
          "DEVNOVATE  ×  HINDSIGHT MEMORY ENGINE"
        ),
      })
    );
    bannerMesh.position.set(0, 5.75, -6.0);
    scene.add(bannerMesh);

    const lineConfigs: { id: AssemblyLineId; x: number; title: string }[] = [
      { id: "LINE_1", x: -7.2, title: "LINE 1 • MAIN" },
      { id: "LINE_2", x: 0, title: "LINE 2 • BACKUP A" },
      { id: "LINE_3", x: 7.2, title: "LINE 3 • BACKUP B" },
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

      const bed = new THREE.Mesh(
        new THREE.BoxGeometry(2.9, 0.78, 12.8),
        new THREE.MeshStandardMaterial({ color: 0x2a2f38, metalness: 0.35, roughness: 0.5 })
      );
      bed.position.y = 0.4;
      bed.castShadow = true;
      bed.receiveShadow = true;
      group.add(bed);

      const belt = new THREE.Mesh(
        new THREE.BoxGeometry(2.3, 0.1, 12.5),
        new THREE.MeshStandardMaterial({ color: 0x191c22, roughness: 0.85 })
      );
      belt.position.y = 0.84;
      group.add(belt);

      const stripMat = new THREE.MeshStandardMaterial({
        color: 0x0f766e,
        emissive: 0x0f766e,
        emissiveIntensity: 0.35,
      });
      const stripL = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.14, 12.6), stripMat);
      stripL.position.set(-1.45, 0.76, 0);
      const stripR = stripL.clone();
      stripR.position.x = 1.45;
      group.add(stripL, stripR);

      const arch = new THREE.Mesh(
        new THREE.BoxGeometry(3.3, 2.45, 2.0),
        new THREE.MeshStandardMaterial({ color: 0xe2e6ed, metalness: 0.3, roughness: 0.35 })
      );
      arch.position.set(0, 1.72, -0.8);
      arch.castShadow = true;
      group.add(arch);

      const spindleMat = new THREE.MeshStandardMaterial({
        color: 0x0f766e,
        emissive: 0x0f766e,
        emissiveIntensity: 0.25,
        metalness: 0.4,
      });
      const spindleMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.54, 0.54, 1.25, 24), spindleMat);
      spindleMesh.position.set(0, 1.82, -0.8);
      group.add(spindleMesh);

      const beaconMat = new THREE.MeshBasicMaterial({ color: 0x0f766e });
      const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.24, 16, 16), beaconMat);
      beacon.position.set(0, 3.18, -0.8);
      group.add(beacon);

      const armPivot = new THREE.Group();
      armPivot.position.set(2.0, 0.78, 2.2);
      const armBase = new THREE.Mesh(
        new THREE.CylinderGeometry(0.3, 0.38, 0.82, 16),
        new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.45 })
      );
      armBase.position.y = 0.41;
      const armBoom = new THREE.Mesh(
        new THREE.BoxGeometry(0.2, 1.6, 0.2),
        new THREE.MeshStandardMaterial({ color: 0xf8fafc, metalness: 0.2, roughness: 0.3 })
      );
      armBoom.position.set(-0.38, 1.32, 0);
      armBoom.rotation.z = 0.42;
      armPivot.add(armBase, armBoom);
      group.add(armPivot);

      const crates: THREE.Mesh[] = [];
      for (let i = 0; i < 5; i++) {
        const crate = new THREE.Mesh(
          new THREE.BoxGeometry(1.06, 0.64, 1.06),
          new THREE.MeshStandardMaterial({ color: 0xfafaf9, metalness: 0.12, roughness: 0.45 })
        );
        crate.position.set(0, 1.24, -5.0 + i * 2.5);
        crate.castShadow = true;
        group.add(crate);
        crates.push(crate);
      }

      const labelSprite = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: makeLineLabelTexture(cfg.title, "NOMINAL", "71.5C | 100%", "#0f766e"),
        })
      );
      labelSprite.position.set(0, 4.5, 0.2);
      labelSprite.scale.set(4.9, 1.48, 1);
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

    // Overhead AI Core (Hindsight + Executor + Reflector) with subtle orbit ring
    const aiGroup = new THREE.Group();
    aiGroup.position.set(0, 9.0, 0.2);
    scene.add(aiGroup);

    const hindsightCore = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.92, 0),
      new THREE.MeshStandardMaterial({ color: 0x2563eb, metalness: 0.35, roughness: 0.25 })
    );
    const orbitRing = new THREE.Mesh(
      new THREE.TorusGeometry(1.65, 0.035, 12, 48),
      new THREE.MeshBasicMaterial({ color: 0x94a3b8 })
    );
    orbitRing.rotation.x = Math.PI / 2.6;
    const executorNode = new THREE.Mesh(
      new THREE.SphereGeometry(0.46, 20, 20),
      new THREE.MeshStandardMaterial({ color: 0x141619, metalness: 0.4, roughness: 0.25 })
    );
    executorNode.position.set(-2.8, -0.25, 0.4);
    const reflectorNode = new THREE.Mesh(
      new THREE.SphereGeometry(0.46, 20, 20),
      new THREE.MeshStandardMaterial({ color: 0x0f766e, metalness: 0.4, roughness: 0.25 })
    );
    reflectorNode.position.set(2.8, -0.25, 0.4);
    aiGroup.add(hindsightCore, orbitRing, executorNode, reflectorNode);

    const beamMat = new THREE.LineBasicMaterial({ color: 0x94a3b8, transparent: true, opacity: 0.4 });
    [
      [new THREE.Vector3(-2.8, 8.75, 0.6), new THREE.Vector3(-7.2, 3.3, 0)],
      [new THREE.Vector3(0, 8.75, 0.6), new THREE.Vector3(0, 3.3, 0)],
      [new THREE.Vector3(2.8, 8.75, 0.6), new THREE.Vector3(7.2, 3.3, 0)],
    ].forEach(([a, b]) => {
      scene.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([a, b]), beamMat));
    });

    const transferParticles: THREE.Mesh[] = [];
    for (let i = 0; i < 10; i++) {
      const p = new THREE.Mesh(
        new THREE.SphereGeometry(0.19, 10, 10),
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
      orbitRing.rotation.z += dt * 0.4;
      executorNode.position.y = -0.25 + Math.sin(elapsed * 2) * 0.16;
      reflectorNode.position.y = -0.25 + Math.cos(elapsed * 2) * 0.16;

      const redistributing =
        snap.lines.LINE_2?.status === "LOAD_BOOSTED" ||
        snap.lines.LINE_3?.status === "LOAD_BOOSTED";

      transferParticles.forEach((p, idx) => {
        p.visible = redistributing;
        if (!redistributing) return;
        const t = (elapsed * 0.8 + idx / transferParticles.length) % 1;
        const targetX = idx % 2 === 0 ? 0 : 7.2;
        p.position.x = THREE.MathUtils.lerp(-7.2, targetX, t);
        p.position.y = 1.6 + Math.sin(t * Math.PI) * 3.4;
        p.position.z = 2.2 - t * 1.4;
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
            crate.position.z += dt * 2.8 * speedFactor;
            if (crate.position.z > 6.0) crate.position.z = -6.0;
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
            `${rig.id.replace("_", " ")} • ${line.throughput_uph.toFixed(0)} units/hr`,
            line.status.replace("_", " "),
            `${tStr} | ${line.telemetry.speed_pct.toFixed(0)}% speed`,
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
      cam.position.set(0, 13.8, 20.8);
      ctrl.target.set(0, 2.2, 0);
    } else if (preset === "line1") {
      cam.position.set(-12, 6.8, 10.8);
      ctrl.target.set(-7.2, 1.8, 0);
    } else {
      cam.position.set(0, 11.6, 12);
      ctrl.target.set(0, 8.2, 0);
    }
    ctrl.update();
  };

  return (
    <div style={{ position: "relative", width: "100%", height: "476px", borderRadius: "10px", overflow: "hidden", border: "1px solid #e3e0d7", background: "#eeece6" }}>
      <div ref={mountRef} style={{ width: "100%", height: "100%" }} />

      <div style={{ position: "absolute", top: 10, left: 10, display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
        <button className="btn" style={{ padding: "4px 9px", fontSize: 11, background: camPreset === "overview" ? "#141619" : "#ffffff", color: camPreset === "overview" ? "#ffffff" : "#141619" }} onClick={() => switchCamera("overview")}>
          Overview
        </button>
        <button className="btn" style={{ padding: "4px 9px", fontSize: 11, background: camPreset === "line1" ? "#141619" : "#ffffff", color: camPreset === "line1" ? "#ffffff" : "#141619" }} onClick={() => switchCamera("line1")}>
          Line 1 Focus
        </button>
        <button className="btn" style={{ padding: "4px 9px", fontSize: 11, background: camPreset === "agents" ? "#141619" : "#ffffff", color: camPreset === "agents" ? "#ffffff" : "#141619" }} onClick={() => switchCamera("agents")}>
          AI Core
        </button>
      </div>

      <div style={{ position: "absolute", top: 10, right: 10, display: "flex", gap: 6, alignItems: "center" }}>
        <span className="badge badge-nominal">
          {factoryState.total_throughput_uph} / {factoryState.target_total_uph} units/hr
        </span>
        <span className="badge badge-neutral">
          Scrap {factoryState.total_scrap_rate_pct}%
        </span>
      </div>

      <div style={{ position: "absolute", bottom: 10, left: 10, right: 10, display: "flex", flexWrap: "wrap", justifyContent: "space-between", gap: 6, pointerEvents: "none" }}>
        <div className="pill-row">
          <span className="badge badge-nominal">● Nominal</span>
          <span className="badge badge-warn">● Warning / Derated</span>
          <span className="badge badge-crit">● Critical</span>
          <span className="badge badge-blue">● Redistributed</span>
        </div>
        {activeAgentStep && <span className="badge badge-blue">{activeAgentStep}</span>}
      </div>
    </div>
  );
};
