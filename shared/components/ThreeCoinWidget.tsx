import { useEffect, useRef, useState } from 'react';

interface ThreeCoinWidgetProps {
  size?: number;
  className?: string;
  onClick?: () => void;
}

function isMotionReduced(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia('(prefers-reduced-motion: reduce)').matches ||
    document.documentElement.dataset.motion === 'reduced'
  );
}

export function ThreeCoinWidget({ size = 110, className = 'coin-canvas-wrap', onClick }: ThreeCoinWidgetProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [hovered, setHovered] = useState(false);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const safeSize = Math.max(size, 1);
    let disposed = false;
    let cleanupScene: (() => void) | undefined;

    void import('three').then((THREE) => {
      if (disposed) return;

      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 50);
      camera.position.set(0, 0, 4.2);

      let renderer: import('three').WebGLRenderer;
      try {
        renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
      } catch {
        return;
      }

      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      renderer.setSize(safeSize, safeSize);
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.2;
      container.appendChild(renderer.domElement);

      const ambientLight = new THREE.AmbientLight(0xffffff, 0.9);
      scene.add(ambientLight);

      const dirLight = new THREE.DirectionalLight(0xfef08a, 3.2);
      dirLight.position.set(3, 4, 4);
      scene.add(dirLight);

      const rimLight = new THREE.PointLight(0x34d399, 2.5, 10);
      rimLight.position.set(-3, -2, 2);
      scene.add(rimLight);

      const coinGroup = new THREE.Group();
      scene.add(coinGroup);

      const coinGeo = new THREE.CylinderGeometry(1.0, 1.0, 0.18, 48);
      const goldMat = new THREE.MeshStandardMaterial({
        color: 0xd97706,
        metalness: 0.9,
        roughness: 0.18,
      });
      const coinMesh = new THREE.Mesh(coinGeo, goldMat);
      coinMesh.rotation.x = Math.PI / 2;
      coinGroup.add(coinMesh);

      const rimGeo = new THREE.TorusGeometry(1.02, 0.07, 16, 48);
      const rimMat = new THREE.MeshStandardMaterial({
        color: 0xf59e0b,
        metalness: 0.95,
        roughness: 0.12,
      });
      const rimMesh = new THREE.Mesh(rimGeo, rimMat);
      rimMesh.rotation.x = Math.PI / 2;
      coinGroup.add(rimMesh);

      const coreGeo = new THREE.CylinderGeometry(0.72, 0.72, 0.2, 36);
      const coreMat = new THREE.MeshStandardMaterial({
        color: 0x059669,
        metalness: 0.65,
        roughness: 0.22,
      });
      const coreMesh = new THREE.Mesh(coreGeo, coreMat);
      coreMesh.rotation.x = Math.PI / 2;
      coinGroup.add(coreMesh);

      let targetRotY = 0;
      let targetRotX = 0;
      let spinVelocity = 0.8;

      const handlePointerMove = (e: MouseEvent) => {
        if (isMotionReduced()) return;
        const rect = container.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return;
        const x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        const y = -(((e.clientY - rect.top) / rect.height) * 2 - 1);
        targetRotY = x * 0.6;
        targetRotX = -y * 0.4;
      };

      const handlePointerEnter = () => {
        setHovered(true);
        spinVelocity = 3.2;
      };

      const handlePointerLeave = () => {
        setHovered(false);
        targetRotX = 0;
        targetRotY = 0;
      };

      container.addEventListener('pointermove', handlePointerMove);
      container.addEventListener('pointerenter', handlePointerEnter);
      container.addEventListener('pointerleave', handlePointerLeave);

      let animId = 0;
      let lastTime = performance.now();

      const animate = () => {
        animId = requestAnimationFrame(animate);
        const currentTime = performance.now();
        const delta = Math.min((currentTime - lastTime) / 1000, 0.1);
        lastTime = currentTime;

        if (!isMotionReduced()) {
          spinVelocity += (0.8 - spinVelocity) * 0.04;
          coinGroup.rotation.y += spinVelocity * delta;

          coinGroup.rotation.x += (targetRotX - coinGroup.rotation.x) * 0.1;
          coinGroup.rotation.z += (targetRotY * 0.3 - coinGroup.rotation.z) * 0.1;
        }

        renderer.render(scene, camera);
      };

      animate();

      cleanupScene = () => {
        cancelAnimationFrame(animId);
        container.removeEventListener('pointermove', handlePointerMove);
        container.removeEventListener('pointerenter', handlePointerEnter);
        container.removeEventListener('pointerleave', handlePointerLeave);

        coinGeo.dispose();
        rimGeo.dispose();
        coreGeo.dispose();
        goldMat.dispose();
        rimMat.dispose();
        coreMat.dispose();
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
  }, [size]);

  return (
    <div
      ref={containerRef}
      className={className}
      style={{
        width: size,
        height: size,
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        cursor: onClick ? 'pointer' : 'default',
        transform: hovered ? 'scale(1.06)' : 'scale(1)',
        transition: 'transform 0.22s cubic-bezier(0.22, 1, 0.36, 1)',
        filter: 'drop-shadow(0 10px 18px rgba(14, 122, 88, 0.22))',
      }}
      onClick={onClick}
      onKeyDown={
        onClick
          ? (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onClick();
              }
            }
          : undefined
      }
      tabIndex={onClick ? 0 : undefined}
      title={onClick ? 'Ir al inicio' : 'Moneda 3D de Colmado'}
      role={onClick ? 'button' : 'img'}
      aria-label={onClick ? 'Ir al inicio' : 'Moneda 3D interactiva de Colmado'}
    />
  );
}
