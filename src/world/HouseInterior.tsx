import { useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { Group } from "three";

export const HOUSE_INTERIOR_HALF_EXTENT = 4;

export function isBlockedInsideHouse(x: number, z: number): boolean {
  const radius = 0.3;

  if (
    x < -HOUSE_INTERIOR_HALF_EXTENT + radius ||
    x > HOUSE_INTERIOR_HALF_EXTENT - radius ||
    z < -HOUSE_INTERIOR_HALF_EXTENT + radius ||
    z > HOUSE_INTERIOR_HALF_EXTENT - radius
  ) {
    return true;
  }

  const overlaps = (
    minX: number,
    maxX: number,
    minZ: number,
    maxZ: number,
  ) =>
    x + radius > minX &&
    x - radius < maxX &&
    z + radius > minZ &&
    z - radius < maxZ;

  return (
    overlaps(-3.45, -0.65, -3.55, -0.15) ||
    overlaps(2.75, 3.8, -3.65, -1.65) ||
    overlaps(1.05, 2.95, -0.25, 0.9)
  );
}

export function isNearHouseInteriorDoor(x: number, z: number): boolean {
  return Math.abs(x) < 1.55 && z > 2.5;
}

function Furnishing({
  color,
  position,
  rotation,
  size,
}: {
  color: string;
  position: [number, number, number];
  rotation?: [number, number, number];
  size: [number, number, number];
}) {
  return (
    <mesh position={position} rotation={rotation}>
      <boxGeometry args={size} />
      <meshStandardMaterial color={color} roughness={0.86} />
    </mesh>
  );
}

function HouseInteriorDoor({ open }: { open: boolean }) {
  const hinge = useRef<Group>(null);

  useFrame((_, delta) => {
    if (hinge.current) {
      const desiredAngle = open ? 1.25 : 0;
      hinge.current.rotation.y +=
        (desiredAngle - hinge.current.rotation.y) *
        (1 - Math.exp(-12 * delta));
    }
  });

  return (
    <group
      position={[-0.62, 1.08, 3.82]}
      ref={hinge}
    >
      <Furnishing
        color="#69462f"
        position={[0.62, 0, 0]}
        size={[1.18, 2.12, 0.12]}
      />
      <Furnishing
        color="#a88257"
        position={[0.34, 0.02, 0.07]}
        size={[0.48, 1.35, 0.035]}
      />
      <Furnishing
        color="#d3ad70"
        position={[1.05, 0, 0.1]}
        size={[0.05, 0.05, 0.05]}
      />
    </group>
  );
}

export default function HouseInterior({
  doorOpen,
  yaw,
}: {
  doorOpen: boolean;
  yaw: number;
}) {
  return (
    <group rotation={[0, yaw, 0]}>
      <Furnishing
        color="#c8b99f"
        position={[0, -0.1, 0]}
        size={[8.25, 0.2, 8.25]}
      />
      <Furnishing
        color="#d6c6ab"
        position={[0, 3, 0]}
        size={[8.15, 0.16, 8.15]}
      />

      <Furnishing color="#c9b89d" position={[-3.9, 1.5, 0]} size={[0.2, 3, 8]} />
      <Furnishing color="#c9b89d" position={[3.9, 1.5, 0]} size={[0.2, 3, 8]} />
      <Furnishing color="#c2ae91" position={[0, 1.5, -3.9]} size={[8, 3, 0.2]} />
      <Furnishing color="#c2ae91" position={[-2.3, 1.5, 3.9]} size={[3.4, 3, 0.2]} />
      <Furnishing color="#c2ae91" position={[2.3, 1.5, 3.9]} size={[3.4, 3, 0.2]} />
      <Furnishing color="#c2ae91" position={[0, 2.62, 3.9]} size={[1.2, 0.76, 0.2]} />
      <HouseInteriorDoor open={doorOpen} />

      <Furnishing
        color="#846044"
        position={[-2.05, 0.18, -1.85]}
        size={[2.9, 0.28, 2.35]}
      />
      <Furnishing
        color="#eee5d7"
        position={[-2.05, 0.42, -1.85]}
        size={[2.78, 0.28, 2.25]}
      />
      <Furnishing
        color="#d4c3a9"
        position={[-2.05, 0.61, -2.05]}
        size={[2.72, 0.16, 1.5]}
      />
      <Furnishing
        color="#faf6ea"
        position={[-2.78, 0.68, -2.72]}
        size={[0.88, 0.18, 0.56]}
      />
      <Furnishing
        color="#faf6ea"
        position={[-1.32, 0.68, -2.72]}
        size={[0.88, 0.18, 0.56]}
      />
      <Furnishing
        color="#75533a"
        position={[-2.05, 0.97, -3.15]}
        size={[3.02, 0.86, 0.18]}
      />

      <Furnishing
        color="#805b3d"
        position={[3.22, 1.2, -2.55]}
        size={[1.15, 2.4, 1.85]}
      />
      <Furnishing
        color="#b1885e"
        position={[2.64, 1.2, -2.55]}
        size={[0.06, 2.18, 1.72]}
      />
      <Furnishing
        color="#b1885e"
        position={[3.22, 1.2, -1.61]}
        size={[1.08, 2.18, 0.06]}
      />
      <Furnishing
        color="#dab88a"
        position={[3.02, 1.2, -2.56]}
        size={[0.035, 0.15, 0.035]}
      />

      <Furnishing
        color="#79583b"
        position={[2, 0.83, 0.38]}
        size={[1.95, 0.14, 1.15]}
      />
      <Furnishing
        color="#76553a"
        position={[2, 0.42, 0.38]}
        size={[1.7, 0.72, 0.84]}
      />
      <Furnishing
        color="#76553a"
        position={[1.28, 0.22, 0.38]}
        size={[0.12, 0.44, 0.82]}
      />
      <Furnishing
        color="#76553a"
        position={[2.72, 0.22, 0.38]}
        size={[0.12, 0.44, 0.82]}
      />
      <Furnishing
        color="#936e4b"
        position={[1.88, 0.52, 1.36]}
        size={[0.82, 0.1, 0.76]}
      />
      <Furnishing
        color="#76553a"
        position={[1.88, 0.28, 1.67]}
        size={[0.68, 0.55, 0.12]}
      />

      <Furnishing
        color="#8f7759"
        position={[0, 0.018, -0.45]}
        size={[2.7, 0.035, 2.15]}
      />
      <Furnishing
        color="#e1cfb1"
        position={[0, 0.04, -0.45]}
        size={[2.45, 0.03, 1.9]}
      />

      <Furnishing
        color="#f4e3ba"
        position={[0, 2.82, 0]}
        size={[0.42, 0.12, 0.42]}
      />
      <mesh position={[0, 2.68, 0]}>
        <sphereGeometry args={[0.14, 12, 8]} />
        <meshStandardMaterial
          color="#fff1c8"
          emissive="#ffc96b"
          emissiveIntensity={1.2}
          roughness={0.45}
        />
      </mesh>
      <pointLight
        color="#ffd89a"
        distance={10}
        intensity={11}
        position={[0, 2.7, 0]}
      />

      <Furnishing
        color="#98b9bd"
        position={[-3.78, 1.85, 0.65]}
        size={[0.04, 1.05, 1.6]}
      />
      <Furnishing
        color="#e6d9c4"
        position={[-3.74, 1.85, 0.65]}
        size={[0.06, 0.08, 1.72]}
      />
      <Furnishing
        color="#e6d9c4"
        position={[-3.74, 1.85, 0.65]}
        size={[0.06, 1.16, 0.08]}
      />
      <Furnishing
        color="#e6d9c4"
        position={[-3.74, 1.85, 1.45]}
        size={[0.06, 1.16, 0.08]}
      />
    </group>
  );
}
