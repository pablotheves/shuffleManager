import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { IPOD_COLORS, IpodColorId } from '../types';

interface Ipod3DProps {
  colorId: IpodColorId;
  isPlaying?: boolean;
  connected?: boolean;
  size?: 'sm' | 'md' | 'lg';
}

function createRoundedRectShape(width: number, height: number, radius: number): THREE.Shape {
  const shape = new THREE.Shape();
  const x = -width / 2;
  const y = -height / 2;
  shape.moveTo(x + radius, y);
  shape.lineTo(x + width - radius, y);
  shape.quadraticCurveTo(x + width, y, x + width, y + radius);
  shape.lineTo(x + width, y + height - radius);
  shape.quadraticCurveTo(x + width, y + height, x + width - radius, y + height);
  shape.lineTo(x + radius, y + height);
  shape.quadraticCurveTo(x, y + height, x, y + height - radius);
  shape.lineTo(x, y + radius);
  shape.quadraticCurveTo(x, y, x + radius, y);
  return shape;
}

function createWheelTexture(ringHex: string, iconHex: string): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.clearRect(0, 0, size, size);
  const cx = size / 2;
  const cy = size / 2;

  // Outer ring
  ctx.beginPath();
  ctx.arc(cx, cy, 248, 0, Math.PI * 2);
  ctx.arc(cx, cy, 145, 0, Math.PI * 2, true);
  ctx.fillStyle = ringHex;
  ctx.fill();

  // Subtle inner shadow border
  ctx.beginPath();
  ctx.arc(cx, cy, 247, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(0,0,0,0.12)';
  ctx.lineWidth = 3;
  ctx.stroke();

  ctx.fillStyle = iconHex;
  ctx.strokeStyle = iconHex;

  // + (Top)
  ctx.fillRect(cx - 14, 58 - 3, 28, 6);
  ctx.fillRect(cx - 3, 58 - 14, 6, 28);

  // - (Bottom)
  ctx.fillRect(cx - 14, size - 58 - 3, 28, 6);

  // |<< (Left)
  const lx = 58;
  const ly = cy;
  ctx.fillRect(lx - 18, ly - 10, 4, 20);
  // Triangle 1
  ctx.beginPath();
  ctx.moveTo(lx - 14, ly);
  ctx.lineTo(lx, ly - 10);
  ctx.lineTo(lx, ly + 10);
  ctx.closePath();
  ctx.fill();
  // Triangle 2
  ctx.beginPath();
  ctx.moveTo(lx, ly);
  ctx.lineTo(lx + 14, ly - 10);
  ctx.lineTo(lx + 14, ly + 10);
  ctx.closePath();
  ctx.fill();

  // >>| (Right)
  const rx = size - 58;
  const ry = cy;
  ctx.fillRect(rx + 14, ry - 10, 4, 20);
  // Triangle 1
  ctx.beginPath();
  ctx.moveTo(rx - 14, ry - 10);
  ctx.lineTo(rx, ry);
  ctx.lineTo(rx - 14, ry + 10);
  ctx.closePath();
  ctx.fill();
  // Triangle 2
  ctx.beginPath();
  ctx.moveTo(rx, ry - 10);
  ctx.lineTo(rx + 14, ry);
  ctx.lineTo(rx, ry + 10);
  ctx.closePath();
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createCenterPlayTexture(bgHex: string, iconHex: string): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = bgHex;
  ctx.fillRect(0, 0, size, size);

  const cx = size / 2;
  const cy = size / 2;
  ctx.fillStyle = iconHex;

  // Play triangle
  ctx.beginPath();
  ctx.moveTo(cx - 28, cy - 16);
  ctx.lineTo(cx - 2, cy);
  ctx.lineTo(cx - 28, cy + 16);
  ctx.closePath();
  ctx.fill();

  // Pause bars
  ctx.fillRect(cx + 8, cy - 15, 7, 30);
  ctx.fillRect(cx + 21, cy - 15, 7, 30);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export const Ipod3D: React.FC<Ipod3DProps> = ({
  colorId,
  isPlaying = false,
  connected = false,
  size = 'md',
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const bodyMatRef = useRef<THREE.MeshStandardMaterial | null>(null);
  const wheelMatRef = useRef<THREE.MeshStandardMaterial | null>(null);
  const centerMatRef = useRef<THREE.MeshStandardMaterial | null>(null);
  const ledMatRef = useRef<THREE.MeshStandardMaterial | null>(null);
  const isPlayingRef = useRef(isPlaying);
  const connectedRef = useRef(connected);
  isPlayingRef.current = isPlaying;
  connectedRef.current = connected;

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const width = container.clientWidth || 240;
    const height = container.clientHeight || 240;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(30, width / height, 0.1, 100);
    camera.position.set(0, 0.12, 6.4);

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    container.appendChild(renderer.domElement);

    // Studio Lighting
    const ambient = new THREE.AmbientLight(0xffffff, 0.9);
    scene.add(ambient);

    const keyLight = new THREE.DirectionalLight(0xffffff, 1.9);
    keyLight.position.set(4, 5, 6);
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0xcbd5e1, 0.9);
    fillLight.position.set(-5, -2, 4);
    scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight(0x38bdf8, 0.65);
    rimLight.position.set(0, 4, -5);
    scene.add(rimLight);

    const ipodGroup = new THREE.Group();
    scene.add(ipodGroup);

    const colorOption = IPOD_COLORS.find((c) => c.id === colorId) || IPOD_COLORS[6];

    const bodyMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(colorOption.hex),
      metalness: colorOption.metalness,
      roughness: colorOption.roughness,
    });
    bodyMatRef.current = bodyMat;

    // Front shell follows the compact, nearly square shape in the reference image.
    const bodyW = 2.36;
    const bodyH = 2.16;
    const bodyShape = createRoundedRectShape(bodyW, bodyH, 0.08);
    const bodyGeo = new THREE.ExtrudeGeometry(bodyShape, {
      depth: 0.22,
      bevelEnabled: true,
      bevelSegments: 5,
      steps: 1,
      bevelSize: 0.035,
      bevelThickness: 0.035,
    });
    bodyGeo.center();
    const bodyMesh = new THREE.Mesh(bodyGeo, bodyMat);
    ipodGroup.add(bodyMesh);

    // Front click wheel with the large center button and controls from the reference.
    const wheelTex = createWheelTexture(colorOption.wheelRingHex, colorOption.iconColor);
    const wheelMat = new THREE.MeshStandardMaterial({
      map: wheelTex,
      transparent: true,
      roughness: 0.35,
      metalness: 0.08,
    });
    wheelMatRef.current = wheelMat;

    const wheelDisc = new THREE.Mesh(new THREE.CircleGeometry(0.93, 64), wheelMat);
    wheelDisc.position.set(0, 0, 0.148);
    ipodGroup.add(wheelDisc);

    // Center Play/Pause button in the shell color.
    const centerTex = createCenterPlayTexture(
      colorOption.hex,
      colorOption.iconColor
    );
    const centerMat = new THREE.MeshStandardMaterial({
      map: centerTex,
      metalness: colorOption.metalness,
      roughness: colorOption.roughness,
    });
    centerMatRef.current = centerMat;

    const centerBtn = new THREE.Mesh(new THREE.CircleGeometry(0.54, 48), centerMat);
    centerBtn.position.set(0, 0, 0.151);
    ipodGroup.add(centerBtn);

    // Small chrome controls visible along the top edge of the reference device.
    const chromeMat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      metalness: 0.9,
      roughness: 0.15,
    });
    for (const x of [-0.38, 0.38]) {
      const topControl = new THREE.Mesh(
        new THREE.CylinderGeometry(0.055, 0.055, 0.11, 20),
        chromeMat
      );
      topControl.position.set(x, 1.08, 0);
      ipodGroup.add(topControl);
    }

    const ledMat = new THREE.MeshStandardMaterial({
      color: connected ? 0x10b981 : 0x475569,
      emissive: new THREE.Color(connected ? 0x10b981 : 0x000000),
      emissiveIntensity: connected ? 1.5 : 0,
    });
    ledMatRef.current = ledMat;
    const led = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.03, 12), ledMat);
    led.position.set(0.08, 1.11, 0.04);
    ipodGroup.add(led);

    // Interactive Pointer Drag Rotation
    let isDragging = false;
    let prevX = 0;
    let prevY = 0;
    let targetRotY = -0.08;
    let targetRotX = 0.03;

    const onPointerDown = (e: PointerEvent) => {
      isDragging = true;
      prevX = e.clientX;
      prevY = e.clientY;
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!isDragging) return;
      const dx = e.clientX - prevX;
      const dy = e.clientY - prevY;
      prevX = e.clientX;
      prevY = e.clientY;
      targetRotY += dx * 0.012;
      targetRotX = Math.max(-0.85, Math.min(0.85, targetRotX + dy * 0.012));
    };

    const onPointerUp = () => {
      isDragging = false;
    };

    const dom = renderer.domElement;
    dom.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);

    let animId = 0;
    const clock = new THREE.Clock();
    let wasConnected = connected;
    let connectionAnimationStart = connected ? 0 : -Infinity;

    const animate = () => {
      animId = requestAnimationFrame(animate);
      const t = clock.getElapsedTime();
      if (connectedRef.current && !wasConnected) {
        connectionAnimationStart = t;
      }
      wasConnected = connectedRef.current;
      const connectionProgress = Math.min((t - connectionAnimationStart) / 0.85, 1);
      const connectionBounce = Math.sin(Math.PI * connectionProgress);

      if (!isDragging) {
        const speed = isPlayingRef.current ? 0.5 : 0.2;
        targetRotY += 0.004 * speed;
      }

      ipodGroup.rotation.y += (targetRotY - ipodGroup.rotation.y) * 0.08;
      ipodGroup.rotation.x += (targetRotX - ipodGroup.rotation.x) * 0.08;
      ipodGroup.rotation.z = Math.sin(connectionProgress * Math.PI * 2) * 0.025 * connectionBounce;
      ipodGroup.scale.setScalar(1 + connectionBounce * 0.1);
      ipodGroup.position.y = Math.sin(t * 1.6) * 0.05 + connectionBounce * 0.18;

      renderer.render(scene, camera);
    };
    animate();

    const handleResize = () => {
      if (!container) return;
      const w = container.clientWidth;
      const h = container.clientHeight;
      if (w > 0 && h > 0) {
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
      }
    };
    const resizeObs = new ResizeObserver(handleResize);
    resizeObs.observe(container);

    return () => {
      cancelAnimationFrame(animId);
      resizeObs.disconnect();
      dom.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      renderer.dispose();
      if (dom.parentNode === container) {
        container.removeChild(dom);
      }
    };
  }, []);

  // Update body, wheel & center button textures reactively on color change
  useEffect(() => {
    const opt = IPOD_COLORS.find((c) => c.id === colorId) || IPOD_COLORS[6];
    if (bodyMatRef.current) {
      bodyMatRef.current.color.set(opt.hex);
      bodyMatRef.current.metalness = opt.metalness;
      bodyMatRef.current.roughness = opt.roughness;
    }
    if (wheelMatRef.current) {
      const oldMap = wheelMatRef.current.map;
      wheelMatRef.current.map = createWheelTexture(opt.wheelRingHex, opt.iconColor);
      wheelMatRef.current.needsUpdate = true;
      oldMap?.dispose();
    }
    if (centerMatRef.current) {
      const oldMap = centerMatRef.current.map;
      centerMatRef.current.map = createCenterPlayTexture(
        opt.hex,
        opt.iconColor
      );
      centerMatRef.current.metalness = opt.metalness;
      centerMatRef.current.roughness = opt.roughness;
      centerMatRef.current.needsUpdate = true;
      oldMap?.dispose();
    }
  }, [colorId]);

  useEffect(() => {
    if (ledMatRef.current) {
      ledMatRef.current.color.setHex(connected ? 0x10b981 : 0x475569);
      ledMatRef.current.emissive.setHex(connected ? 0x10b981 : 0x000000);
      ledMatRef.current.emissiveIntensity = connected ? 1.5 : 0;
    }
  }, [connected]);

  const heightClass = size === 'sm' ? 'h-44' : size === 'lg' ? 'h-72' : 'h-56';

  return (
    <div
      ref={containerRef}
      title="Arraste para girar o iPod Shuffle 3D"
      className={`w-full ${heightClass} cursor-grab active:cursor-grabbing relative`}
    />
  );
};
