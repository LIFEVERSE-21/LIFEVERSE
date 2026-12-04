import {
  BoxGeometry,
  BufferGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  Float32BufferAttribute,
  Matrix4,
  Quaternion,
  SphereGeometry,
  Vector3,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

export const FLOOR_HEIGHT = 3.2;
export const BUILDING_VARIANTS_PER_STYLE = 3;

export const BUILDING_STYLES = [
  "shophouse",
  "warung",
  "kampung",
  "joglo",
  "villa",
  "apartment",
  "office",
  "school",
  "hotel",
  "warehouse",
  "hospital",
  "mosque",
] as const;

export type BuildingStyle = (typeof BUILDING_STYLES)[number];
export type GeometrySlot = "surface" | "brick" | "glass" | "door";
export type BuildingPart = "ground" | "upper" | "roof";

export type BuildingGeometrySet = Record<GeometrySlot, BufferGeometry | null>;

export type BuildingArchetype = {
  key: string;
  style: BuildingStyle;
  variant: number;
  width: number;
  depth: number;
  roofHeight: number;
  door: {
    centerX: number;
    hinge: { x: number; y: number; z: number };
    height: number;
    width: number;
  };
  parts: Record<BuildingPart, BuildingGeometrySet>;
};

type RoofStyle = "flat" | "gable" | "hip" | "joglo" | "shed" | "dome";
type GroundStyle = "retail" | "home" | "civic" | "warehouse";

type StyleDefinition = {
  style: BuildingStyle;
  width: number;
  depth: number;
  roof: RoofStyle;
  ground: GroundStyle;
  windowCount: number;
  balcony?: boolean;
  columns?: boolean;
  brickBase?: boolean;
  awning?: boolean;
};

const styleDefinitions: StyleDefinition[] = [
  { style: "shophouse", width: 10, depth: 8, roof: "flat", ground: "retail", windowCount: 3, balcony: true, brickBase: true },
  { style: "warung", width: 8, depth: 7, roof: "gable", ground: "retail", windowCount: 2, awning: true, columns: true },
  { style: "kampung", width: 9, depth: 8, roof: "gable", ground: "home", windowCount: 3, columns: true },
  { style: "joglo", width: 12, depth: 10, roof: "joglo", ground: "home", windowCount: 4, columns: true },
  { style: "villa", width: 14, depth: 12, roof: "hip", ground: "home", windowCount: 4, balcony: true, columns: true },
  { style: "apartment", width: 18, depth: 12, roof: "flat", ground: "civic", windowCount: 4, balcony: true },
  { style: "office", width: 18, depth: 14, roof: "flat", ground: "civic", windowCount: 4 },
  { style: "school", width: 22, depth: 13, roof: "hip", ground: "civic", windowCount: 5, columns: true },
  { style: "hotel", width: 20, depth: 15, roof: "flat", ground: "civic", windowCount: 5, balcony: true },
  { style: "warehouse", width: 24, depth: 18, roof: "shed", ground: "warehouse", windowCount: 3 },
  { style: "hospital", width: 24, depth: 17, roof: "flat", ground: "civic", windowCount: 5 },
  { style: "mosque", width: 17, depth: 17, roof: "dome", ground: "civic", windowCount: 4, columns: true },
];

const wallPalette = [
  "#e4d7bf",
  "#d9c8a9",
  "#e8dfd1",
  "#d8d9cf",
  "#d4c3b1",
  "#dfe5df",
  "#d9c9b8",
  "#e6d9c5",
  "#cbd2cf",
  "#e0d8c8",
  "#d4cabe",
  "#e9e3d5",
];
const trimPalette = [
  "#f2eadc",
  "#c4a878",
  "#e1d7c7",
  "#8b887c",
  "#b8a18b",
  "#ece8da",
  "#766d61",
  "#d0bfa5",
  "#9a9b91",
  "#e0d6c6",
  "#b5aa9a",
  "#d9d4c8",
];
const roofPalette = [
  "#914f3e",
  "#6a6660",
  "#8a5946",
  "#5d6660",
  "#a35f45",
  "#77766e",
  "#75483d",
  "#8c6b4d",
  "#62645f",
  "#596365",
  "#a46548",
  "#6c625a",
];
const woodPalette = ["#684a32", "#79573a", "#594332", "#866246", "#5a493b", "#76543a"];
const brickPalette = ["#a46b55", "#936047", "#aa775e", "#8c5947", "#ad8066", "#986f59"];

type GeometryBuckets = Record<GeometrySlot, BufferGeometry[]>;

function createBuckets(): GeometryBuckets {
  return { surface: [], brick: [], glass: [], door: [] };
}

function tintGeometry(geometry: BufferGeometry, color: string) {
  const tint = new Color(color);
  const vertexCount = geometry.getAttribute("position").count;
  const colors = new Float32Array(vertexCount * 3);
  for (let index = 0; index < vertexCount; index += 1) {
    colors[index * 3] = tint.r;
    colors[index * 3 + 1] = tint.g;
    colors[index * 3 + 2] = tint.b;
  }
  geometry.setAttribute("color", new Float32BufferAttribute(colors, 3));
}

function addGeometry(
  buckets: GeometryBuckets,
  slot: GeometrySlot,
  geometry: BufferGeometry,
  color: string,
  position: Vector3,
  rotation = new Quaternion(),
) {
  geometry.applyMatrix4(new Matrix4().compose(position, rotation, new Vector3(1, 1, 1)));
  tintGeometry(geometry, color);
  buckets[slot].push(geometry);
}

function addBox(
  buckets: GeometryBuckets,
  slot: GeometrySlot,
  color: string,
  x: number,
  y: number,
  z: number,
  width: number,
  height: number,
  depth: number,
  rotation?: Quaternion,
) {
  addGeometry(
    buckets,
    slot,
    new BoxGeometry(width, height, depth),
    color,
    new Vector3(x, y, z),
    rotation,
  );
}

function addTriangle(
  buckets: GeometryBuckets,
  points: [Vector3, Vector3, Vector3],
  color: string,
) {
  const vertices = [
    ...points[0].toArray(),
    ...points[1].toArray(),
    ...points[2].toArray(),
    ...points[2].toArray(),
    ...points[1].toArray(),
    ...points[0].toArray(),
  ];
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(vertices, 3));
  geometry.setAttribute(
    "uv",
    new Float32BufferAttribute([0, 0, 1, 0, 0.5, 1, 0.5, 1, 1, 0, 0, 0], 2),
  );
  geometry.setIndex([0, 1, 2, 3, 4, 5]);
  geometry.computeVertexNormals();
  tintGeometry(geometry, color);
  buckets.surface.push(geometry);
}

function finishBuckets(buckets: GeometryBuckets): BuildingGeometrySet {
  const finish = (items: BufferGeometry[]): BufferGeometry | null => {
    if (items.length === 0) {
      return null;
    }
    const merged = mergeGeometries(items, false);
    if (!merged) {
      throw new Error("Unable to merge procedural building geometry.");
    }
    items.forEach((geometry) => geometry.dispose());
    merged.computeBoundingSphere();
    return merged;
  };

  return {
    surface: finish(buckets.surface),
    brick: finish(buckets.brick),
    glass: finish(buckets.glass),
    door: finish(buckets.door),
  };
}

type Opening = {
  x: number;
  width: number;
  bottom: number;
  height: number;
  kind: "door" | "window" | "roller";
};

function addFacade(
  buckets: GeometryBuckets,
  openings: Opening[],
  width: number,
  floorHeight: number,
  frontZ: number,
  wallColor: string,
  trimColor: string,
  woodColor: string,
) {
  const wallThickness = 0.2;
  const xCuts = [
    -width / 2,
    width / 2,
    ...openings.flatMap(({ x, width: openingWidth }) => [
      x - openingWidth / 2,
      x + openingWidth / 2,
    ]),
  ]
    .map((value) => Math.max(-width / 2, Math.min(width / 2, value)))
    .sort((left, right) => left - right)
    .filter((value, index, values) => index === 0 || value - values[index - 1] > 0.001);
  const yCuts = [0, floorHeight, ...openings.flatMap(({ bottom, height }) => [bottom, bottom + height])]
    .map((value) => Math.max(0, Math.min(floorHeight, value)))
    .sort((left, right) => left - right)
    .filter((value, index, values) => index === 0 || value - values[index - 1] > 0.001);

  for (let xIndex = 0; xIndex < xCuts.length - 1; xIndex += 1) {
    const left = xCuts[xIndex];
    const right = xCuts[xIndex + 1];
    for (let yIndex = 0; yIndex < yCuts.length - 1; yIndex += 1) {
      const bottom = yCuts[yIndex];
      const top = yCuts[yIndex + 1];
      const centerX = (left + right) / 2;
      const centerY = (bottom + top) / 2;
      const insideOpening = openings.some(
        ({ x, width: openingWidth, bottom: openingBottom, height }) =>
          centerX > x - openingWidth / 2 &&
          centerX < x + openingWidth / 2 &&
          centerY > openingBottom &&
          centerY < openingBottom + height,
      );
      if (!insideOpening) {
        addBox(
          buckets,
          "surface",
          wallColor,
          centerX,
          centerY,
          frontZ,
          right - left,
          top - bottom,
          wallThickness,
        );
      }
    }
  }

  openings.forEach((opening) => {
    const { x, width: openingWidth, bottom, height, kind } = opening;
    const centerY = bottom + height / 2;
    const frame = 0.09;
    const paneZ = frontZ + wallThickness * 0.62;

    if (kind === "window") {
      addBox(buckets, "glass", "#9db8c0", x, centerY, paneZ, openingWidth - frame * 1.5, height - frame * 1.5, 0.045);
    } else if (kind === "roller") {
      addBox(buckets, "surface", "#70736d", x, centerY, paneZ, openingWidth - 0.12, height - 0.08, 0.09);
      const slatCount = Math.max(5, Math.floor(height / 0.22));
      for (let index = 1; index < slatCount; index += 1) {
        const slatY = bottom + (height * index) / slatCount;
        addBox(buckets, "surface", "#a9aaa3", x, slatY, paneZ + 0.052, openingWidth - 0.16, 0.025, 0.025);
      }
    } else {
      addBox(buckets, "door", woodColor, x, centerY, paneZ, openingWidth - frame * 1.5, height - 0.06, 0.1);
      const panelHeight = Math.max(0.35, height * 0.34);
      addBox(buckets, "door", trimColor, x, bottom + height * 0.64, paneZ + 0.06, openingWidth * 0.62, panelHeight, 0.025);
      addBox(buckets, "door", "#c5a36d", x + openingWidth * 0.32, centerY, paneZ + 0.09, 0.055, 0.055, 0.055);
    }

    addBox(buckets, "surface", trimColor, x - openingWidth / 2 + frame / 2, centerY, paneZ + 0.04, frame, height + frame, 0.1);
    addBox(buckets, "surface", trimColor, x + openingWidth / 2 - frame / 2, centerY, paneZ + 0.04, frame, height + frame, 0.1);
    addBox(buckets, "surface", trimColor, x, bottom + frame / 2, paneZ + 0.04, openingWidth, frame, 0.1);
    addBox(buckets, "surface", trimColor, x, bottom + height - frame / 2, paneZ + 0.04, openingWidth, frame, 0.1);

    if (kind === "window" && openingWidth > 1.6) {
      const mullionCount = openingWidth > 2.8 ? 2 : 1;
      for (let index = 1; index <= mullionCount; index += 1) {
        const mullionX = x - openingWidth / 2 + (openingWidth * index) / (mullionCount + 1);
        addBox(buckets, "surface", trimColor, mullionX, centerY, paneZ + 0.055, 0.045, height - frame * 1.5, 0.08);
      }
    }

  });
}

function floorOpenings(
  definition: StyleDefinition,
  width: number,
  variant: number,
  part: "ground" | "upper",
): Opening[] {
  if (part === "ground") {
    if (definition.ground === "warehouse") {
      return [
        { x: 0, width: width * 0.54, bottom: 0.05, height: 2.65, kind: "roller" },
        { x: width * 0.35, width: 1.25, bottom: 0.1, height: 2.2, kind: "door" },
      ];
    }
    if (definition.ground === "retail") {
      return [
        { x: -width * 0.26, width: 1.05, bottom: 0.05, height: 2.25, kind: "door" },
        { x: width * 0.23, width: width * 0.43, bottom: 0.35, height: 2.05, kind: "window" },
      ];
    }
    const count = definition.windowCount;
    const windowWidth = Math.min(1.75, width / (count + 1) * 0.62);
    const windows = Array.from({ length: count }, (_, index) => {
      const x = -width / 2 + (width * (index + 1)) / (count + 1);
      return { x, width: windowWidth, bottom: 0.82, height: 1.45, kind: "window" as const };
    }).filter(({ x }) => Math.abs(x) > 1.15);
    return [
      { x: variant % 2 === 0 ? -width * 0.22 : 0, width: 1.05, bottom: 0.05, height: 2.2, kind: "door" },
      ...windows,
    ];
  }

  if (definition.style === "office") {
    return [{ x: 0, width: width * 0.79, bottom: 0.48, height: 2.18, kind: "window" }];
  }

  const count = Math.max(2, definition.windowCount + (variant === 2 ? 1 : 0));
  const windowWidth = Math.min(
    definition.style === "school" ? 2.2 : 1.42,
    width / (count + 1) * 0.62,
  );
  return Array.from({ length: count }, (_, index) => ({
    x: -width / 2 + (width * (index + 1)) / (count + 1),
    width: windowWidth,
    bottom: definition.style === "school" ? 0.72 : 0.86,
    height: definition.style === "school" ? 1.55 : 1.36,
    kind: "window" as const,
  }));
}

function buildFloor(
  definition: StyleDefinition,
  variant: number,
  width: number,
  depth: number,
  part: "ground" | "upper",
  colors: { wall: string; trim: string; wood: string; brick: string },
): BuildingGeometrySet {
  const buckets = createBuckets();
  const wallThickness = 0.22;
  const frontZ = depth / 2 - wallThickness / 2;
  const floorColor = "#b9b5a9";

  addBox(buckets, "surface", floorColor, 0, 0.08, 0, width, 0.16, depth);
  addBox(buckets, "surface", colors.wall, 0, FLOOR_HEIGHT - 0.08, 0, width, 0.16, depth);
  addBox(buckets, "surface", colors.wall, 0, FLOOR_HEIGHT / 2, -depth / 2 + wallThickness / 2, width, FLOOR_HEIGHT, wallThickness);
  addBox(buckets, "surface", colors.wall, -width / 2 + wallThickness / 2, FLOOR_HEIGHT / 2, 0, wallThickness, FLOOR_HEIGHT, depth);
  addBox(buckets, "surface", colors.wall, width / 2 - wallThickness / 2, FLOOR_HEIGHT / 2, 0, wallThickness, FLOOR_HEIGHT, depth);

  const openings = floorOpenings(definition, width, variant, part);
  addFacade(
    buckets,
    openings,
    width,
    FLOOR_HEIGHT,
    frontZ,
    colors.wall,
    colors.trim,
    colors.wood,
  );

  if (definition.brickBase && part === "ground") {
    addBox(buckets, "brick", colors.brick, 0, 0.22, -depth / 2 + wallThickness + 0.02, width - wallThickness * 2, 0.3, 0.06);
    addBox(buckets, "brick", colors.brick, -width / 2 + 0.16, 0.22, 0, 0.12, 0.3, depth - wallThickness * 2);
    addBox(buckets, "brick", colors.brick, width / 2 - 0.16, 0.22, 0, 0.12, 0.3, depth - wallThickness * 2);
  }

  if (definition.columns && part === "ground") {
    const columnColor = colors.trim;
    const columnRadius = definition.style === "joglo" ? 0.2 : 0.13;
    [-1, 1].forEach((side) => {
      const column = new CylinderGeometry(columnRadius, columnRadius * 1.12, FLOOR_HEIGHT * 0.82, 8, 1);
      const columnZ = depth / 2 - columnRadius - 0.12;
      addGeometry(
        buckets,
        "surface",
        column,
        columnColor,
        new Vector3(side * width * 0.31, FLOOR_HEIGHT * 0.42, columnZ),
      );
      addBox(buckets, "surface", colors.trim, side * width * 0.31, 0.14, columnZ, columnRadius * 2.4, 0.2, columnRadius * 2.4);
    });
  }

  if (definition.awning && part === "ground") {
    addBox(buckets, "surface", variant === 1 ? "#b7573e" : "#b98c52", 0, 2.48, depth / 2 - 0.5, width * 0.78, 0.14, 0.76);
    addBox(buckets, "surface", colors.trim, 0, 2.35, depth / 2 - 0.05, width * 0.78, 0.12, 0.08);
  }

  if (definition.balcony && part === "upper") {
    const balconyWidth = width * (definition.style === "apartment" ? 0.82 : 0.72);
    const balconyZ = depth / 2 - 0.54;
    const railingZ = depth / 2 - 0.05;
    addBox(buckets, "surface", "#bcb7aa", 0, 0.26, balconyZ, balconyWidth, 0.16, 0.86);
    addBox(buckets, "surface", colors.trim, 0, 0.93, railingZ, balconyWidth, 0.09, 0.08);
    addBox(buckets, "surface", colors.trim, 0, 0.43, railingZ, balconyWidth, 0.08, 0.08);
    const posts = Math.max(5, Math.floor(balconyWidth / 0.75));
    for (let index = 0; index <= posts; index += 1) {
      const x = -balconyWidth / 2 + (balconyWidth * index) / posts;
      addBox(buckets, "surface", colors.trim, x, 0.67, railingZ, 0.045, 0.52, 0.06);
    }
  }

  if (definition.ground === "retail" && part === "ground") {
    addBox(buckets, "surface", colors.trim, 0, FLOOR_HEIGHT - 0.36, frontZ + 0.04, width * 0.92, 0.16, 0.12);
  }

  if (part === "upper" && variant === 1 && definition.style !== "office") {
    const unitCount = Math.min(3, Math.max(1, Math.floor(width / 6)));
    for (let index = 0; index < unitCount; index += 1) {
      const x = -width * 0.34 + (width * 0.68 * index) / Math.max(1, unitCount - 1);
      addBox(buckets, "surface", "#a9aca6", x, 0.55, depth / 2 - 0.18, 0.7, 0.42, 0.12);
      addBox(buckets, "surface", colors.trim, x, 0.76, depth / 2 - 0.09, 0.74, 0.05, 0.04);
    }
  }

  if (part === "upper" && definition.style !== "office") {
    addBox(buckets, "surface", colors.trim, 0, 0.16, depth / 2 - 0.05, width - 0.2, 0.08, 0.08);
  }

  return finishBuckets(buckets);
}

function addGable(
  buckets: GeometryBuckets,
  width: number,
  depth: number,
  eaveHeight: number,
  rise: number,
  color: string,
) {
  [-1, 1].forEach((side) => {
    const z = side * (depth / 2 - 0.07);
    const points: [Vector3, Vector3, Vector3] =
      side > 0
        ? [
            new Vector3(-width / 2, eaveHeight, z),
            new Vector3(width / 2, eaveHeight, z),
            new Vector3(0, eaveHeight + rise, z),
          ]
        : [
            new Vector3(width / 2, eaveHeight, z),
            new Vector3(-width / 2, eaveHeight, z),
            new Vector3(0, eaveHeight + rise, z),
          ];
    addTriangle(buckets, points, color);
  });
}

function addGableRoof(
  buckets: GeometryBuckets,
  width: number,
  depth: number,
  roofColor: string,
  wallColor: string,
  pitch = 0.48,
) {
  const slopeLength = depth / 2 + 0.18;
  const eave = 0.34;
  const rise = slopeLength * Math.sin(pitch);

  [-1, 1].forEach((side) => {
    const rotation = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), side * pitch);
    addBox(
      buckets,
      "surface",
      roofColor,
      0,
      eave + rise / 2,
      side * (slopeLength * Math.cos(pitch) / 2),
      width + 0.24,
      0.16,
      slopeLength,
      rotation,
    );
  });
  addGable(buckets, width, depth, eave, rise, wallColor);
}

function addHipRoof(
  buckets: GeometryBuckets,
  width: number,
  depth: number,
  roofColor: string,
  centerY = 0.72,
  scale = 1,
) {
  const pitch = 0.43;
  const slopeX = width * scale / 2 + 0.12;
  const slopeZ = depth * scale / 2 + 0.12;
  const heightX = slopeX * Math.sin(pitch);
  const heightZ = slopeZ * Math.sin(pitch);
  const alongZ = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), pitch);
  const alongZBack = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -pitch);
  addBox(buckets, "surface", roofColor, 0, centerY + heightZ / 2, slopeZ * Math.cos(pitch) / 2, width * scale + 0.24, 0.16, slopeZ, alongZ);
  addBox(buckets, "surface", roofColor, 0, centerY + heightZ / 2, -slopeZ * Math.cos(pitch) / 2, width * scale + 0.24, 0.16, slopeZ, alongZBack);
  const alongXRight = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), -pitch);
  const alongXLeft = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), pitch);
  addBox(buckets, "surface", roofColor, slopeX * Math.cos(pitch) / 2, centerY + heightX / 2, 0, slopeX, 0.16, depth * scale + 0.24, alongXRight);
  addBox(buckets, "surface", roofColor, -slopeX * Math.cos(pitch) / 2, centerY + heightX / 2, 0, slopeX, 0.16, depth * scale + 0.24, alongXLeft);
}

function buildRoof(
  definition: StyleDefinition,
  variant: number,
  width: number,
  depth: number,
  roofColor: string,
  wallColor: string,
  trimColor: string,
): { geometry: BuildingGeometrySet; height: number } {
  const buckets = createBuckets();
  const roofStyle =
    definition.roof === "gable" && variant === 2
      ? "hip"
      : definition.roof === "flat" && variant === 2
        ? "hip"
        : definition.roof;
  let height = 1.3;

  if (roofStyle === "gable") {
    height = 2.85;
    addGableRoof(buckets, width, depth, roofColor, wallColor, variant === 1 ? 0.56 : 0.45);
  } else if (roofStyle === "hip") {
    height = 2.2;
    addHipRoof(buckets, width, depth, roofColor, 0.28);
  } else if (roofStyle === "joglo") {
    height = 3.4;
    addHipRoof(buckets, width * 0.95, depth * 0.95, roofColor, 0.28, 1);
    addHipRoof(buckets, width * 0.66, depth * 0.66, variant === 1 ? "#77553c" : roofColor, 1.03, 1);
    addHipRoof(buckets, width * 0.39, depth * 0.39, trimColor, 1.76, 1);
  } else if (roofStyle === "shed") {
    height = 2.5;
    addBox(
      buckets,
      "surface",
      roofColor,
      0,
      1.06,
      0,
      width + 0.2,
      0.16,
      depth + 0.2,
      new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), 0.16),
    );
    for (let index = -1; index <= 1; index += 1) {
      addBox(buckets, "surface", trimColor, index * width * 0.23, 1.4, -depth * 0.22, 0.18, 0.44, 0.16);
    }
  } else if (roofStyle === "dome") {
    height = 3.5;
    addBox(buckets, "surface", "#c9c1b2", 0, 0.12, 0, width, 0.24, depth);
    const dome = new SphereGeometry(1, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2);
    dome.scale(width * 0.2, 1.25, depth * 0.2);
    addGeometry(buckets, "surface", dome, roofColor, new Vector3(0, 0.34, 0));
    const minaretX = width * 0.4;
    const minaretZ = -depth * 0.36;
    const shaft = new CylinderGeometry(0.22, 0.28, 2.65, 10, 1);
    addGeometry(buckets, "surface", shaft, wallColor, new Vector3(minaretX, 1.45, minaretZ));
    const cap = new ConeGeometry(0.34, 0.65, 10);
    addGeometry(buckets, "surface", cap, roofColor, new Vector3(minaretX, 3.06, minaretZ));
  } else {
    addBox(buckets, "surface", roofColor, 0, 0.12, 0, width + 0.2, 0.24, depth + 0.2);
    addBox(buckets, "surface", trimColor, 0, 0.55, depth / 2 - 0.1, width + 0.1, 0.72, 0.2);
    addBox(buckets, "surface", trimColor, 0, 0.55, -depth / 2 + 0.1, width + 0.1, 0.72, 0.2);
    const tank = new CylinderGeometry(0.42, 0.46, 0.92, 12, 1);
    addGeometry(buckets, "surface", tank, "#b8c5c6", new Vector3(-width * 0.28, 0.96, -depth * 0.22));
    if (variant === 1) {
      const vent = new CylinderGeometry(0.16, 0.2, 0.8, 8, 1);
      addGeometry(buckets, "surface", vent, "#6e7774", new Vector3(width * 0.28, 0.9, depth * 0.2));
    }
  }

  return { geometry: finishBuckets(buckets), height };
}

export function createBuildingCatalog(): BuildingArchetype[] {
  return styleDefinitions.flatMap((definition, styleIndex) =>
    Array.from({ length: BUILDING_VARIANTS_PER_STYLE }, (_, variant) => {
      const width = definition.width * (variant === 0 ? 0.96 : variant === 1 ? 1.04 : 1);
      const depth = definition.depth * (variant === 0 ? 1.02 : variant === 2 ? 0.94 : 1);
      const wallColor = wallPalette[(styleIndex * 3 + variant) % wallPalette.length];
      const trimColor = trimPalette[(styleIndex + variant * 3) % trimPalette.length];
      const roofColor = roofPalette[(styleIndex * 2 + variant) % roofPalette.length];
      const woodColor = woodPalette[(styleIndex + variant) % woodPalette.length];
      const brickColor = brickPalette[(styleIndex + variant * 2) % brickPalette.length];

      const colors = { wall: wallColor, trim: trimColor, wood: woodColor, brick: brickColor };
      const roof = buildRoof(
        definition,
        variant,
        width,
        depth,
        roofColor,
        wallColor,
        trimColor,
      );
      const doorOpening = floorOpenings(
        definition,
        width,
        variant,
        "ground",
      ).find((opening) => opening.kind === "door");
      if (!doorOpening) {
        throw new Error(`Building style ${definition.style} has no ground door.`);
      }
      const doorFrame = 0.09;
      const doorPaneZ = depth / 2 - 0.22 / 2 + 0.22 * 0.62;
      const doorHinge = {
        x:
          doorOpening.x -
          (doorOpening.width - doorFrame * 1.5) / 2,
        y: doorOpening.bottom + doorOpening.height / 2,
        z: doorPaneZ,
      };

      return {
        key: `${definition.style}-${variant + 1}`,
        style: definition.style,
        variant,
        width,
        depth,
        roofHeight: roof.height,
        door: {
          centerX: doorOpening.x,
          hinge: doorHinge,
          height: doorOpening.height,
          width: doorOpening.width,
        },
        parts: {
          ground: buildFloor(definition, variant, width, depth, "ground", colors),
          upper: buildFloor(definition, variant, width, depth, "upper", colors),
          roof: roof.geometry,
        },
      };
    }),
  );
}
