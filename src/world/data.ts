import rawCityMap from "./yogyakarta-city.json";
import rawElevationGrid from "./yogyakarta-elevation.json";

export type GeoPoint = [number, number];
export type LocalPoint = [number, number];
export type MapFeatureKind = "building" | "park" | "road";

export type MapFeature = {
  id: string;
  kind: MapFeatureKind;
  tags: Record<string, string>;
  coordinates: GeoPoint[];
};

type GeoBounds = {
  minlat: number;
  minlon: number;
  maxlat: number;
  maxlon: number;
};

type CityMapData = {
  area: string;
  sourceUrl: string;
  origin: { lat: number; lon: number };
  bounds: GeoBounds;
  features: MapFeature[];
};

type ElevationData = {
  dataset: string;
  sourceUrl: string;
  bounds: GeoBounds;
  rows: number;
  columns: number;
  elevations: number[];
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readNumber(record: Record<string, unknown>, key: string): number {
  const value = record[key];
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new Error(`Invalid map data: "${key}" must be a finite number.`);
  }
  return value;
}

function readString(record: Record<string, unknown>, key: string): string {
  const value = record[key];
  if (typeof value !== "string") {
    throw new Error(`Invalid map data: "${key}" must be a string.`);
  }
  return value;
}

function readBounds(value: unknown): GeoBounds {
  if (!isRecord(value)) {
    throw new Error("Invalid map data: bounds are missing.");
  }

  return {
    minlat: readNumber(value, "minlat"),
    minlon: readNumber(value, "minlon"),
    maxlat: readNumber(value, "maxlat"),
    maxlon: readNumber(value, "maxlon"),
  };
}

function parseCityMap(value: unknown): CityMapData {
  if (!isRecord(value) || !Array.isArray(value.features)) {
    throw new Error("Invalid OpenStreetMap data.");
  }
  if (!isRecord(value.origin)) {
    throw new Error("Invalid OpenStreetMap data: origin is missing.");
  }

  const features = value.features.map((entry): MapFeature => {
    if (!isRecord(entry) || !Array.isArray(entry.coordinates)) {
      throw new Error("Invalid OpenStreetMap feature.");
    }

    const kind = entry.kind;
    if (kind !== "building" && kind !== "park" && kind !== "road") {
      throw new Error("Invalid OpenStreetMap feature kind.");
    }
    if (typeof entry.id !== "string" || !isRecord(entry.tags)) {
      throw new Error("Invalid OpenStreetMap feature properties.");
    }

    const tags: Record<string, string> = {};
    for (const [key, tagValue] of Object.entries(entry.tags)) {
      if (typeof tagValue !== "string") {
        throw new Error("Invalid OpenStreetMap feature tag.");
      }
      tags[key] = tagValue;
    }

    const coordinates = entry.coordinates.map((point): GeoPoint => {
      if (
        !Array.isArray(point) ||
        typeof point[0] !== "number" ||
        typeof point[1] !== "number" ||
        !Number.isFinite(point[0]) ||
        !Number.isFinite(point[1])
      ) {
        throw new Error("Invalid OpenStreetMap feature coordinate.");
      }
      return [point[0], point[1]];
    });

    return { id: entry.id, kind, tags, coordinates };
  });

  return {
    area: readString(value, "area"),
    sourceUrl: readString(value, "sourceUrl"),
    origin: {
      lat: readNumber(value.origin, "lat"),
      lon: readNumber(value.origin, "lon"),
    },
    bounds: readBounds(value.bounds),
    features,
  };
}

function parseElevationData(value: unknown): ElevationData {
  if (!isRecord(value) || !Array.isArray(value.elevations)) {
    throw new Error("Invalid SRTM elevation data.");
  }

  const rows = readNumber(value, "rows");
  const columns = readNumber(value, "columns");
  const elevations = value.elevations.map((sample) => {
    if (typeof sample !== "number" || !Number.isFinite(sample)) {
      throw new Error("Invalid SRTM elevation sample.");
    }
    return sample;
  });

  if (
    !Number.isInteger(rows) ||
    !Number.isInteger(columns) ||
    rows < 2 ||
    columns < 2 ||
    elevations.length !== rows * columns
  ) {
    throw new Error("Invalid SRTM elevation grid dimensions.");
  }

  return {
    dataset: readString(value, "dataset"),
    sourceUrl: readString(value, "sourceUrl"),
    bounds: readBounds(value.bounds),
    rows,
    columns,
    elevations,
  };
}

export const cityMap = parseCityMap(rawCityMap);
export const elevationGrid = parseElevationData(rawElevationGrid);

const METERS_PER_DEGREE = 111_320;
const LONGITUDE_SCALE = Math.cos((cityMap.origin.lat * Math.PI) / 180);
const originElevation =
  elevationGrid.elevations[
    Math.floor(elevationGrid.rows / 2) * elevationGrid.columns +
      Math.floor(elevationGrid.columns / 2)
  ];

export function projectCoordinate([longitude, latitude]: GeoPoint): LocalPoint {
  return [
    (longitude - cityMap.origin.lon) * METERS_PER_DEGREE * LONGITUDE_SCALE,
    -(latitude - cityMap.origin.lat) * METERS_PER_DEGREE,
  ];
}

export function elevationAt(latitude: number, longitude: number): number {
  const { bounds } = elevationGrid;
  const column = Math.max(
    0,
    Math.min(
      elevationGrid.columns - 1,
      ((longitude - bounds.minlon) / (bounds.maxlon - bounds.minlon)) *
        (elevationGrid.columns - 1),
    ),
  );
  const row = Math.max(
    0,
    Math.min(
      elevationGrid.rows - 1,
      ((latitude - bounds.minlat) / (bounds.maxlat - bounds.minlat)) *
        (elevationGrid.rows - 1),
    ),
  );
  const left = Math.floor(column);
  const right = Math.min(elevationGrid.columns - 1, left + 1);
  const bottom = Math.floor(row);
  const top = Math.min(elevationGrid.rows - 1, bottom + 1);
  const horizontal = column - left;
  const vertical = row - bottom;
  const at = (sampleRow: number, sampleColumn: number) =>
    elevationGrid.elevations[
      sampleRow * elevationGrid.columns + sampleColumn
    ];
  const south =
    at(bottom, left) * (1 - horizontal) + at(bottom, right) * horizontal;
  const north =
    at(top, left) * (1 - horizontal) + at(top, right) * horizontal;

  return south * (1 - vertical) + north * vertical;
}

export function terrainHeightAtLocal(x: number, z: number): number {
  const latitude = cityMap.origin.lat - z / METERS_PER_DEGREE;
  const longitude =
    cityMap.origin.lon + x / (METERS_PER_DEGREE * LONGITUDE_SCALE);
  const { bounds, rows, columns, elevations } = elevationGrid;
  const column = Math.max(
    0,
    Math.min(
      columns - 1,
      ((longitude - bounds.minlon) / (bounds.maxlon - bounds.minlon)) *
        (columns - 1),
    ),
  );
  const row = Math.max(
    0,
    Math.min(
      rows - 1,
      ((latitude - bounds.minlat) / (bounds.maxlat - bounds.minlat)) *
        (rows - 1),
    ),
  );
  const west = Math.min(columns - 2, Math.floor(column));
  const south = Math.min(rows - 2, Math.floor(row));
  const horizontal = column - west;
  const vertical = row - south;
  const southWest = elevations[south * columns + west];
  const southEast = elevations[south * columns + west + 1];
  const northWest = elevations[(south + 1) * columns + west];
  const northEast = elevations[(south + 1) * columns + west + 1];
  const elevation =
    horizontal + vertical <= 1
      ? southWest * (1 - horizontal - vertical) +
        southEast * horizontal +
        northWest * vertical
      : southEast * (1 - vertical) +
        northEast * (horizontal + vertical - 1) +
        northWest * (1 - horizontal);

  return elevation - originElevation;
}

const northWest = projectCoordinate([
  cityMap.bounds.minlon,
  cityMap.bounds.maxlat,
]);
const southEast = projectCoordinate([
  cityMap.bounds.maxlon,
  cityMap.bounds.minlat,
]);

export const worldBounds = {
  minX: northWest[0],
  maxX: southEast[0],
  minZ: northWest[1],
  maxZ: southEast[1],
};

type BuildingCollider = {
  points: LocalPoint[];
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
};

const buildingColliders: BuildingCollider[] = cityMap.features
  .filter((feature) => feature.kind === "building")
  .map((feature) => {
    const points = feature.coordinates
      .slice(0, -1)
      .map((coordinate) => projectCoordinate(coordinate));
    const xs = points.map(([x]) => x);
    const zs = points.map(([, z]) => z);

    return {
      points,
      minX: Math.min(...xs),
      maxX: Math.max(...xs),
      minZ: Math.min(...zs),
      maxZ: Math.max(...zs),
    };
  });

function isInsidePolygon(x: number, z: number, points: LocalPoint[]): boolean {
  let inside = false;
  for (let current = 0, previous = points.length - 1; current < points.length; previous = current++) {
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

export function isBlockedAt(x: number, z: number): boolean {
  const radius = 0.3;
  if (
    x < worldBounds.minX + radius ||
    x > worldBounds.maxX - radius ||
    z < worldBounds.minZ + radius ||
    z > worldBounds.maxZ - radius
  ) {
    return true;
  }

  const probes: LocalPoint[] = [
    [x, z],
    [x - radius, z],
    [x + radius, z],
    [x, z - radius],
    [x, z + radius],
  ];

  return buildingColliders.some(
    (building) =>
      x + radius >= building.minX &&
      x - radius <= building.maxX &&
      z + radius >= building.minZ &&
      z - radius <= building.maxZ &&
      probes.some(([probeX, probeZ]) =>
        isInsidePolygon(probeX, probeZ, building.points),
      ),
  );
}
