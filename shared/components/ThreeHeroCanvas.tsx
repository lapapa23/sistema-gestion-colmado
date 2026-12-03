import { useEffect, useRef } from 'react';
import type * as THREE from 'three';

interface ThreeHeroCanvasProps {
  className?: string;
  intensity?: number;
}

function isMotionReduced(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia('(prefers-reduced-motion: reduce)').matches ||
    document.documentElement.dataset.motion === 'reduced'
  );
}

export function ThreeHeroCanvas({ className = 'three-hero-canvas', intensity = 1 }: ThreeHeroCanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let disposed = false;
    let cleanupScene: (() => void) | undefined;

    void import('three').then((THREE) => {
      if (disposed) return;

      const initWidth = Math.max(container.clientWidth, 1);
      const initHeight = Math.max(container.clientHeight, 1);

      const scene = new THREE.Scene();

      const camera = new THREE.PerspectiveCamera(45, initWidth / initHeight, 0.1, 100);
      camera.position.set(0, 0, 7.5);

      let renderer: THREE.WebGLRenderer;
      try {
        renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'high-performance' });
      } catch {
        return;
      }

      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      renderer.setSize(initWidth, initHeight);
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.1;
      container.appendChild(renderer.domElement);

      const group = new THREE.Group();
      scene.add(group);

      const ambientLight = new THREE.AmbientLight(0xffffff, 0.7 * intensity);
      scene.add(ambientLight);

      const mainLight = new THREE.DirectionalLight(0x66e8b2, 2.5 * intensity);
      mainLight.position.set(5, 6, 6);
      scene.add(mainLight);

      const warmLight = new THREE.PointLight(0xf59e0b, 3.5 * intensity, 15);
      warmLight.position.set(-4, -2, 3);
      scene.add(warmLight);

      const rimLight = new THREE.PointLight(0x38bdf8, 2.0 * intensity, 15);
      rimLight.position.set(2, -4, -2);
      scene.add(rimLight);

      const coinGroup = new THREE.Group();
      group.add(coinGroup);

      const coinGeo = new THREE.CylinderGeometry(1.5, 1.5, 0.22, 64);
      const goldMat = new THREE.MeshStandardMaterial({
        color: 0xd97706,
        metalness: 0.88,
        roughness: 0.22,
      });
      const coinMesh = new THREE.Mesh(coinGeo, goldMat);
      coinMesh.rotation.x = Math.PI / 2.3;
      coinMesh.rotation.z = Math.PI / 6;
      coinGroup.add(coinMesh);

      const rimGeo = new THREE.TorusGeometry(1.52, 0.09, 24, 64);
      const rimMat = new THREE.MeshStandardMaterial({
        color: 0xf59e0b,
        metalness: 0.95,
        roughness: 0.15,
      });
      const rimMesh = new THREE.Mesh(rimGeo, rimMat);
      rimMesh.rotation.x = Math.PI / 2.3;
      rimMesh.rotation.z = Math.PI / 6;
      coinGroup.add(rimMesh);

      const innerGeo = new THREE.CylinderGeometry(1.22, 1.22, 0.24, 48);
      const emeraldMat = new THREE.MeshStandardMaterial({
        color: 0x065f46,
        metalness: 0.6,
        roughness: 0.25,
      });
      const innerMesh = new THREE.Mesh(innerGeo, emeraldMat);
      innerMesh.rotation.x = Math.PI / 2.3;
      innerMesh.rotation.z = Math.PI / 6;
      coinGroup.add(innerMesh);

      const floatingItems: Array<{
        mesh: THREE.Mesh;
        baseX: number;
        baseY: number;
        baseZ: number;
        speed: number;
        rotSpeedX: number;
        rotSpeedY: number;
      }> = [];

      const boxGeo = new THREE.BoxGeometry(0.55, 0.55, 0.55);
      const jadeMat = new THREE.MeshStandardMaterial({
        color: 0x10b981,
        metalness: 0.5,
        roughness: 0.3,
      });

      const boxPositions = [
        { x: -2.8, y: 1.6, z: 0.5, rotX: 0.01, rotY: 0.015 },
        { x: 2.6, y: -1.4, z: 0.8, rotX: 0.012, rotY: 0.008 },
        { x: 2.9, y: 1.8, z: -0.5, rotX: 0.008, rotY: 0.012 },
        { x: -2.5, y: -1.8, z: -0.2, rotX: 0.015, rotY: 0.01 },
      ];

      boxPositions.forEach((pos, idx) => {
        const mesh = new THREE.Mesh(boxGeo, idx % 2 === 0 ? jadeMat : goldMat);
        mesh.position.set(pos.x, pos.y, pos.z);
        group.add(mesh);
        floatingItems.push({
          mesh,
          baseX: pos.x,
          baseY: pos.y,
          baseZ: pos.z,
          speed: 0.8 + idx * 0.3,
          rotSpeedX: pos.rotX,
          rotSpeedY: pos.rotY,
        });
      });

      const sphereGeo = new THREE.SphereGeometry(0.28, 32, 32);
      const sphereMat = new THREE.MeshStandardMaterial({
        color: 0x34d399,
        metalness: 0.7,
        roughness: 0.2,
      });

      const spherePositions = [
        { x: -1.6, y: 2.4, z: 0.2 },
        { x: 1.7, y: 2.2, z: 0.4 },
        { x: -1.9, y: -2.3, z: 0.6 },
        { x: 1.5, y: -2.5, z: -0.4 },
      ];

      spherePositions.forEach((pos, idx) => {
        const mesh = new THREE.Mesh(sphereGeo, sphereMat);
        mesh.position.set(pos.x, pos.y, pos.z);
        group.add(mesh);
        floatingItems.push({
          mesh,
          baseX: pos.x,
          baseY: pos.y,
          baseZ: pos.z,
          speed: 1.1 + idx * 0.25,
          rotSpeedX: 0.01,
          rotSpeedY: 0.01,
        });
      });

      const particleCount = 45;
      const particleGeo = new THREE.BufferGeometry();
      const positions = new Float32Array(particleCount * 3);
      for (let i = 0; i < particleCount * 3; i += 3) {
        positions[i] = (Math.random() - 0.5) * 10;
        positions[i + 1] = (Math.random() - 0.5) * 8;
        positions[i + 2] = (Math.random() - 0.5) * 5;
      }
      particleGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      const particleMat = new THREE.PointsMaterial({
        color: 0x6ee7b7,
        size: 0.065,
        transparent: true,
        opacity: 0.65,
      });
      const particles = new THREE.Points(particleGeo, particleMat);
      scene.add(particles);

      let targetRotationX = 0;
      let targetRotationY = 0;

      const handlePointerMove = (e: MouseEvent) => {
        if (isMotionReduced()) return;
        const rect = container.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return;
        const x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        const y = -(((e.clientY - rect.top) / rect.height) * 2 - 1);
        targetRotationY = x * 0.45;
        targetRotationX = -y * 0.35;
      };

      window.addEventListener('pointermove', handlePointerMove, { passive: true });

      const handleResize = () => {
        const width = container.clientWidth;
        const height = container.clientHeight;
        if (width <= 0 || height <= 0) return;
        camera.aspect = width / height;
        camera.updateProjectionMatrix();
        renderer.setSize(width, height);
      };

      const resizeObserver = new ResizeObserver(handleResize);
      resizeObserver.observe(container);

      let animId = 0;
      const startTime = performance.now();

      const animate = () => {
        animId = requestAnimationFrame(animate);
        const elapsedTime = (performance.now() - startTime) / 1000;

        if (!isMotionReduced()) {
          coinGroup.rotation.y = elapsedTime * 0.45;
          coinGroup.rotation.x = Math.sin(elapsedTime * 0.6) * 0.15 + 0.1;

          floatingItems.forEach((item, idx) => {
            const t = elapsedTime * item.speed + idx;
            item.mesh.position.y = item.baseY + Math.sin(t) * 0.22;
            item.mesh.position.x = item.baseX + Math.cos(t * 0.8) * 0.1;
            item.mesh.rotation.x += item.rotSpeedX;
            item.mesh.rotation.y += item.rotSpeedY;
          });

          particles.rotation.y = elapsedTime * 0.03;

          group.rotation.y += (targetRotationY - group.rotation.y) * 0.05;
          group.rotation.x += (targetRotationX - group.rotation.x) * 0.05;
        }

        renderer.render(scene, camera);
      };

      animate();

      cleanupScene = () => {
        cancelAnimationFrame(animId);
        window.removeEventListener('pointermove', handlePointerMove);
        resizeObserver.disconnect();

        coinGeo.dispose();
        rimGeo.dispose();
        innerGeo.dispose();
        boxGeo.dispose();
        sphereGeo.dispose();
        particleGeo.dispose();

        goldMat.dispose();
        rimMat.dispose();
        emeraldMat.dispose();
        jadeMat.dispose();
        sphereMat.dispose();
        particleMat.dispose();

        renderer.dispose();
        if (container.contains(renderer.domElement)) {
          container.removeChild(renderer.domElement);
        }
      };
    });

    return () => {
      disposed = true;
      cleanupScene?.();
    };
  }, [intensity]);

  return (
    <div
      ref={containerRef}
      className={className}
      style={{
        position: 'absolute',
        inset: 0,
        pointerEvents: 'none',
        zIndex: 0,
        overflow: 'hidden',
      }}
      aria-hidden="true"
    />
  );
}
