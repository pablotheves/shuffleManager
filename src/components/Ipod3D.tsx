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
  ctx.arc(cx, cy, 112, 0, Math.PI * 2, true);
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

function createAppleLogoTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  ctx.save();
  ctx.translate(size / 2, size / 2 + 8);
  ctx.scale(2.4, 2.4);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';

  // Minimalist Apple silhouette
  ctx.beginPath();
  ctx.moveTo(0, -14);
  ctx.bezierCurveTo(6, -18, 16, -16, 20, -9);
  ctx.bezierCurveTo(13, -4, 14, 7, 22, 11);
  ctx.bezierCurveTo(19, 19, 14, 26, 8, 26);
  ctx.bezierCurveTo(4, 26, 2, 23, -1, 23);
  ctx.bezierCurveTo(-4, 23, -6, 26, -10, 26);
  ctx.bezierCurveTo(-16, 26, -22, 17, -22, 4);
  ctx.bezierCurveTo(-22, -10, -13, -17, -5, -17);
  ctx.bezierCurveTo(-2, -17, 0, -15, 0, -14);
  ctx.fill();

  // Leaf
  ctx.beginPath();
  ctx.moveTo(0, -17);
  ctx.bezierCurveTo(0, -24, 6, -29, 12, -29);
  ctx.bezierCurveTo(12, -22, 6, -17, 0, -17);
  ctx.fill();

  ctx.restore();
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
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
  isPlayingRef.current = isPlaying;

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

    // 1. Main body: 4th Gen Shuffle is slightly wider than tall (31.6mm x 29.0mm)
    const bodyW = 2.36;
    const bodyH = 2.16;
    const bodyShape = createRoundedRectShape(bodyW, bodyH, 0.14);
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

    // 2. Front Click Wheel disc with CanvasTexture (+, -, |<<, >>|)
    const wheelTex = createWheelTexture(colorOption.wheelRingHex, colorOption.iconColor);
    const wheelMat = new THREE.MeshStandardMaterial({
      map: wheelTex,
      transparent: true,
      roughness: 0.35,
      metalness: 0.08,
    });
    wheelMatRef.current = wheelMat;

    const wheelDisc = new THREE.Mesh(new THREE.CircleGeometry(0.84, 64), wheelMat);
    wheelDisc.position.set(0, 0, 0.148);
    ipodGroup.add(wheelDisc);

    // 3. Center Play/Pause Button (same anodized body color + Play/Pause icon)
    const centerTex = createCenterPlayTexture(
      colorOption.hex,
      colorOption.wheelRingHex === '#ffffff' || colorOption.wheelRingHex === '#f8fafc'
        ? '#ffffff'
        : colorOption.iconColor
    );
    const centerMat = new THREE.MeshStandardMaterial({
      map: centerTex,
      metalness: colorOption.metalness,
      roughness: colorOption.roughness,
    });
    centerMatRef.current = centerMat;

    const centerBtn = new THREE.Mesh(new THREE.CircleGeometry(0.37, 48), centerMat);
    centerBtn.position.set(0, 0, 0.151);
    ipodGroup.add(centerBtn);

    // 4. Back Clip (same anodized color as body!) + Side Hinge + Apple Logo
    const clipShape = createRoundedRectShape(2.05, 1.98, 0.14);
    const clipGeo = new THREE.ExtrudeGeometry(clipShape, {
      depth: 0.07,
      bevelEnabled: true,
      bevelSegments: 4,
      steps: 1,
      bevelSize: 0.025,
      bevelThickness: 0.025,
    });
    clipGeo.center();
    const clipMesh = new THREE.Mesh(clipGeo, bodyMat);
    clipMesh.position.set(-0.08, 0, -0.26);
    clipMesh.rotation.y = -0.04; // Slight realistic clip angle
    ipodGroup.add(clipMesh);

    // Side Hinge connecting body and clip on the right side
    const hingeGeo = new THREE.CylinderGeometry(0.16, 0.16, 1.98, 24);
    const hingeMesh = new THREE.Mesh(hingeGeo, bodyMat);
    hingeMesh.position.set(1.02, 0, -0.14);
    ipodGroup.add(hingeMesh);

    // Apple logo on back of clip
    const appleTex = createAppleLogoTexture();
    const appleMat = new THREE.MeshBasicMaterial({
      map: appleTex,
      transparent: true,
    });
    const applePlane = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 0.95), appleMat);
    applePlane.position.set(-0.08, 0.02, -0.322);
    applePlane.rotation.y = Math.PI - 0.04;
    ipodGroup.add(applePlane);

    // 5. Top Controls (3.5mm jack, VoiceOver button, 3-position Shuffle switch, LED)
    const chromeMat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      metalness: 0.9,
      roughness: 0.15,
    });
    const darkMat = new THREE.MeshStandardMaterial({
      color: 0x090b0e,
      roughness: 0.7,
    });

    const jackRing = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.03, 24), chromeMat);
    jackRing.position.set(-0.72, 1.11, 0);
    ipodGroup.add(jackRing);

    const jackHole = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.036, 24), darkMat);
    jackHole.position.set(-0.72, 1.11, 0);
    ipodGroup.add(jackHole);

    const voBtn = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.04, 20), chromeMat);
    voBtn.position.set(-0.22, 1.11, 0);
    ipodGroup.add(voBtn);

    const switchSlider = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.05, 0.1), chromeMat);
    switchSlider.position.set(0.45, 1.12, 0);
    ipodGroup.add(switchSlider);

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
    let targetRotY = -0.35;
    let targetRotX = 0.12;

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

    const animate = () => {
      animId = requestAnimationFrame(animate);
      const t = clock.getElapsedTime();

      if (!isDragging) {
        const speed = isPlayingRef.current ? 0.5 : 0.2;
        targetRotY += 0.004 * speed;
      }

      ipodGroup.rotation.y += (targetRotY - ipodGroup.rotation.y) * 0.08;
      ipodGroup.rotation.x += (targetRotX - ipodGroup.rotation.x) * 0.08;
      ipodGroup.position.y = Math.sin(t * 1.6) * 0.05;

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
        opt.wheelRingHex === '#f8fafc' ? '#ffffff' : opt.iconColor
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
