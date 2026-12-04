import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  Color,
  InstancedMesh,
  Matrix4,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  Quaternion,
  RepeatWrapping,
  SRGBColorSpace,
  Texture,
  TextureLoader,
  Vector3,
  Group,
  type BufferGeometry,
  type Material,
} from "three";
import { useFrame, useLoader, useThree } from "@react-three/fiber";
import {
  BUILDING_STYLES,
  BUILDING_VARIANTS_PER_STYLE,
  FLOOR_HEIGHT,
  createBuildingCatalog,
  type BuildingArchetype,
  type BuildingGeometrySet,
  type BuildingPart,
  type BuildingStyle,
  type GeometrySlot,
} from "./buildingCatalog";
import {
  cityMap,
  elevationAt,
  elevationGrid,
  projectCoordinate,
  type MapFeature,
} from "./data";
import { roadWidth } from "./surfaces";

const BUILDING_TEXTURE_URLS = [
  "/assets/textures/polyhaven/plaster-diffuse-1k.jpg",
  "/assets/textures/polyhaven/plaster-normal-1k.jpg",
  "/assets/textures/polyhaven/plaster-roughness-1k.jpg",
  "/assets/textures/polyhaven/brick-diffuse-1k.jpg",
  "/assets/textures/polyhaven/brick-normal-1k.jpg",
  "/assets/textures/polyhaven/brick-roughness-1k.jpg",
] as const;

const GEOMETRY_SLOTS: GeometrySlot[] = ["surface", "brick", "glass", "door"];
const BUILDING_PARTS: BuildingPart[] = ["ground", "upper", "roof"];

type Point = { x: number; z: number };

type RoadSegment = {
  start: Point;
  end: Point;
  halfWidth: number;
};

type BuildingPlacement = {
  center: Point;
  featureId: string;
  groundY: number;
  width: number;
  depth: number;
  floors: number;
  yaw: number;
  archetypeIndex: number;
};

type InstanceMatrices = Record<BuildingPart, Matrix4[]> & {
  doors: Matrix4[];
};
type BuildingMaterials = Record<GeometrySlot, Material>;
type PlacementCandidate = {
  candidate: BuildingPlacement;
  centerOptions: Point[];
  featureId: string;
  footprint: Point[];
  footprintArea: number;
  yawOptions: number[];
};

export type SampleBuildingTarget = {
  featureId: string;
  center: { x: number; y: number; z: number };
  outside: { x: number; z: number };
  yaw: number;
  scaleX: number;
  scaleZ: number;
  archetypeIndex: number;
  doorHinge: { x: number; y: number; z: number };
};

type BuildingModelsProps = {
  doorOpen: boolean;
  onSampleBuildingReady: (target: SampleBuildingTarget) => void;
};

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function stableHash(value: string) {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function projectFeature(feature: MapFeature): Point[] {
  return feature.coordinates.slice(0, -1).map((coordinate) => {
    const [x, z] = projectCoordinate(coordinate);
    return { x, z };
  });
}

function polygonArea(points: Point[]): number {
  let twiceArea = 0;
  for (let index = 0; index < points.length; index += 1) {
    const current = points[index];
    const next = points[(index + 1) % points.length];
    twiceArea += current.x * next.z - next.x * current.z;
  }
  return Math.abs(twiceArea) / 2;
}

function pointSegmentDistance(point: Point, start: Point, end: Point): number {
  const segmentX = end.x - start.x;
  const segmentZ = end.z - start.z;
  const lengthSquared = segmentX * segmentX + segmentZ * segmentZ;
  const amount =
    lengthSquared > 0
      ? clamp(
          ((point.x - start.x) * segmentX +
            (point.z - start.z) * segmentZ) /
            lengthSquared,
          0,
          1,
        )
      : 0;
  return Math.hypot(
    point.x - (start.x + segmentX * amount),
    point.z - (start.z + segmentZ * amount),
  );
}

function pointOnSegment(point: Point, start: Point, end: Point): boolean {
  const segmentX = end.x - start.x;
  const segmentZ = end.z - start.z;
  const cross =
    (point.x - start.x) * segmentZ - (point.z - start.z) * segmentX;
  return (
    Math.abs(cross) < 0.01 &&
    point.x >= Math.min(start.x, end.x) - 0.01 &&
    point.x <= Math.max(start.x, end.x) + 0.01 &&
    point.z >= Math.min(start.z, end.z) - 0.01 &&
    point.z <= Math.max(start.z, end.z) + 0.01
  );
}

function isInsidePolygon(point: Point, polygon: Point[]): boolean {
  let inside = false;
  for (
    let current = 0, previous = polygon.length - 1;
    current < polygon.length;
    previous = current++
  ) {
    const currentPoint = polygon[current];
    const previousPoint = polygon[previous];
    if (pointOnSegment(point, previousPoint, currentPoint)) {
      return true;
    }

    const crosses =
      currentPoint.z > point.z !== previousPoint.z > point.z &&
      point.x <
        ((previousPoint.x - currentPoint.x) *
          (point.z - currentPoint.z)) /
          (previousPoint.z - currentPoint.z) +
          currentPoint.x;
    if (crosses) {
      inside = !inside;
    }
  }
  return inside;
}

function centerOf(points: Point[]): Point {
  let twiceArea = 0;
  let x = 0;
  let z = 0;
  for (let index = 0; index < points.length; index += 1) {
    const current = points[index];
    const next = points[(index + 1) % points.length];
    const cross = current.x * next.z - next.x * current.z;
    twiceArea += cross;
    x += (current.x + next.x) * cross;
    z += (current.z + next.z) * cross;
  }

  if (Math.abs(twiceArea) > 0.001) {
    const centroid = { x: x / (3 * twiceArea), z: z / (3 * twiceArea) };
    if (isInsidePolygon(centroid, points)) {
      return centroid;
    }
  }

  const average = points.reduce(
    (center, point) => ({
      x: center.x + point.x / points.length,
      z: center.z + point.z / points.length,
    }),
    { x: 0, z: 0 },
  );
  if (isInsidePolygon(average, points)) {
    return average;
  }

  for (const point of points) {
    for (let step = 1; step <= 10; step += 1) {
      const amount = step / 10;
      const candidate = {
        x: point.x * (1 - amount) + average.x * amount,
        z: point.z * (1 - amount) + average.z * amount,
      };
      if (isInsidePolygon(candidate, points)) {
        return candidate;
      }
    }
  }

  throw new Error("Building footprint has no usable interior point.");
}

function nearestRoadDirection(center: Point, roadSegments: RoadSegment[]) {
  let nearestDistanceSquared = Infinity;
  let direction = { x: 0, z: 1 };

  for (const { start, end } of roadSegments) {
    const segmentX = end.x - start.x;
    const segmentZ = end.z - start.z;
    const lengthSquared = segmentX * segmentX + segmentZ * segmentZ;
    if (lengthSquared === 0) {
      continue;
    }

    const amount = clamp(
      ((center.x - start.x) * segmentX + (center.z - start.z) * segmentZ) /
        lengthSquared,
      0,
      1,
    );
    const nearestX = start.x + segmentX * amount;
    const nearestZ = start.z + segmentZ * amount;
    const directionX = nearestX - center.x;
    const directionZ = nearestZ - center.z;
    const distanceSquared =
      directionX * directionX + directionZ * directionZ;

    if (distanceSquared < nearestDistanceSquared) {
      nearestDistanceSquared = distanceSquared;
      direction = { x: directionX, z: directionZ };
    }
  }

  const length = Math.hypot(direction.x, direction.z);
  return length > 0.001
    ? { x: direction.x / length, z: direction.z / length }
    : { x: 0, z: 1 };
}

function orientationsForFootprint(
  points: Point[],
  roadYaw: number,
): number[] {
  let longestEdgeAngle = 0;
  let longestEdgeLength = 0;
  for (let index = 0; index < points.length; index += 1) {
    const current = points[index];
    const next = points[(index + 1) % points.length];
    const dx = next.x - current.x;
    const dz = next.z - current.z;
    const length = Math.hypot(dx, dz);
    if (length > longestEdgeLength) {
      longestEdgeAngle = Math.atan2(dz, dx);
      longestEdgeLength = length;
    }
  }

  const edgeYaw = -longestEdgeAngle;
  const options = [roadYaw, roadYaw + Math.PI / 2, edgeYaw, edgeYaw + Math.PI / 2];
  return options.filter(
    (yaw, index) =>
      options.findIndex((other) => {
        const difference = Math.abs(
          ((((yaw - other) % Math.PI) + Math.PI * 1.5) % Math.PI) - Math.PI / 2,
        );
        return difference < 0.001;
      }) === index,
  );
}

function rectangleBoundary(
  center: Point,
  right: Point,
  forward: Point,
  width: number,
  depth: number,
): Point[] {
  const corners = [
    [-width / 2, -depth / 2],
    [width / 2, -depth / 2],
    [width / 2, depth / 2],
    [-width / 2, depth / 2],
  ] as const;
  const points: Point[] = [];

  corners.forEach(([startX, startZ], index) => {
    const [endX, endZ] = corners[(index + 1) % corners.length];
    const steps = Math.max(
      1,
      Math.ceil(Math.hypot(endX - startX, endZ - startZ) / 0.4),
    );
    for (let step = 0; step < steps; step += 1) {
      const amount = step / steps;
      const localX = startX + (endX - startX) * amount;
      const localZ = startZ + (endZ - startZ) * amount;
      points.push({
        x: center.x + right.x * localX + forward.x * localZ,
        z: center.z + right.z * localX + forward.z * localZ,
      });
    }
  });

  return points;
}

function segmentsIntersect(
  firstStart: Point,
  firstEnd: Point,
  secondStart: Point,
  secondEnd: Point,
): boolean {
  const orientation = (a: Point, b: Point, c: Point) =>
    (b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x);
  const firstA = orientation(firstStart, firstEnd, secondStart);
  const firstB = orientation(firstStart, firstEnd, secondEnd);
  const secondA = orientation(secondStart, secondEnd, firstStart);
  const secondB = orientation(secondStart, secondEnd, firstEnd);
  const onSegment = (point: Point, start: Point, end: Point) =>
    point.x >= Math.min(start.x, end.x) - 0.001 &&
    point.x <= Math.max(start.x, end.x) + 0.001 &&
    point.z >= Math.min(start.z, end.z) - 0.001 &&
    point.z <= Math.max(start.z, end.z) + 0.001;

  if (
    Math.abs(firstA) < 0.001 &&
    onSegment(secondStart, firstStart, firstEnd)
  ) {
    return true;
  }
  if (
    Math.abs(firstB) < 0.001 &&
    onSegment(secondEnd, firstStart, firstEnd)
  ) {
    return true;
  }
  if (
    Math.abs(secondA) < 0.001 &&
    onSegment(firstStart, secondStart, secondEnd)
  ) {
    return true;
  }
  if (
    Math.abs(secondB) < 0.001 &&
    onSegment(firstEnd, secondStart, secondEnd)
  ) {
    return true;
  }

  return firstA * firstB < 0 && secondA * secondB < 0;
}

function segmentDistance(
  firstStart: Point,
  firstEnd: Point,
  secondStart: Point,
  secondEnd: Point,
): number {
  if (segmentsIntersect(firstStart, firstEnd, secondStart, secondEnd)) {
    return 0;
  }
  return Math.min(
    pointSegmentDistance(firstStart, secondStart, secondEnd),
    pointSegmentDistance(firstEnd, secondStart, secondEnd),
    pointSegmentDistance(secondStart, firstStart, firstEnd),
    pointSegmentDistance(secondEnd, firstStart, firstEnd),
  );
}

function rectanglesOverlap(
  first: BuildingPlacement,
  second: BuildingPlacement,
  clearance: number,
): boolean {
  const firstRight = {
    x: Math.cos(first.yaw),
    z: -Math.sin(first.yaw),
  };
  const firstForward = {
    x: Math.sin(first.yaw),
    z: Math.cos(first.yaw),
  };
  const secondRight = {
    x: Math.cos(second.yaw),
    z: -Math.sin(second.yaw),
  };
  const secondForward = {
    x: Math.sin(second.yaw),
    z: Math.cos(second.yaw),
  };
  const offset = {
    x: second.center.x - first.center.x,
    z: second.center.z - first.center.z,
  };

  for (const axis of [
    firstRight,
    firstForward,
    secondRight,
    secondForward,
  ]) {
    const firstRadius =
      Math.abs(axis.x * firstRight.x + axis.z * firstRight.z) *
        first.width / 2 +
      Math.abs(axis.x * firstForward.x + axis.z * firstForward.z) *
        first.depth / 2;
    const secondRadius =
      Math.abs(axis.x * secondRight.x + axis.z * secondRight.z) *
        second.width / 2 +
      Math.abs(axis.x * secondForward.x + axis.z * secondForward.z) *
        second.depth / 2;
    const distance = Math.abs(axis.x * offset.x + axis.z * offset.z);
    if (distance >= firstRadius + secondRadius + clearance) {
      return false;
    }
  }

  return true;
}

function fitsFootprint(
  candidate: BuildingPlacement,
  footprint: Point[],
  nearbyRoads: RoadSegment[],
  placed: BuildingPlacement[],
): boolean {
  const right = {
    x: Math.cos(candidate.yaw),
    z: -Math.sin(candidate.yaw),
  };
  const forward = {
    x: Math.sin(candidate.yaw),
    z: Math.cos(candidate.yaw),
  };
  const boundary = rectangleBoundary(
    candidate.center,
    right,
    forward,
    candidate.width,
    candidate.depth,
  );
  if (!boundary.every((point) => isInsidePolygon(point, footprint))) {
    return false;
  }

  const corners = [
    [-candidate.width / 2, -candidate.depth / 2],
    [candidate.width / 2, -candidate.depth / 2],
    [candidate.width / 2, candidate.depth / 2],
    [-candidate.width / 2, candidate.depth / 2],
  ] as const;
  const rectangleEdges = corners.map(([localX, localZ], index) => {
    const [nextX, nextZ] = corners[(index + 1) % corners.length];
    return [
      {
        x: candidate.center.x + right.x * localX + forward.x * localZ,
        z: candidate.center.z + right.z * localX + forward.z * localZ,
      },
      {
        x: candidate.center.x + right.x * nextX + forward.x * nextZ,
        z: candidate.center.z + right.z * nextX + forward.z * nextZ,
      },
    ] as const;
  });

  if (
    !corners.every(([localX, localZ]) =>
      isInsidePolygon(
        {
          x:
            candidate.center.x +
            right.x * localX +
            forward.x * localZ,
          z:
            candidate.center.z +
            right.z * localX +
            forward.z * localZ,
        },
        footprint,
      ),
    )
  ) {
    return false;
  }

  for (const [rectangleStart, rectangleEnd] of rectangleEdges) {
    for (let index = 0; index < footprint.length; index += 1) {
      if (
        segmentsIntersect(
          rectangleStart,
          rectangleEnd,
          footprint[index],
          footprint[(index + 1) % footprint.length],
        )
      ) {
        return false;
      }
    }
  }

  for (const road of nearbyRoads) {
    const clearance = road.halfWidth + 0.25;
    const dx = road.start.x - candidate.center.x;
    const dz = road.start.z - candidate.center.z;
    const localX = dx * right.x + dz * right.z;
    const localZ = dx * forward.x + dz * forward.z;
    if (
      localX > -candidate.width / 2 &&
      localX < candidate.width / 2 &&
      localZ > -candidate.depth / 2 &&
      localZ < candidate.depth / 2
    ) {
      return false;
    }
    if (
      rectangleEdges.some(
        ([start, end]) =>
          segmentDistance(start, end, road.start, road.end) < clearance,
      )
    ) {
      return false;
    }
  }

  return placed.every(
    (building) => !rectanglesOverlap(candidate, building, 0.35),
  );
}

function buildingHeight(feature: MapFeature): number {
  const heightTag = feature.tags.height;
  const declaredHeight = heightTag ? Number.parseFloat(heightTag) : NaN;
  if (Number.isFinite(declaredHeight) && declaredHeight > 0) {
    return Math.min(
      80,
      heightTag?.toLowerCase().includes("ft")
        ? declaredHeight * 0.3048
        : declaredHeight,
    );
  }

  const levels = Number.parseFloat(feature.tags["building:levels"] ?? "");
  return Number.isFinite(levels) && levels > 0
    ? Math.min(60, levels * FLOOR_HEIGHT)
    : 5.5;
}

function buildingFloors(feature: MapFeature) {
  const declaredLevels = Number.parseFloat(feature.tags["building:levels"] ?? "");
  if (Number.isFinite(declaredLevels) && declaredLevels > 0) {
    return clamp(Math.round(declaredLevels), 1, 18);
  }
  return clamp(Math.round(Math.max(2, buildingHeight(feature) - 1.2) / FLOOR_HEIGHT), 1, 18);
}

function chooseBuildingStyle(
  feature: MapFeature,
  width: number,
  depth: number,
  floors: number,
  area: number,
): BuildingStyle {
  const tags = feature.tags;
  const building = (tags.building ?? "").toLowerCase();
  const amenity = (tags.amenity ?? "").toLowerCase();
  const name = (tags.name ?? "").toLowerCase();

  if (["school", "college", "university", "kindergarten"].includes(amenity)) {
    return "school";
  }
  if (["hospital", "clinic", "doctors"].includes(amenity)) {
    return "hospital";
  }
  if (amenity === "place_of_worship" || building === "mosque" || tags.religion === "muslim") {
    return "mosque";
  }
  if (tags.tourism === "hotel" || tags.tourism === "hostel" || /\bhotel\b|\bguest house\b/.test(name)) {
    return "hotel";
  }
  if (["warehouse", "industrial"].includes(building)) {
    return "warehouse";
  }
  if (["apartments", "residential"].includes(building) && floors >= 3) {
    return "apartment";
  }
  if (tags.office || building === "office" || building === "commercial") {
    return "office";
  }
  if (tags.shop || ["retail", "commercial"].includes(building)) {
    return area < 110 ? "warung" : "shophouse";
  }
  if (["house", "detached", "semidetached_house", "bungalow"].includes(building)) {
    return area > 210 ? "villa" : stableHash(feature.id) % 4 === 0 ? "joglo" : "kampung";
  }
  if (building === "villa") {
    return "villa";
  }

  const hash = stableHash(feature.id);
  if (floors >= 5 || area > 650) {
    return hash % 3 === 0 ? "hotel" : hash % 3 === 1 ? "office" : "apartment";
  }
  if (area > 300 || Math.max(width, depth) > 24) {
    return hash % 2 === 0 ? "school" : "office";
  }
  if (area < 90) {
    return hash % 3 === 0 ? "warung" : hash % 3 === 1 ? "kampung" : "joglo";
  }
  if (area < 190) {
    return hash % 3 === 0 ? "shophouse" : hash % 3 === 1 ? "kampung" : "villa";
  }
  return hash % 2 === 0 ? "apartment" : "hotel";
}

export function makeBuildingPlacements(
  catalog: BuildingArchetype[],
): BuildingPlacement[] {
  const roadSegments: RoadSegment[] = [];
  for (const feature of cityMap.features) {
    if (feature.kind !== "road") {
      continue;
    }
    const points = feature.coordinates.map((coordinate) => {
      const [x, z] = projectCoordinate(coordinate);
      return { x, z };
    });
    for (let index = 0; index < points.length - 1; index += 1) {
      roadSegments.push({
        start: points[index],
        end: points[index + 1],
        halfWidth: roadWidth(feature) / 2,
      });
    }
  }

  const elevationOrigin =
    elevationGrid.elevations[
      Math.floor(elevationGrid.rows / 2) * elevationGrid.columns +
        Math.floor(elevationGrid.columns / 2)
    ];

  const candidates: PlacementCandidate[] = cityMap.features
    .filter((feature) => feature.kind === "building")
    .map((feature) => {
      const points = projectFeature(feature);
      if (points.length < 3) {
        throw new Error(`Building ${feature.id} has an invalid footprint.`);
      }

      const center = centerOf(points);
      const forward = nearestRoadDirection(center, roadSegments);
      const yaw = Math.atan2(forward.x, forward.z);
      const right = { x: Math.cos(yaw), z: -Math.sin(yaw) };
      const localX = points.map(
        (point) => point.x * right.x + point.z * right.z,
      );
      const localZ = points.map(
        (point) => point.x * forward.x + point.z * forward.z,
      );
      const width = Math.max(...localX) - Math.min(...localX);
      const depth = Math.max(...localZ) - Math.min(...localZ);
      const area = polygonArea(points);

      if (width <= 0 || depth <= 0) {
        throw new Error(`Building ${feature.id} has a degenerate footprint.`);
      }

      const floors = buildingFloors(feature);
      const style = chooseBuildingStyle(feature, width, depth, floors, area);
      const styleIndex = BUILDING_STYLES.indexOf(style);
      const variant = stableHash(feature.id) % BUILDING_VARIANTS_PER_STYLE;
      const archetypeIndex = styleIndex * BUILDING_VARIANTS_PER_STYLE + variant;
      const archetype = catalog[archetypeIndex];
      if (!archetype) {
        throw new Error(`Building ${feature.id} resolved to a missing archetype.`);
      }

      const groundY =
        feature.coordinates.reduce(
          (total, [longitude, latitude]) =>
            total + elevationAt(latitude, longitude),
          0,
        ) /
          feature.coordinates.length -
        elevationOrigin;
      const centerOptions = [
        center,
        ...points.map((point) => ({
          x: center.x * 0.65 + point.x * 0.35,
          z: center.z * 0.65 + point.z * 0.35,
        })),
        ...points.map((point, index) => {
          const next = points[(index + 1) % points.length];
          return {
            x: center.x * 0.65 + ((point.x + next.x) / 2) * 0.35,
            z: center.z * 0.65 + ((point.z + next.z) / 2) * 0.35,
          };
        }),
      ].filter((point, index, options) => {
        return (
          isInsidePolygon(point, points) &&
          options.findIndex(
            (other) =>
              Math.hypot(point.x - other.x, point.z - other.z) < 0.1,
          ) === index
        );
      });

      const roadYaw = Math.atan2(forward.x, forward.z);
      return {
        candidate: {
          center,
          featureId: feature.id,
          groundY,
          width: 0,
          depth: 0,
          floors,
          yaw: roadYaw,
          archetypeIndex,
        },
        centerOptions,
        featureId: feature.id,
        footprint: points,
        footprintArea: area,
        yawOptions: orientationsForFootprint(points, roadYaw),
      };
    })
    .sort((first, second) => second.footprintArea - first.footprintArea);

  const placements: BuildingPlacement[] = [];
  const omittedBuildings: string[] = [];

  for (const {
    candidate,
    centerOptions,
    featureId,
    footprint,
    yawOptions,
  } of candidates) {
    const archetype = catalog[candidate.archetypeIndex];
    let best: BuildingPlacement | null = null;
    let bestArea = 0;

    for (const yaw of yawOptions) {
      const right = { x: Math.cos(yaw), z: -Math.sin(yaw) };
      const forward = { x: Math.sin(yaw), z: Math.cos(yaw) };
      const localX = footprint.map(
        (point) => point.x * right.x + point.z * right.z,
      );
      const localZ = footprint.map(
        (point) => point.x * forward.x + point.z * forward.z,
      );
      const maxWidth = Math.max(...localX) - Math.min(...localX);
      const maxDepth = Math.max(...localZ) - Math.min(...localZ);
      const maxScale = Math.min(
        (maxWidth - 1.4) / archetype.width,
        (maxDepth - 1.4) / archetype.depth,
        1.35,
      );
      if (maxScale <= 0) {
        continue;
      }
      const orientationMaxArea =
        archetype.width * archetype.depth * maxScale * maxScale;

      for (const center of centerOptions) {
        const nearbyRoads = roadSegments.filter(
          (road) =>
            pointSegmentDistance(center, road.start, road.end) <
            Math.hypot(
              (archetype.width * maxScale) / 2,
              (archetype.depth * maxScale) / 2,
            ) +
              road.halfWidth +
              1,
        );
        let lowScale = 0;
        let highScale = maxScale;

        for (let iteration = 0; iteration < 16; iteration += 1) {
          const scale = (lowScale + highScale) / 2;
          const scaledCandidate = {
            ...candidate,
            center,
            width: archetype.width * scale,
            depth: archetype.depth * scale,
            yaw,
          };
          if (
            scaledCandidate.width >= 1.2 &&
            scaledCandidate.depth >= 1.2 &&
            fitsFootprint(scaledCandidate, footprint, nearbyRoads, placements)
          ) {
            const candidateArea =
              scaledCandidate.width * scaledCandidate.depth;
            if (candidateArea > bestArea) {
              best = scaledCandidate;
              bestArea = candidateArea;
            }
            lowScale = scale;
          } else {
            highScale = scale;
          }
        }

        if (bestArea >= orientationMaxArea * 0.92) {
          break;
        }
      }

      if (bestArea >= orientationMaxArea * 0.92) {
        break;
      }
    }

    if (best) {
      placements.push(best);
    } else {
      omittedBuildings.push(featureId);
    }
  }

  if (omittedBuildings.length > 0) {
    console.warn(
      `Omitted ${omittedBuildings.length} building footprints that cannot fit safely: ${omittedBuildings.join(", ")}`,
    );
  }

  return placements;
}

function makeInstanceMatrices(
  catalog: BuildingArchetype[],
  placements: BuildingPlacement[],
  sampleBuildingId: string,
): InstanceMatrices[] {
  const result = catalog.map(() => ({
    ground: [] as Matrix4[],
    upper: [] as Matrix4[],
    roof: [] as Matrix4[],
    doors: [] as Matrix4[],
  }));
  const rotation = new Quaternion();
  const scale = new Vector3();

  const makeMatrix = (
    placement: BuildingPlacement,
    archetype: BuildingArchetype,
    y: number,
  ) => {
    rotation.setFromAxisAngle(new Vector3(0, 1, 0), placement.yaw);
    scale.set(
      placement.width / archetype.width,
      1,
      placement.depth / archetype.depth,
    );
    return new Matrix4().compose(
      new Vector3(placement.center.x, y, placement.center.z),
      rotation,
      scale,
    );
  };

  placements.forEach((placement) => {
    const archetype = catalog[placement.archetypeIndex];
    const matrices = result[placement.archetypeIndex];
    const groundMatrix = makeMatrix(
      placement,
      archetype,
      placement.groundY,
    );
    matrices.ground.push(groundMatrix);
    if (placement.featureId !== sampleBuildingId) {
      matrices.doors.push(groundMatrix.clone());
    }

    for (let floor = 1; floor < placement.floors; floor += 1) {
      matrices.upper.push(
        makeMatrix(
          placement,
          archetype,
          placement.groundY + floor * FLOOR_HEIGHT,
        ),
      );
    }

    matrices.roof.push(
      makeMatrix(
        placement,
        archetype,
        placement.groundY + placement.floors * FLOOR_HEIGHT,
      ),
    );
  });

  return result;
}

function configureTexture(
  texture: Texture,
  colorTexture: boolean,
  anisotropy: number,
) {
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  texture.repeat.set(2, 2);
  texture.anisotropy = anisotropy;
  if (colorTexture) {
    texture.colorSpace = SRGBColorSpace;
  }
  texture.needsUpdate = true;
}

function BuildingInstanceBatch({
  geometry,
  material,
  matrices,
}: {
  geometry: BufferGeometry;
  material: Material;
  matrices: Matrix4[];
}) {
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

function renderGeometrySet(
  geometrySet: BuildingGeometrySet,
  matrices: Matrix4[],
  materials: BuildingMaterials,
  key: string,
  skipDoor = false,
) {
  if (matrices.length === 0) {
    return null;
  }

  return GEOMETRY_SLOTS.map((slot) => {
    if (skipDoor && slot === "door") {
      return null;
    }
    const geometry = geometrySet[slot];
    if (!geometry) {
      return null;
    }
    return (
      <BuildingInstanceBatch
        key={`${key}-${slot}`}
        geometry={geometry}
        material={materials[slot]}
        matrices={matrices}
      />
    );
  });
}

function SampleBuildingDoor({
  doorOpen,
  geometry,
  material,
  target,
}: {
  doorOpen: boolean;
  geometry: BufferGeometry;
  material: Material;
  target: SampleBuildingTarget;
}) {
  const hinge = useRef<Group>(null);
  const angle = useRef(0);

  useFrame((_, delta) => {
    const desiredAngle = doorOpen ? 1.25 : 0;
    angle.current +=
      (desiredAngle - angle.current) * (1 - Math.exp(-12 * delta));
    if (hinge.current) {
      hinge.current.rotation.y = angle.current;
    }
  });

  const localHinge = target.doorHinge;

  return (
    <group
      position={[target.center.x, target.center.y, target.center.z]}
      rotation={[0, target.yaw, 0]}
      scale={[target.scaleX, 1, target.scaleZ]}
    >
      <group
        position={[localHinge.x, localHinge.y, localHinge.z]}
        ref={hinge}
      >
        <mesh
          geometry={geometry}
          material={material}
          position={[-localHinge.x, -localHinge.y, -localHinge.z]}
        />
      </group>
    </group>
  );
}

export default function BuildingModels({
  doorOpen,
  onSampleBuildingReady,
}: BuildingModelsProps) {
  const { gl, camera } = useThree();
  const streamRadius = 72;
  const streamChunkSize = 48;
  const [
    plasterColor,
    plasterNormal,
    plasterRoughness,
    brickColor,
    brickNormal,
    brickRoughness,
  ] = useLoader(TextureLoader, [...BUILDING_TEXTURE_URLS]);
  const textures = useMemo(() => {
    const anisotropy = Math.min(4, gl.capabilities.getMaxAnisotropy());
    configureTexture(plasterColor, true, anisotropy);
    configureTexture(plasterNormal, false, anisotropy);
    configureTexture(plasterRoughness, false, anisotropy);
    configureTexture(brickColor, true, anisotropy);
    configureTexture(brickNormal, false, anisotropy);
    configureTexture(brickRoughness, false, anisotropy);
    return { plasterColor, plasterNormal, plasterRoughness, brickColor, brickNormal, brickRoughness };
  }, [
    brickColor,
    brickNormal,
    brickRoughness,
    gl,
    plasterColor,
    plasterNormal,
    plasterRoughness,
  ]);
  const materials = useMemo<BuildingMaterials>(
    () => ({
      surface: new MeshStandardMaterial({
        color: new Color("#ffffff"),
        map: textures.plasterColor,
        normalMap: textures.plasterNormal,
        roughnessMap: textures.plasterRoughness,
        roughness: 0.88,
        vertexColors: true,
      }),
      brick: new MeshStandardMaterial({
        color: new Color("#ffffff"),
        map: textures.brickColor,
        normalMap: textures.brickNormal,
        roughnessMap: textures.brickRoughness,
        roughness: 0.92,
        vertexColors: true,
      }),
      glass: new MeshPhysicalMaterial({
        color: "#b7d0d5",
        metalness: 0.42,
        roughness: 0.19,
        envMapIntensity: 1.35,
        vertexColors: true,
      }),
      door: new MeshStandardMaterial({
        color: "#ffffff",
        roughness: 0.78,
        vertexColors: true,
      }),
    }),
    [textures],
  );
  const catalog = useMemo(createBuildingCatalog, []);
  const placements = useMemo(() => makeBuildingPlacements(catalog), [catalog]);
  const samplePlacement = useMemo(
    () =>
      placements
        .filter((placement) => {
          const style = catalog[placement.archetypeIndex].style;
          return (
            ["kampung", "joglo", "villa"].includes(style) &&
            placement.width >= 6 &&
            placement.depth >= 5.5 &&
            placement.floors <= 2
          );
        })
        .sort(
          (first, second) =>
            Math.hypot(first.center.x, first.center.z) -
            Math.hypot(second.center.x, second.center.z),
        )[0] ?? null,
    [catalog, placements],
  );
  const sampleTarget = useMemo<SampleBuildingTarget | null>(() => {
    if (!samplePlacement) {
      return null;
    }
    const archetype = catalog[samplePlacement.archetypeIndex];
    const scaleX = samplePlacement.width / archetype.width;
    const scaleZ = samplePlacement.depth / archetype.depth;
    const right = {
      x: Math.cos(samplePlacement.yaw),
      z: -Math.sin(samplePlacement.yaw),
    };
    const forward = {
      x: Math.sin(samplePlacement.yaw),
      z: Math.cos(samplePlacement.yaw),
    };
    const doorX = archetype.door.centerX * scaleX;

    return {
      featureId: samplePlacement.featureId,
      center: {
        x: samplePlacement.center.x,
        y: samplePlacement.groundY,
        z: samplePlacement.center.z,
      },
      outside: {
        x:
          samplePlacement.center.x +
          right.x * doorX +
          forward.x * (samplePlacement.depth / 2 + 1.7),
        z:
          samplePlacement.center.z +
          right.z * doorX +
          forward.z * (samplePlacement.depth / 2 + 1.7),
      },
      yaw: samplePlacement.yaw,
      scaleX,
      scaleZ,
      archetypeIndex: samplePlacement.archetypeIndex,
      doorHinge: archetype.door.hinge,
    };
  }, [catalog, samplePlacement]);
  const isPlacementNearCamera = (
    placement: BuildingPlacement,
  ): boolean =>
    Math.hypot(
      placement.center.x - camera.position.x,
      placement.center.z - camera.position.z,
    ) <= streamRadius;
  const [activePlacements, setActivePlacements] =
    useState<BuildingPlacement[]>(() =>
      placements.filter(
        (placement) =>
          isPlacementNearCamera(placement) ||
          placement.featureId === sampleTarget?.featureId,
      ),
    );
  const streamTimer = useRef(0);
  const activeChunk = useRef("");

  useFrame((_, delta) => {
    streamTimer.current += delta;
    if (streamTimer.current < 0.25) {
      return;
    }
    streamTimer.current = 0;

    const chunkX = Math.floor(camera.position.x / streamChunkSize);
    const chunkZ = Math.floor(camera.position.z / streamChunkSize);
    const nextChunk = `${chunkX}:${chunkZ}`;
    if (nextChunk === activeChunk.current) {
      return;
    }
    activeChunk.current = nextChunk;

    setActivePlacements(
      placements.filter(
        (placement) =>
          isPlacementNearCamera(placement) ||
          placement.featureId === sampleTarget?.featureId,
      ),
    );
  });
  const matrices = useMemo(
    () =>
      makeInstanceMatrices(
        catalog,
        activePlacements,
        sampleTarget?.featureId ?? "",
      ),
    [catalog, activePlacements, sampleTarget?.featureId],
  );
  const sampleDoorGeometry = sampleTarget
    ? catalog[sampleTarget.archetypeIndex].parts.ground.door
    : null;

  useEffect(() => {
    if (sampleTarget) {
      onSampleBuildingReady(sampleTarget);
    }
  }, [onSampleBuildingReady, sampleTarget]);

  useEffect(
    () => () => {
      catalog.forEach((archetype) => {
        BUILDING_PARTS.forEach((part) => {
          GEOMETRY_SLOTS.forEach((slot) => {
            archetype.parts[part][slot]?.dispose();
          });
        });
      });
      Object.values(materials).forEach((material) => material.dispose());
    },
    [catalog, materials],
  );

  return (
    <group>
      {catalog.map((archetype, archetypeIndex) => {
        const modelMatrices = matrices[archetypeIndex];
        return (
          <group key={archetype.key}>
            {BUILDING_PARTS.map((part) =>
              renderGeometrySet(
            archetype.parts[part],
            modelMatrices[part],
            materials,
            `${archetype.key}-${part}`,
            part === "ground",
              ),
            )}
            {archetype.parts.ground.door &&
              modelMatrices.doors.length > 0 && (
                <BuildingInstanceBatch
                  geometry={archetype.parts.ground.door}
                  material={materials.door}
                  matrices={modelMatrices.doors}
                />
              )}
          </group>
        );
      })}
      {sampleTarget && sampleDoorGeometry && (
        <SampleBuildingDoor
          doorOpen={doorOpen}
          geometry={sampleDoorGeometry}
          material={materials.door}
          target={sampleTarget}
        />
      )}
    </group>
  );
}
