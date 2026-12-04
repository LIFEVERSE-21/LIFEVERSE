import {
  cityMap,
  projectCoordinate,
  terrainHeightAtLocal,
  type LocalPoint,
  type MapFeature,
} from "./data";

export const ROAD_SURFACE_OFFSET = 0.045;
export const SIDEWALK_WIDTH = 1.7;
export const CURB_WIDTH = 0.22;
export const CURB_HEIGHT = 0.15;
export const SIDEWALK_HEIGHT = ROAD_SURFACE_OFFSET + CURB_HEIGHT;
export const ROAD_JUNCTION_CLEARANCE = 3;
export const SIDEWALK_JUNCTION_CLEARANCE = 1.25;
export const CURB_JUNCTION_CLEARANCE = 0.75;

const ROAD_WIDTHS: Record<string, number> = {
  primary: 9,
  primary_link: 6,
  residential: 5,
  living_street: 4,
  service: 3.5,
  pedestrian: 4.5,
  footway: 1.7,
  path: 1.5,
  steps: 1.5,
};

export function roadWidth(feature: MapFeature): number {
  const declaredWidth = Number.parseFloat(feature.tags.width ?? "");
  if (Number.isFinite(declaredWidth) && declaredWidth > 0) {
    return Math.min(20, declaredWidth);
  }

  const lanes = Number.parseInt(feature.tags.lanes ?? "", 10);
  if (Number.isFinite(lanes) && lanes > 0 && lanes <= 8) {
    return lanes * 3.2;
  }

  return ROAD_WIDTHS[feature.tags.highway] ?? 3.5;
}

function isSidewalkRoad(feature: MapFeature): boolean {
  return (
    feature.kind === "road" &&
    roadWidth(feature) >= 3 &&
    !["footway", "path", "steps", "pedestrian", "service", "living_street"].includes(
      feature.tags.highway,
    ) &&
    feature.tags.sidewalk !== "no"
  );
}

function overlaps(
  firstMin: number,
  firstMax: number,
  secondMin: number,
  secondMax: number,
): boolean {
  return firstMin < secondMax && secondMin < firstMax;
}

function findExposedSides(
  feature: MapFeature,
  roads: MapFeature[],
): Array<-1 | 1> {
  const points = feature.coordinates.map(projectCoordinate);
  const covered = new Set<number>();
  const sidewalkTag = feature.tags.sidewalk;
  let duplicateLine = false;

  for (let index = 0; index < points.length - 1; index += 1) {
    const [startX, startZ] = points[index];
    const [endX, endZ] = points[index + 1];
    const dx = endX - startX;
    const dz = endZ - startZ;
    const length = Math.hypot(dx, dz);
    if (length < 0.1) {
      continue;
    }

    const tangentX = dx / length;
    const tangentZ = dz / length;
    const normalX = -tangentZ;
    const normalZ = tangentX;

    for (const other of roads) {
      if (other.id === feature.id || other.coordinates.length < 2) {
        continue;
      }

      const otherPoints = other.coordinates.map(projectCoordinate);
      for (let otherIndex = 0; otherIndex < otherPoints.length - 1; otherIndex += 1) {
        const [otherStartX, otherStartZ] = otherPoints[otherIndex];
        const [otherEndX, otherEndZ] = otherPoints[otherIndex + 1];
        const otherDx = otherEndX - otherStartX;
        const otherDz = otherEndZ - otherStartZ;
        const otherLength = Math.hypot(otherDx, otherDz);
        if (otherLength < 0.1) {
          continue;
        }

        const parallel = Math.abs(
          (otherDx / otherLength) * tangentX +
            (otherDz / otherLength) * tangentZ,
        );
        if (parallel < 0.985) {
          continue;
        }

        const otherStartProjection =
          (otherStartX - startX) * tangentX +
          (otherStartZ - startZ) * tangentZ;
        const otherEndProjection =
          (otherEndX - startX) * tangentX +
          (otherEndZ - startZ) * tangentZ;
        const overlapStart = Math.max(
          0,
          Math.min(otherStartProjection, otherEndProjection),
        );
        const overlapEnd = Math.min(
          length,
          Math.max(otherStartProjection, otherEndProjection),
        );
        if (overlapEnd - overlapStart < 2) {
          continue;
        }

        const overlapMiddle = (overlapStart + overlapEnd) / 2;
        const otherProjectionDelta =
          otherEndProjection - otherStartProjection;
        const otherT =
          Math.abs(otherProjectionDelta) < 0.001
            ? 0.5
            : Math.max(
                0,
                Math.min(
                  1,
                  (overlapMiddle - otherStartProjection) /
                    otherProjectionDelta,
                ),
              );
        const separation =
          (otherStartX +
            otherDx * otherT -
            (startX + tangentX * overlapMiddle)) *
            normalX +
          (otherStartZ +
            otherDz * otherT -
            (startZ + tangentZ * overlapMiddle)) *
            normalZ;

        if (Math.abs(separation) < 0.1) {
          duplicateLine ||= other.id.localeCompare(feature.id) < 0;
          continue;
        }

        const side: -1 | 1 = separation < 0 ? -1 : 1;
        const taggedSide = sidewalkTag === "left" ? -1 : 1;
        if (
          sidewalkTag !== "both" &&
          sidewalkTag !== "left" &&
          sidewalkTag !== "right" &&
          sidewalkTag !== undefined
        ) {
          continue;
        }
        if (
          (sidewalkTag === "left" || sidewalkTag === "right") &&
          taggedSide !== side
        ) {
          continue;
        }

        const distance = Math.abs(separation);
        const targetNear = roadWidth(feature) / 2 + CURB_WIDTH;
        const targetFar = targetNear + SIDEWALK_WIDTH;
        const otherRoadNear = distance - roadWidth(other) / 2;
        const otherRoadFar = distance + roadWidth(other) / 2;
        const otherSidewalkNear =
          otherRoadNear - CURB_WIDTH - SIDEWALK_WIDTH;
        const otherSidewalkFar = otherRoadNear - CURB_WIDTH;
        const surfaceOverlap =
          overlaps(targetNear, targetFar, otherRoadNear, otherRoadFar) ||
          (other.tags.sidewalk !== "no" &&
            overlaps(
              targetNear,
              targetFar,
              otherSidewalkNear,
              otherSidewalkFar,
            ));

        if (surfaceOverlap) {
          covered.add(side);
        }
      }
    }
  }

  if (duplicateLine) {
    return [];
  }

  if (sidewalkTag === "no") {
    return [];
  }
  if (sidewalkTag === "left") {
    return covered.has(-1) ? [] : [-1];
  }
  if (sidewalkTag === "right") {
    return covered.has(1) ? [] : [1];
  }

  return ([-1, 1] as const).filter((side) => !covered.has(side));
}

export const sidewalkSidesByRoad = new Map<string, Array<-1 | 1>>();
const sidewalkRoads = cityMap.features.filter(isSidewalkRoad);
for (const feature of sidewalkRoads) {
  sidewalkSidesByRoad.set(feature.id, findExposedSides(feature, sidewalkRoads));
}
const roadSurfaces = cityMap.features
  .filter((feature) => feature.kind === "road")
  .map((feature) => ({
    id: feature.id,
    points: feature.coordinates.map(projectCoordinate),
    halfWidth: roadWidth(feature) / 2,
    sidewalkSides: sidewalkSidesByRoad.get(feature.id) ?? [],
  }));
const sidewalkSurfaces = roadSurfaces.filter(
  (road) => road.sidewalkSides.length > 0,
);

type NearestSegment = {
  distance: number;
  projection: number;
  signedDistance: number;
};

function nearestSegment(
  x: number,
  z: number,
  start: LocalPoint,
  end: LocalPoint,
): NearestSegment {
  const dx = end[0] - start[0];
  const dz = end[1] - start[1];
  const lengthSquared = dx * dx + dz * dz;
  const projection =
    lengthSquared < 0.0001
      ? 0
      : ((x - start[0]) * dx + (z - start[1]) * dz) / lengthSquared;
  const t = Math.max(0, Math.min(1, projection));
  const nearestX = start[0] + dx * t;
  const nearestZ = start[1] + dz * t;
  const length = Math.sqrt(lengthSquared);
  const signedDistance =
    length < 0.001
      ? 0
      : ((x - nearestX) * -dz + (z - nearestZ) * dx) / length;

  return {
    distance: Math.hypot(x - nearestX, z - nearestZ),
    projection,
    signedDistance,
  };
}

export function isNearRoadOrSidewalkAtLocal(
  x: number,
  z: number,
  clearance = 0,
): boolean {
  return roadSurfaces.some((road) =>
    road.points.some((start, index) => {
      const end = road.points[index + 1];
      if (!end) {
        return false;
      }

      const nearest = nearestSegment(x, z, start, end);
      if (nearest.projection < 0 || nearest.projection > 1) {
        return false;
      }
      if (nearest.distance <= road.halfWidth + CURB_WIDTH + clearance) {
        return true;
      }

      return road.sidewalkSides.some((side) => {
        const sideDistance = nearest.signedDistance * side;
        return (
          sideDistance >= road.halfWidth - clearance &&
          sideDistance <=
            road.halfWidth + CURB_WIDTH + SIDEWALK_WIDTH + clearance
        );
      });
    }),
  );
}

export function isOnOtherRoadAtLocal(
  roadId: string,
  x: number,
  z: number,
  clearance = 0,
): boolean {
  return roadSurfaces.some(
    (road) =>
      road.id !== roadId &&
      road.points.some((start, index) => {
        const end = road.points[index + 1];
        if (!end) {
          return false;
        }
        const nearest = nearestSegment(x, z, start, end);
        return (
          nearest.projection >= 0 &&
          nearest.projection <= 1 &&
          nearest.distance <= road.halfWidth + clearance
        );
      }),
  );
}

export function overlapsOtherPavementAtLocal(
  roadId: string,
  x: number,
  z: number,
): boolean {
  if (isOnOtherRoadAtLocal(roadId, x, z)) {
    return true;
  }

  return overlapsOtherSidewalkAtLocal(roadId, x, z);
}

export function overlapsOtherSidewalkAtLocal(
  roadId: string,
  x: number,
  z: number,
): boolean {
  return roadSurfaces.some((road) => {
    if (road.id === roadId || road.id.localeCompare(roadId) > 0) {
      return false;
    }

    return road.points.some((start, index) => {
      const end = road.points[index + 1];
      if (!end) {
        return false;
      }

      const nearest = nearestSegment(x, z, start, end);
      if (nearest.projection < 0 || nearest.projection > 1) {
        return false;
      }
      return road.sidewalkSides.some((side) => {
        const sideDistance = nearest.signedDistance * side;
        return (
          sideDistance >= road.halfWidth + CURB_WIDTH &&
          sideDistance <=
            road.halfWidth + CURB_WIDTH + SIDEWALK_WIDTH
        );
      });
    });
  });
}

export function sidewalkJunctionHeightOffsetAtLocal(
  roadId: string,
  x: number,
  z: number,
): number {
  const sourceRoad = roadSurfaces.find((road) => road.id === roadId);
  if (!sourceRoad || sourceRoad.sidewalkSides.length === 0) {
    return SIDEWALK_HEIGHT;
  }

  let sourceDirection: LocalPoint | null = null;
  let sourceSignedDistance = 0;
  let nearestSourceDistance = Infinity;
  for (let index = 0; index < sourceRoad.points.length - 1; index += 1) {
    const start = sourceRoad.points[index];
    const end = sourceRoad.points[index + 1];
    const dx = end[0] - start[0];
    const dz = end[1] - start[1];
    const length = Math.hypot(dx, dz);
    if (length < 0.001) {
      continue;
    }

    const nearest = nearestSegment(x, z, start, end);
    if (
      nearest.projection >= 0 &&
      nearest.projection <= 1 &&
      nearest.distance < nearestSourceDistance
    ) {
      nearestSourceDistance = nearest.distance;
      sourceDirection = [dx / length, dz / length];
      sourceSignedDistance = nearest.signedDistance;
    }
  }

  if (
    !sourceDirection ||
    !sourceRoad.sidewalkSides.some((side) => {
      const sideDistance = sourceSignedDistance * side;
      return (
        sideDistance >= sourceRoad.halfWidth - 0.05 &&
        sideDistance <=
          sourceRoad.halfWidth + CURB_WIDTH + SIDEWALK_WIDTH + 0.05
      );
    })
  ) {
    return SIDEWALK_HEIGHT;
  }

  let nearestJunctionClearance = Infinity;
  for (const road of roadSurfaces) {
    if (road.id === roadId) {
      continue;
    }
    for (let index = 0; index < road.points.length - 1; index += 1) {
      const start = road.points[index];
      const end = road.points[index + 1];
      const dx = end[0] - start[0];
      const dz = end[1] - start[1];
      const length = Math.hypot(dx, dz);
      if (length < 0.001) {
        continue;
      }

      const alignment = Math.abs(
        sourceDirection[0] * (dx / length) +
          sourceDirection[1] * (dz / length),
      );
      if (alignment >= 0.97) {
        continue;
      }

      const nearest = nearestSegment(x, z, start, end);
      if (nearest.projection >= 0 && nearest.projection <= 1) {
        nearestJunctionClearance = Math.min(
          nearestJunctionClearance,
          nearest.distance - road.halfWidth,
        );
      }
    }
  }

  if (!Number.isFinite(nearestJunctionClearance)) {
    return SIDEWALK_HEIGHT;
  }

  const blend = Math.min(
    1,
    Math.max(0, nearestJunctionClearance / SIDEWALK_JUNCTION_CLEARANCE),
  );
  const smoothBlend = blend * blend * (3 - 2 * blend);
  const roadLevel = ROAD_SURFACE_OFFSET + 0.004;
  return roadLevel + (SIDEWALK_HEIGHT - roadLevel) * smoothBlend;
}

export function isAtRoadJunction(
  roadId: string,
  x: number,
  z: number,
  clearance: number,
): boolean {
  const sourceRoad = roadSurfaces.find((road) => road.id === roadId);
  if (!sourceRoad) {
    return false;
  }

  let sourceDirection: LocalPoint | null = null;
  let nearestSourceDistance = Infinity;
  for (let index = 0; index < sourceRoad.points.length - 1; index += 1) {
    const start = sourceRoad.points[index];
    const end = sourceRoad.points[index + 1];
    const dx = end[0] - start[0];
    const dz = end[1] - start[1];
    const length = Math.hypot(dx, dz);
    if (length < 0.001) {
      continue;
    }
    const nearest = nearestSegment(x, z, start, end);
    if (nearest.projection < 0 || nearest.projection > 1) {
      continue;
    }
    if (nearest.distance < nearestSourceDistance) {
      nearestSourceDistance = nearest.distance;
      sourceDirection = [dx / length, dz / length];
    }
  }
  if (
    !sourceDirection ||
    nearestSourceDistance >
      sourceRoad.halfWidth + CURB_WIDTH + SIDEWALK_WIDTH
  ) {
    return false;
  }
  const direction = sourceDirection;

  return roadSurfaces.some((road) => {
    if (road.id === roadId) {
      return false;
    }

    for (let index = 0; index < road.points.length - 1; index += 1) {
      const start = road.points[index];
      const end = road.points[index + 1];
      const dx = end[0] - start[0];
      const dz = end[1] - start[1];
      const length = Math.hypot(dx, dz);
      if (length < 0.001) {
        continue;
      }
      const alignment = Math.abs(
        direction[0] * (dx / length) + direction[1] * (dz / length),
      );
      const nearest = nearestSegment(x, z, start, end);
      if (
        alignment < 0.97 &&
        nearest.projection >= 0 &&
        nearest.projection <= 1 &&
        nearest.distance <= road.halfWidth + clearance
      ) {
        return true;
      }
    }

    return false;
  });
}

export function surfaceHeightAtLocal(x: number, z: number): number {
  let surfaceOffset = 0;

  for (const road of roadSurfaces) {
    for (let index = 0; index < road.points.length - 1; index += 1) {
      const nearest = nearestSegment(
        x,
        z,
        road.points[index],
        road.points[index + 1],
      );
      if (
        nearest.projection >= 0 &&
        nearest.projection <= 1 &&
        nearest.distance <= road.halfWidth
      ) {
        surfaceOffset = Math.max(surfaceOffset, ROAD_SURFACE_OFFSET);
      }

      for (const side of road.sidewalkSides) {
        const sideDistance = nearest.signedDistance * side;
        if (
          nearest.projection >= 0 &&
          nearest.projection <= 1 &&
          sideDistance >= road.halfWidth &&
          sideDistance <=
            road.halfWidth + CURB_WIDTH + SIDEWALK_WIDTH
        ) {
          surfaceOffset = Math.max(
            surfaceOffset,
            sidewalkJunctionHeightOffsetAtLocal(road.id, x, z),
          );
        }
      }
    }
  }

  return terrainHeightAtLocal(x, z) + surfaceOffset;
}

export function roadSurfaceHeightAtLocal(x: number, z: number): number {
  const onRoad = roadSurfaces.some((road) =>
    road.points.some((start, index) => {
      const end = road.points[index + 1];
      if (!end) {
        return false;
      }

      const nearest = nearestSegment(x, z, start, end);
      return (
        nearest.projection >= 0 &&
        nearest.projection <= 1 &&
        nearest.distance <= road.halfWidth
      );
    }),
  );

  return terrainHeightAtLocal(x, z) +
    (onRoad ? ROAD_SURFACE_OFFSET : 0);
}

export function isCurbOrRaisedSidewalkAtLocal(
  x: number,
  z: number,
): boolean {
  return sidewalkSurfaces.some((road) =>
    road.points.some((start, index) => {
      const end = road.points[index + 1];
      if (!end) {
        return false;
      }

      const nearest = nearestSegment(x, z, start, end);
      if (
        nearest.projection < 0 ||
        nearest.projection > 1 ||
        overlapsOtherPavementAtLocal(road.id, x, z) ||
        isAtRoadJunction(road.id, x, z, ROAD_JUNCTION_CLEARANCE)
      ) {
        return false;
      }

      return road.sidewalkSides.some((side) => {
        const sideDistance = nearest.signedDistance * side;
        return (
          sideDistance >= road.halfWidth - 0.05 &&
          sideDistance <= road.halfWidth + CURB_WIDTH + 0.05
        );
      });
    }),
  );
}
