import { useEffect, useMemo } from "react";
import {
  BoxGeometry,
  BufferGeometry,
  Color,
  ExtrudeGeometry,
  Float32BufferAttribute,
  Matrix4,
  PMREMGenerator,
  Quaternion,
  RepeatWrapping,
  SRGBColorSpace,
  Shape,
  TextureLoader,
  Vector2,
  Vector3,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { RGBELoader } from "three/addons/loaders/RGBELoader.js";
import type { SampleBuildingTarget } from "./BuildingModels";
import { useLoader, useThree } from "@react-three/fiber";
import {
  cityMap,
  elevationGrid,
  elevationAt,
  isBlockedAt,
  projectCoordinate,
  terrainHeightAtLocal,
  type LocalPoint,
  type MapFeature,
} from "./data";
import BuildingModels from "./BuildingModels";
import HouseInterior from "./HouseInterior";
import ParkVegetation from "./ParkVegetation";
import {
  CURB_HEIGHT,
  CURB_JUNCTION_CLEARANCE,
  CURB_WIDTH,
  ROAD_JUNCTION_CLEARANCE,
  ROAD_SURFACE_OFFSET,
  SIDEWALK_HEIGHT,
  SIDEWALK_WIDTH,
  isAtRoadJunction,
  isOnOtherRoadAtLocal,
  overlapsOtherSidewalkAtLocal,
  roadWidth,
  sidewalkJunctionHeightOffsetAtLocal,
  sidewalkSidesByRoad,
} from "./surfaces";

type GeometryEntry = {
  name: string;
  geometry: BufferGeometry;
};

type WorldGeometry = {
  terrain: BufferGeometry;
  roads: GeometryEntry[];
  markings: BufferGeometry | null;
  sidewalks: BufferGeometry[];
  curbs: GeometryEntry[];
  parks: BufferGeometry[];
};

function ReflectionEnvironment() {
  const { gl, scene } = useThree();
  const sky = useLoader(
    RGBELoader,
    "/assets/environments/kloppenheim-06-puresky-1k.hdr",
  );

  useEffect(() => {
    const generator = new PMREMGenerator(gl);
    const environment = generator.fromEquirectangular(sky);
    const previousEnvironment = scene.environment;
    const previousIntensity = scene.environmentIntensity;
    scene.environment = environment.texture;
    scene.environmentIntensity = 0.45;

    return () => {
      scene.environment = previousEnvironment;
      scene.environmentIntensity = previousIntensity;
      environment.dispose();
      generator.dispose();
    };
  }, [gl, scene, sky]);

  return null;
}

function makeTerrainGeometry(): BufferGeometry {
  const { rows, columns, bounds } = elevationGrid;
  const geometry = new BufferGeometry();
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const lowColor = new Color("#354335");
  const highColor = new Color("#46533f");
  const sampleColor = new Color();
  const originElevation =
    elevationGrid.elevations[
      Math.floor(rows / 2) * columns + Math.floor(columns / 2)
    ];

  for (let row = 0; row < rows; row += 1) {
    const latitude =
      bounds.minlat + ((bounds.maxlat - bounds.minlat) * row) / (rows - 1);
    for (let column = 0; column < columns; column += 1) {
      const longitude =
        bounds.minlon +
        ((bounds.maxlon - bounds.minlon) * column) / (columns - 1);
      const [x, z] = projectCoordinate([longitude, latitude]);
      const elevation = elevationGrid.elevations[row * columns + column];
      positions.push(x, elevation - originElevation, z);
      sampleColor
        .copy(lowColor)
        .lerp(highColor, Math.max(0, Math.min(1, (elevation - 105) / 6)));
      colors.push(sampleColor.r, sampleColor.g, sampleColor.b);
    }
  }

  for (let row = 0; row < rows - 1; row += 1) {
    for (let column = 0; column < columns - 1; column += 1) {
      const southWest = row * columns + column;
      const southEast = southWest + 1;
      const northWest = southWest + columns;
      const northEast = northWest + 1;
      indices.push(
        southWest,
        southEast,
        northWest,
        southEast,
        northEast,
        northWest,
      );
    }
  }

  geometry.setAttribute(
    "position",
    new Float32BufferAttribute(positions, 3),
  );
  geometry.setAttribute("color", new Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function makePolygonShape(feature: MapFeature): Shape {
  const points = feature.coordinates
    .slice(0, -1)
    .map((coordinate) => projectCoordinate(coordinate));
  const shape = new Shape();
  shape.moveTo(points[0][0], -points[0][1]);
  for (const [x, z] of points.slice(1)) {
    shape.lineTo(x, -z);
  }
  shape.closePath();
  return shape;
}

function roadCategory(feature: MapFeature): string {
  if (["footway", "path", "steps", "pedestrian"].includes(feature.tags.highway)) {
    return feature.tags.surface === "asphalt" ? "local-roads" : "walkways";
  }
  if (["primary", "primary_link"].includes(feature.tags.highway)) {
    return "main-roads";
  }
  return "local-roads";
}

function roadNormalAt(points: LocalPoint[], index: number): LocalPoint {
  const point = points[index];
  const previous = points[Math.max(0, index - 1)];
  const next = points[Math.min(points.length - 1, index + 1)];
  let tangentX = next[0] - previous[0];
  let tangentZ = next[1] - previous[1];
  const tangentLength = Math.hypot(tangentX, tangentZ);
  tangentX /= tangentLength;
  tangentZ /= tangentLength;

  let normalX = -tangentZ;
  let normalZ = tangentX;
  if (index > 0 && index < points.length - 1) {
    const before = points[index - 1];
    const after = points[index + 1];
    const beforeLength = Math.hypot(
      point[0] - before[0],
      point[1] - before[1],
    );
    const afterLength = Math.hypot(
      after[0] - point[0],
      after[1] - point[1],
    );
    const beforeNormalX = -(point[1] - before[1]) / beforeLength;
    const beforeNormalZ = (point[0] - before[0]) / beforeLength;
    const afterNormalX = -(after[1] - point[1]) / afterLength;
    const afterNormalZ = (after[0] - point[0]) / afterLength;
    normalX = beforeNormalX + afterNormalX;
    normalZ = beforeNormalZ + afterNormalZ;
    const normalLength = Math.hypot(normalX, normalZ);
    if (normalLength > 0.001) {
      normalX /= normalLength;
      normalZ /= normalLength;
    }
    const miter = Math.max(
      0.4,
      Math.abs(normalX * afterNormalX + normalZ * afterNormalZ),
    );
    normalX *= Math.min(2.5, 1 / miter);
    normalZ *= Math.min(2.5, 1 / miter);
  }

  return [normalX, normalZ];
}

function makeRoadGeometry(
  feature: MapFeature,
  width = roadWidth(feature),
  heightOffset = ROAD_SURFACE_OFFSET,
  lateralOffset = 0,
  sourcePoints?: LocalPoint[],
  clipSidewalkOverlaps = false,
  clipIntersections = false,
  blendSidewalkJunctions = false,
): BufferGeometry | null {
  const rawPoints = (sourcePoints ??
    feature.coordinates.map((coordinate) => projectCoordinate(coordinate)))
    .filter(
      (point, index, list) =>
        index === 0 ||
        Math.hypot(
          point[0] - list[index - 1][0],
          point[1] - list[index - 1][1],
        ) > 0.001,
    );
  if (rawPoints.length < 2) {
    return null;
  }

  const points: LocalPoint[] = [rawPoints[0]];
  for (let index = 0; index < rawPoints.length - 1; index += 1) {
    const start = rawPoints[index];
    const end = rawPoints[index + 1];
    const segmentLength = Math.hypot(end[0] - start[0], end[1] - start[1]);
    const sampleStep = clipSidewalkOverlaps || blendSidewalkJunctions
      ? 0.3
      : clipIntersections
        ? 0.35
        : 1.5;
    const divisions = Math.ceil(segmentLength / sampleStep);
    for (let division = 1; division < divisions; division += 1) {
      const ratio = division / divisions;
      points.push([
        start[0] + (end[0] - start[0]) * ratio,
        start[1] + (end[1] - start[1]) * ratio,
      ]);
    }
    points.push(end);
  }

  if (clipSidewalkOverlaps || clipIntersections) {
    const runs: LocalPoint[][] = [];
    let run: LocalPoint[] = [points[0]];
    for (let index = 0; index < points.length - 1; index += 1) {
      const start = points[index];
      const end = points[index + 1];
      const dx = end[0] - start[0];
      const dz = end[1] - start[1];
      const length = Math.hypot(dx, dz);
      if (length < 0.001) {
        continue;
      }

      const startNormal = roadNormalAt(points, index);
      const endNormal = roadNormalAt(points, index + 1);
      const along = 0.5;
      const crossOffsets = clipSidewalkOverlaps
        ? [0]
        : [-width / 2, 0, width / 2];
      const blocked = crossOffsets.some((crossOffset) => {
        const x =
          start[0] +
          dx * along +
          (startNormal[0] +
            (endNormal[0] - startNormal[0]) * along) *
            (lateralOffset + crossOffset);
        const z =
          start[1] +
          dz * along +
          (startNormal[1] +
            (endNormal[1] - startNormal[1]) * along) *
            (lateralOffset + crossOffset);
        return (
          (clipSidewalkOverlaps &&
            (isBlockedAt(x, z) ||
              isOnOtherRoadAtLocal(feature.id, x, z) ||
              overlapsOtherSidewalkAtLocal(feature.id, x, z))) ||
          (clipIntersections &&
            isAtRoadJunction(
              feature.id,
              x,
              z,
              ROAD_JUNCTION_CLEARANCE,
            ))
        );
      });
      if (blocked) {
        if (run.length > 1) {
          runs.push(run);
        }
        run = [end];
      } else {
        run.push(end);
      }
    }
    if (run.length > 1) {
      runs.push(run);
    }

    const pieces = runs
      .map((path) =>
        makeRoadGeometry(
          feature,
          width,
          heightOffset,
          lateralOffset,
          path,
          false,
          false,
          blendSidewalkJunctions,
        ),
      )
      .filter((geometry): geometry is BufferGeometry => geometry !== null);
    if (pieces.length === 0) {
      return null;
    }
    return pieces.length === 1 ? pieces[0] : mergeBucket(pieces);
  }

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const halfWidth = width / 2;
  const crossSegments = Math.max(1, Math.ceil(width / 1.5));
  let crossSections = 0;

  for (let index = 0; index < points.length; index += 1) {
    const point = points[index];
    const [normalX, normalZ] = roadNormalAt(points, index);

    const centerX = point[0] + normalX * lateralOffset;
    const centerZ = point[1] + normalZ * lateralOffset;
    for (let cross = 0; cross <= crossSegments; cross += 1) {
      const lateral = halfWidth - (width * cross) / crossSegments;
      const x = centerX + normalX * lateral;
      const z = centerZ + normalZ * lateral;
      const surfaceOffset = blendSidewalkJunctions
        ? sidewalkJunctionHeightOffsetAtLocal(feature.id, x, z)
        : heightOffset;
      positions.push(
        x,
        terrainHeightAtLocal(x, z) + surfaceOffset,
        z,
      );
      uvs.push(x / 2.35, z / 2.35);
    }
    crossSections += 1;
  }

  if (crossSections < 2) {
    return null;
  }

  const rowWidth = crossSegments + 1;
  for (let row = 0; row < crossSections - 1; row += 1) {
    for (let cross = 0; cross < crossSegments; cross += 1) {
      const left = row * rowWidth + cross;
      const right = left + 1;
      const nextLeft = left + rowWidth;
      const nextRight = nextLeft + 1;
      indices.push(left, nextLeft, right, right, nextLeft, nextRight);
    }
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute(
    "position",
    new Float32BufferAttribute(positions, 3),
  );
  geometry.setAttribute("uv", new Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function makeRoadMarkings(feature: MapFeature): BufferGeometry[] {
  const lanes = Number.parseInt(feature.tags.lanes ?? "", 10);
  if (!Number.isFinite(lanes) || lanes < 2) {
    return [];
  }

  const width = roadWidth(feature);
  const oneWay = ["yes", "1", "true"].includes(feature.tags.oneway ?? "");
  const offsets = oneWay
    ? Array.from({ length: lanes - 1 }, (_, index) =>
        -width / 2 + (width * (index + 1)) / lanes,
      )
    : [0];
  const points = feature.coordinates.map(projectCoordinate);
  const markings: BufferGeometry[] = [];
  const dashLength = 2.2;
  const dashPeriod = 5.5;

  for (const offset of offsets) {
    if (!oneWay) {
      const line = makeRoadGeometry(
        feature,
        0.1,
        ROAD_SURFACE_OFFSET + 0.025,
        offset,
        undefined,
        false,
        true,
      );
      if (line) {
        markings.push(line);
      }
      continue;
    }

    let distanceAlongWay = 0;
    for (let index = 0; index < points.length - 1; index += 1) {
      const start = points[index];
      const end = points[index + 1];
      const dx = end[0] - start[0];
      const dz = end[1] - start[1];
      const segmentLength = Math.hypot(dx, dz);
      if (segmentLength < 0.1) {
        continue;
      }

      const segmentStart = distanceAlongWay;
      const segmentEnd = segmentStart + segmentLength;
      let dashStart =
        Math.floor(segmentStart / dashPeriod) * dashPeriod;
      while (dashStart < segmentEnd) {
        const from = Math.max(segmentStart, dashStart);
        const to = Math.min(segmentEnd, dashStart + dashLength);
        if (to - from > 0.05) {
          const fromT = (from - segmentStart) / segmentLength;
          const toT = (to - segmentStart) / segmentLength;
          const line = makeRoadGeometry(
            feature,
            0.1,
            ROAD_SURFACE_OFFSET + 0.025,
            offset,
            [
              [start[0] + dx * fromT, start[1] + dz * fromT],
              [start[0] + dx * toT, start[1] + dz * toT],
            ],
            false,
            true,
          );
          if (line) {
            markings.push(line);
          }
        }
        dashStart += dashPeriod;
      }
      distanceAlongWay = segmentEnd;
    }
  }

  return markings;
}

function makeCurbs(
  feature: MapFeature,
  roadSides: Array<-1 | 1>,
): GeometryEntry[] {
  const points = feature.coordinates.map((coordinate) =>
    projectCoordinate(coordinate),
  );
  const black: BufferGeometry[] = [];
  const white: BufferGeometry[] = [];
  const unitBox = new BoxGeometry(1, CURB_HEIGHT, CURB_WIDTH);
  const curbAxis = new Vector3(1, 0, 0);
  const rotation = new Quaternion();
  const transform = new Matrix4();
  const scale = new Vector3();
  const center = new Vector3();
  const tangent = new Vector3();
  let distanceAlongRoad = 0;

  for (let index = 0; index < points.length - 1; index += 1) {
    const start = points[index];
    const end = points[index + 1];
    const dx = end[0] - start[0];
    const dz = end[1] - start[1];
    const segmentLength = Math.hypot(dx, dz);
    if (segmentLength < 0.2) {
      continue;
    }

    const subdivisions = Math.ceil(segmentLength / 0.4);
    for (let part = 0; part < subdivisions; part += 1) {
      const startT = part / subdivisions;
      const endT = (part + 1) / subdivisions;
      const midT = (part + 0.5) / subdivisions;
      const curbLength = segmentLength / subdivisions;
      const midX = start[0] + dx * midT;
      const midZ = start[1] + dz * midT;
      const normalX = dz / segmentLength;
      const normalZ = -dx / segmentLength;
      const offset = roadWidth(feature) / 2 + CURB_WIDTH / 2;
      const colorBucket =
        Math.floor((distanceAlongRoad + (part * curbLength)) / 1.15) % 2 === 0
          ? white
          : black;

      for (const roadSide of roadSides) {
        const side = -roadSide;
        const curbX = midX + normalX * offset * side;
        const curbZ = midZ + normalZ * offset * side;
        const curbAtJunction =
          isOnOtherRoadAtLocal(
            feature.id,
            curbX,
            curbZ,
            CURB_WIDTH / 2 + 0.03,
          ) ||
          isAtRoadJunction(
            feature.id,
            curbX,
            curbZ,
            CURB_JUNCTION_CLEARANCE,
          );
        if (curbAtJunction) {
          continue;
        }
        const curbStartX =
          start[0] + dx * startT + normalX * offset * side;
        const curbStartZ =
          start[1] + dz * startT + normalZ * offset * side;
        const curbEndX =
          start[0] + dx * endT + normalX * offset * side;
        const curbEndZ =
          start[1] + dz * endT + normalZ * offset * side;
        const curbStartY =
          terrainHeightAtLocal(curbStartX, curbStartZ) +
          ROAD_SURFACE_OFFSET +
          CURB_HEIGHT / 2;
        const curbEndY =
          terrainHeightAtLocal(curbEndX, curbEndZ) +
          ROAD_SURFACE_OFFSET +
          CURB_HEIGHT / 2;
        tangent.set(
          curbEndX - curbStartX,
          curbEndY - curbStartY,
          curbEndZ - curbStartZ,
        );
        scale.set(tangent.length(), 1, 1);
        rotation.setFromUnitVectors(curbAxis, tangent.normalize());
        center.set(
          (curbStartX + curbEndX) / 2,
          (curbStartY + curbEndY) / 2,
          (curbStartZ + curbEndZ) / 2,
        );
        transform.compose(center, rotation, scale);
        colorBucket.push(unitBox.clone().applyMatrix4(transform));
      }
    }
    distanceAlongRoad += segmentLength;
  }
  unitBox.dispose();

  const entries: GeometryEntry[] = [];
  if (black.length) {
    entries.push({ name: "black-curbs", geometry: mergeBucket(black) });
  }
  if (white.length) {
    entries.push({ name: "white-curbs", geometry: mergeBucket(white) });
  }
  return entries;
}

function AsphaltRoadMaterial() {
  const [diffuse, normal, roughness] = useLoader(TextureLoader, [
    "/assets/textures/polyhaven/asphalt-diffuse-1k.jpg",
    "/assets/textures/polyhaven/asphalt-normal-1k.jpg",
    "/assets/textures/polyhaven/asphalt-roughness-1k.jpg",
  ]);
  const { gl } = useThree();
  const normalScale = useMemo(() => new Vector2(0.65, 0.65), []);

  useEffect(() => {
    diffuse.colorSpace = SRGBColorSpace;
    for (const texture of [diffuse, normal, roughness]) {
      texture.wrapS = RepeatWrapping;
      texture.wrapT = RepeatWrapping;
      texture.anisotropy = Math.min(4, gl.capabilities.getMaxAnisotropy());
      texture.needsUpdate = true;
    }
  }, [diffuse, gl, normal, roughness]);

  return (
    <meshStandardMaterial
      color="#858785"
      map={diffuse}
      normalMap={normal}
      normalScale={normalScale}
      roughness={1}
      roughnessMap={roughness}
    />
  );
}

function SidewalkMaterial() {
  const [diffuse, normal, roughness] = useLoader(TextureLoader, [
    "/assets/textures/polyhaven/sidewalk-diffuse-1k.jpg",
    "/assets/textures/polyhaven/sidewalk-normal-1k.jpg",
    "/assets/textures/polyhaven/sidewalk-roughness-1k.jpg",
  ]);
  const { gl } = useThree();
  const normalScale = useMemo(() => new Vector2(0.55, 0.55), []);

  useEffect(() => {
    diffuse.colorSpace = SRGBColorSpace;
    for (const texture of [diffuse, normal, roughness]) {
      texture.wrapS = RepeatWrapping;
      texture.wrapT = RepeatWrapping;
      texture.anisotropy = Math.min(4, gl.capabilities.getMaxAnisotropy());
      texture.needsUpdate = true;
    }
  }, [diffuse, gl, normal, roughness]);

  return (
    <meshStandardMaterial
      color="#c0beb8"
      map={diffuse}
      normalMap={normal}
      normalScale={normalScale}
      roughness={1}
      roughnessMap={roughness}
    />
  );
}

function mergeBucket(geometries: BufferGeometry[]): BufferGeometry {
  const merged = mergeGeometries(geometries, false);
  if (!merged) {
    throw new Error("Could not combine static map geometry.");
  }
  for (const geometry of geometries) {
    geometry.dispose();
  }
  return merged;
}

export function buildWorldGeometry(): WorldGeometry {
  const terrain = makeTerrainGeometry();
  const roadBuckets = new Map<string, BufferGeometry[]>();
  const markingGeometries: BufferGeometry[] = [];
  const sidewalkGeometries: BufferGeometry[] = [];
  const curbBuckets = new Map<string, BufferGeometry[]>();
  const parks: BufferGeometry[] = [];

  for (const feature of cityMap.features) {
    if (feature.kind === "road") {
      const geometry = makeRoadGeometry(feature);
      if (geometry) {
        const category = roadCategory(feature);
        const bucket = roadBuckets.get(category) ?? [];
        bucket.push(geometry);
        roadBuckets.set(category, bucket);
      }
      const highway = feature.tags.highway;
      if (
        roadWidth(feature) >= 3 &&
        !["footway", "path", "steps", "pedestrian"].includes(highway)
      ) {
        const sides = sidewalkSidesByRoad.get(feature.id) ?? [];
        for (const side of sides) {
          const sidewalk = makeRoadGeometry(
            feature,
            SIDEWALK_WIDTH,
            SIDEWALK_HEIGHT,
            side * (roadWidth(feature) / 2 + CURB_WIDTH + SIDEWALK_WIDTH / 2),
            undefined,
            true,
            false,
            true,
          );
          if (sidewalk) {
            sidewalkGeometries.push(sidewalk);
          }
        }
        for (const { name, geometry } of makeCurbs(feature, sides)) {
          const bucket = curbBuckets.get(name) ?? [];
          bucket.push(geometry);
          curbBuckets.set(name, bucket);
        }
      }
      markingGeometries.push(...makeRoadMarkings(feature));
      continue;
    }

    if (feature.kind === "park") {
      const shapeGeometry = new ExtrudeGeometry(makePolygonShape(feature), {
        bevelEnabled: false,
        depth: 0.08,
        steps: 1,
      });
      const groundHeight =
        feature.coordinates.reduce(
          (total, coordinate) =>
            total + elevationAt(coordinate[1], coordinate[0]),
          0,
        ) / feature.coordinates.length;
      const gridOrigin =
        elevationGrid.elevations[
          Math.floor(elevationGrid.rows / 2) * elevationGrid.columns +
            Math.floor(elevationGrid.columns / 2)
        ];
      shapeGeometry.rotateX(-Math.PI / 2);
      shapeGeometry.translate(0, groundHeight - gridOrigin + 0.04, 0);
      parks.push(shapeGeometry);
      continue;
    }

  }

  const mergeEntries = (buckets: Map<string, BufferGeometry[]>) =>
    [...buckets.entries()].map(([name, geometries]) => ({
      name,
      geometry: mergeBucket(geometries),
    }));

  return {
    terrain,
    roads: mergeEntries(roadBuckets),
    markings:
      markingGeometries.length > 0
        ? mergeBucket(markingGeometries)
        : null,
    sidewalks:
      sidewalkGeometries.length > 0
        ? [mergeBucket(sidewalkGeometries)]
        : [],
    curbs: mergeEntries(curbBuckets),
    parks,
  };
}

type YogyakartaWorldProps = {
  interiorActive: boolean;
  houseDoorOpen: boolean;
  interiorYaw: number;
  onSampleBuildingReady: (target: SampleBuildingTarget) => void;
};

export default function YogyakartaWorld({
  interiorActive,
  houseDoorOpen,
  interiorYaw,
  onSampleBuildingReady,
}: YogyakartaWorldProps) {
  const world = useMemo(buildWorldGeometry, []);

  useEffect(
    () => () => {
      world.terrain.dispose();
      world.roads.forEach(({ geometry }) => geometry.dispose());
      world.markings?.dispose();
      world.sidewalks.forEach((geometry) => geometry.dispose());
      world.curbs.forEach(({ geometry }) => geometry.dispose());
      world.parks.forEach((geometry) => geometry.dispose());
    },
    [world],
  );

  if (interiorActive) {
    return <HouseInterior doorOpen={houseDoorOpen} yaw={interiorYaw} />;
  }

  return (
    <group>
      <ReflectionEnvironment />

      <mesh geometry={world.terrain} receiveShadow={false}>
        <meshStandardMaterial
          color="#ffffff"
          roughness={1}
          vertexColors
        />
      </mesh>

      {world.parks.map((geometry, index) => (
        <mesh geometry={geometry} key={`park-${index}`}>
          <meshStandardMaterial color="#405a3c" roughness={1} />
        </mesh>
      ))}
      <ParkVegetation />

      {world.roads.map(({ name, geometry }) => (
        <mesh geometry={geometry} key={name}>
          {name === "main-roads" || name === "local-roads" ? (
            <AsphaltRoadMaterial key={name} />
          ) : (
            <meshStandardMaterial color="#60635a" roughness={0.96} />
          )}
        </mesh>
      ))}

      {world.sidewalks.map((geometry, index) => (
        <mesh geometry={geometry} key={`sidewalk-${index}`}>
          <SidewalkMaterial />
        </mesh>
      ))}
      {world.curbs.map(({ name, geometry }) => (
        <mesh geometry={geometry} key={name}>
          <meshStandardMaterial
            color={name === "black-curbs" ? "#202220" : "#f1eee5"}
            roughness={0.88}
          />
        </mesh>
      ))}

      {world.markings && (
        <mesh geometry={world.markings}>
          <meshStandardMaterial color="#e1dfd3" roughness={0.92} />
        </mesh>
      )}

      <BuildingModels
        doorOpen={houseDoorOpen}
        onSampleBuildingReady={onSampleBuildingReady}
      />
    </group>
  );
}
