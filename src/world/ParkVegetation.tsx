import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import {
  BufferGeometry,
  CylinderGeometry,
  DoubleSide,
  Float32BufferAttribute,
  InstancedMesh,
  Matrix4,
  MeshStandardMaterial,
  Quaternion,
  SphereGeometry,
  Vector3,
} from "three";
import {
  cityMap,
  isBlockedAt,
  projectCoordinate,
  terrainHeightAtLocal,
  type LocalPoint,
} from "./data";
import { isNearRoadOrSidewalkAtLocal } from "./surfaces";

type TreePlacement = {
  x: number;
  y: number;
  z: number;
  height: number;
  canopyRadius: number;
  yaw: number;
  colorIndex: number;
};

type GrassPlacement = {
  x: number;
  y: number;
  z: number;
  yaw: number;
  scale: number;
};

type VegetationLayout = {
  trees: TreePlacement[];
  grass: GrassPlacement[];
};

type InstancedBatchProps = {
  geometry: BufferGeometry;
  material: MeshStandardMaterial;
  matrices: Matrix4[];
};

const LEAF_COLORS = ["#4c693d", "#5d7947", "#6a854e"];

function hashString(value: string): number {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function randomUnit(seed: number, salt: number): number {
  const value = Math.sin(seed * 12.9898 + salt * 78.233) * 43758.5453;
  return value - Math.floor(value);
}

function isInsidePolygon(
  x: number,
  z: number,
  points: LocalPoint[],
): boolean {
  let inside = false;
  for (
    let current = 0, previous = points.length - 1;
    current < points.length;
    previous = current++
  ) {
    const [currentX, currentZ] = points[current];
    const [previousX, previousZ] = points[previous];
    const crosses =
      currentZ > z !== previousZ > z &&
      x <
        ((previousX - currentX) * (z - currentZ)) /
          (previousZ - currentZ) +
          currentX;
    if (crosses) {
      inside = !inside;
    }
  }
  return inside;
}

function isInsideWithMargin(
  x: number,
  z: number,
  points: LocalPoint[],
  margin: number,
): boolean {
  const probes: LocalPoint[] = [
    [0, 0],
    [margin, 0],
    [-margin, 0],
    [0, margin],
    [0, -margin],
    [margin * 0.7, margin * 0.7],
    [margin * 0.7, -margin * 0.7],
    [-margin * 0.7, margin * 0.7],
    [-margin * 0.7, -margin * 0.7],
  ];
  return probes.every(([offsetX, offsetZ]) =>
    isInsidePolygon(x + offsetX, z + offsetZ, points),
  );
}

function isClearOfBuildings(x: number, z: number, radius: number): boolean {
  const probes: LocalPoint[] = [
    [0, 0],
    [radius, 0],
    [-radius, 0],
    [0, radius],
    [0, -radius],
    [radius * 0.7, radius * 0.7],
    [radius * 0.7, -radius * 0.7],
    [-radius * 0.7, radius * 0.7],
    [-radius * 0.7, -radius * 0.7],
  ];
  return probes.every(
    ([offsetX, offsetZ]) => !isBlockedAt(x + offsetX, z + offsetZ),
  );
}

function createVegetationLayout(): VegetationLayout {
  const trees: TreePlacement[] = [];
  const grass: GrassPlacement[] = [];
  const parks = cityMap.features.filter((feature) => feature.kind === "park");

  for (const park of parks) {
    const points = park.coordinates
      .slice(0, -1)
      .map((coordinate) => projectCoordinate(coordinate));
    if (points.length < 3) {
      continue;
    }
    const xs = points.map(([x]) => x);
    const zs = points.map(([, z]) => z);
    const startX = Math.min(...xs);
    const endX = Math.max(...xs);
    const startZ = Math.min(...zs);
    const endZ = Math.max(...zs);

    const treeSpacing = 9;
    for (
      let x = startX + treeSpacing / 2, column = 0;
      x < endX;
      x += treeSpacing, column += 1
    ) {
      for (
        let z = startZ + treeSpacing / 2, row = 0;
        z < endZ;
        z += treeSpacing, row += 1
      ) {
        const cellSeed = hashString(`${park.id}:${column}:${row}`);
        const candidateX =
          x + (randomUnit(cellSeed, 1) - 0.5) * treeSpacing * 0.28;
        const candidateZ =
          z + (randomUnit(cellSeed, 2) - 0.5) * treeSpacing * 0.28;
        if (
          !isInsideWithMargin(candidateX, candidateZ, points, 3) ||
          !isClearOfBuildings(candidateX, candidateZ, 2.2) ||
          isNearRoadOrSidewalkAtLocal(candidateX, candidateZ, 2.8)
        ) {
          continue;
        }

        trees.push({
          x: candidateX,
          y: terrainHeightAtLocal(candidateX, candidateZ) + 0.12,
          z: candidateZ,
          height: 4.2 + randomUnit(cellSeed, 3) * 1.8,
          canopyRadius: 2 + randomUnit(cellSeed, 4) * 0.8,
          yaw: randomUnit(cellSeed, 5) * Math.PI * 2,
          colorIndex: Math.floor(randomUnit(cellSeed, 6) * LEAF_COLORS.length),
        });
      }
    }

    const grassSpacing = 3.7;
    for (
      let x = startX + grassSpacing / 2, column = 0;
      x < endX;
      x += grassSpacing, column += 1
    ) {
      for (
        let z = startZ + grassSpacing / 2, row = 0;
        z < endZ;
        z += grassSpacing, row += 1
      ) {
        const cellSeed = hashString(`${park.id}:grass:${column}:${row}`);
        const candidateX =
          x + (randomUnit(cellSeed, 7) - 0.5) * grassSpacing * 0.48;
        const candidateZ =
          z + (randomUnit(cellSeed, 8) - 0.5) * grassSpacing * 0.48;
        if (
          !isInsideWithMargin(candidateX, candidateZ, points, 0.35) ||
          isBlockedAt(candidateX, candidateZ) ||
          isNearRoadOrSidewalkAtLocal(candidateX, candidateZ, 0.2) ||
          trees.some(
            (tree) =>
              Math.hypot(tree.x - candidateX, tree.z - candidateZ) < 3.1,
          )
        ) {
          continue;
        }

        grass.push({
          x: candidateX,
          y: terrainHeightAtLocal(candidateX, candidateZ) + 0.13,
          z: candidateZ,
          yaw: randomUnit(cellSeed, 9) * Math.PI * 2,
          scale: 0.75 + randomUnit(cellSeed, 10) * 0.65,
        });
      }
    }
  }

  return { trees, grass };
}

function createGrassGeometry(): BufferGeometry {
  const geometry = new BufferGeometry();
  const positions: number[] = [];
  const indices: number[] = [];
  const blade = [
    [0, 0, 0],
    [-0.11, 0.19, 0],
    [0, 0.48, 0],
    [0, 0, 0],
    [0, 0.48, 0],
    [0.11, 0.19, 0],
  ];

  for (let bladeIndex = 0; bladeIndex < 3; bladeIndex += 1) {
    const angle = (bladeIndex * Math.PI) / 3;
    const cosine = Math.cos(angle);
    const sine = Math.sin(angle);
    for (const [x, y, z] of blade) {
      positions.push(
        x * cosine + z * sine,
        y,
        -x * sine + z * cosine,
      );
    }
    const offset = bladeIndex * blade.length;
    indices.push(
      offset,
      offset + 1,
      offset + 2,
      offset + 3,
      offset + 4,
      offset + 5,
    );
  }

  geometry.setAttribute(
    "position",
    new Float32BufferAttribute(positions, 3),
  );
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function composeMatrix(
  position: Vector3,
  yaw: number,
  scale: Vector3,
): Matrix4 {
  const rotation = new Quaternion().setFromAxisAngle(
    new Vector3(0, 1, 0),
    yaw,
  );
  return new Matrix4().compose(position, rotation, scale);
}

function createTreeMatrices(trees: TreePlacement[]) {
  const trunkMatrices: Matrix4[] = [];
  const canopyMatrices = LEAF_COLORS.map((): Matrix4[] => []);

  for (const tree of trees) {
    trunkMatrices.push(
      composeMatrix(
        new Vector3(tree.x, tree.y + tree.height / 2, tree.z),
        tree.yaw,
        new Vector3(0.27, tree.height, 0.27),
      ),
    );

    const clusters = [
      {
        x: 0,
        z: 0,
        y: tree.height + tree.canopyRadius * 0.25,
        sx: tree.canopyRadius,
        sy: tree.canopyRadius * 0.72,
        sz: tree.canopyRadius * 0.9,
      },
      {
        x: tree.canopyRadius * 0.52,
        z: tree.canopyRadius * 0.16,
        y: tree.height + tree.canopyRadius * 0.04,
        sx: tree.canopyRadius * 0.68,
        sy: tree.canopyRadius * 0.58,
        sz: tree.canopyRadius * 0.67,
      },
      {
        x: -tree.canopyRadius * 0.48,
        z: -tree.canopyRadius * 0.2,
        y: tree.height + tree.canopyRadius * 0.08,
        sx: tree.canopyRadius * 0.7,
        sy: tree.canopyRadius * 0.6,
        sz: tree.canopyRadius * 0.68,
      },
    ];

    for (const cluster of clusters) {
      const localX =
        cluster.x * Math.cos(tree.yaw) +
        cluster.z * Math.sin(tree.yaw);
      const localZ =
        -cluster.x * Math.sin(tree.yaw) +
        cluster.z * Math.cos(tree.yaw);
      canopyMatrices[tree.colorIndex].push(
        composeMatrix(
          new Vector3(
            tree.x + localX,
            tree.y + cluster.y,
            tree.z + localZ,
          ),
          tree.yaw,
          new Vector3(cluster.sx, cluster.sy, cluster.sz),
        ),
      );
    }
  }

  return { trunkMatrices, canopyMatrices };
}

function createGrassMatrices(grass: GrassPlacement[]): Matrix4[] {
  return grass.map((tuft) =>
    composeMatrix(
      new Vector3(tuft.x, tuft.y, tuft.z),
      tuft.yaw,
      new Vector3(tuft.scale, tuft.scale, tuft.scale),
    ),
  );
}

function InstancedBatch({
  geometry,
  material,
  matrices,
}: InstancedBatchProps) {
  const mesh = useRef<InstancedMesh>(null);

  useLayoutEffect(() => {
    if (!mesh.current) {
      return;
    }
    matrices.forEach((matrix, index) => {
      mesh.current?.setMatrixAt(index, matrix);
    });
    mesh.current.instanceMatrix.needsUpdate = true;
    mesh.current.computeBoundingSphere();
  }, [matrices]);

  if (matrices.length === 0) {
    return null;
  }

  return (
    <instancedMesh
      args={[geometry, material, matrices.length]}
      castShadow={false}
      dispose={null}
      frustumCulled
      receiveShadow={false}
      ref={mesh}
    />
  );
}

export default function ParkVegetation() {
  const layout = useMemo(createVegetationLayout, []);
  const trunkGeometry = useMemo(
    () => new CylinderGeometry(0.11, 0.19, 1, 7, 1),
    [],
  );
  const canopyGeometry = useMemo(() => new SphereGeometry(1, 8, 6), []);
  const grassGeometry = useMemo(createGrassGeometry, []);
  const trunkMaterial = useMemo(
    () => new MeshStandardMaterial({ color: "#594331", roughness: 0.94 }),
    [],
  );
  const canopyMaterials = useMemo(
    () =>
      LEAF_COLORS.map(
        (color) => new MeshStandardMaterial({ color, roughness: 0.92 }),
      ),
    [],
  );
  const grassMaterial = useMemo(
    () =>
      new MeshStandardMaterial({
        color: "#557647",
        roughness: 1,
        side: DoubleSide,
      }),
    [],
  );
  const treeMatrices = useMemo(
    () => createTreeMatrices(layout.trees),
    [layout.trees],
  );
  const grassMatrices = useMemo(
    () => createGrassMatrices(layout.grass),
    [layout.grass],
  );

  useEffect(
    () => () => {
      trunkGeometry.dispose();
      canopyGeometry.dispose();
      grassGeometry.dispose();
      trunkMaterial.dispose();
      canopyMaterials.forEach((material) => material.dispose());
      grassMaterial.dispose();
    },
    [
      canopyGeometry,
      canopyMaterials,
      grassGeometry,
      grassMaterial,
      trunkGeometry,
      trunkMaterial,
    ],
  );

  return (
    <group>
      <InstancedBatch
        geometry={trunkGeometry}
        material={trunkMaterial}
        matrices={treeMatrices.trunkMatrices}
      />
      {canopyMaterials.map((material, index) => (
        <InstancedBatch
          geometry={canopyGeometry}
          key={`canopy-${index}`}
          material={material}
          matrices={treeMatrices.canopyMatrices[index]}
        />
      ))}
      <InstancedBatch
        geometry={grassGeometry}
        material={grassMaterial}
        matrices={grassMatrices}
      />
    </group>
  );
}
