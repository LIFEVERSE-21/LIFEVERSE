import {
  Component,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MutableRefObject,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { Canvas, useFrame, useLoader, useThree } from "@react-three/fiber";
import {
  Box3,
  Bone,
  Group,
  Quaternion,
  SkinnedMesh,
  Vector3,
  type Object3D,
} from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { clone as cloneSkinnedModel } from "three/addons/utils/SkeletonUtils.js";
import type { Locale } from "./i18n";
import { translations } from "./i18n";
import type { SampleBuildingTarget } from "./world/BuildingModels";
import YogyakartaWorld from "./world/YogyakartaWorld";
import { isBlockedAt } from "./world/data";
import {
  isCurbOrRaisedSidewalkAtLocal,
  surfaceHeightAtLocal,
} from "./world/surfaces";
import {
  isBlockedInsideHouse,
  isNearHouseInteriorDoor,
} from "./world/HouseInterior";

type MovementInput = {
  x: number;
  y: number;
  sprint: boolean;
  interact: boolean;
};

type VehicleButtonControl = "accelerate" | "brake" | "reverse" | "left" | "right";

type VehicleControls = Record<VehicleButtonControl, boolean> & {
  keyX: number;
  keyY: number;
};

type GameScreenProps = {
  locale: Locale;
  onBack: () => void;
};

type PlayerProps = {
  input: MutableRefObject<MovementInput>;
  vehicleControls: MutableRefObject<VehicleControls>;
  cameraYaw: MutableRefObject<number>;
  cameraPitch: MutableRefObject<number>;
  cameraDistance: MutableRefObject<number>;
  houseTarget: SampleBuildingTarget | null;
  houseDoorOpen: boolean;
  interiorActive: boolean;
  interactionRequested: MutableRefObject<boolean>;
  onHouseDoorOpenChange: (open: boolean) => void;
  onInteriorActiveChange: (active: boolean) => void;
  onInteractionAvailabilityChange: (available: boolean) => void;
  onVehicleAvailabilityChange: (available: boolean) => void;
  onVehicleDrivingChange: (driving: boolean) => void;
  onLoaded: () => void;
};

type PlayerPoseBones = {
  leftShoulder: Bone;
  rightShoulder: Bone;
  leftUpperLeg: Bone;
  rightUpperLeg: Bone;
  leftLowerLeg: Bone;
  rightLowerLeg: Bone;
};

type PlayerBindPose = {
  leftShoulder: Quaternion;
  rightShoulder: Quaternion;
  leftUpperLeg: Quaternion;
  rightUpperLeg: Quaternion;
  leftLowerLeg: Quaternion;
  rightLowerLeg: Quaternion;
};

type SceneErrorBoundaryProps = {
  children: ReactNode;
  fallback: ReactNode;
};

type SceneErrorBoundaryState = {
  hasError: boolean;
};

class SceneErrorBoundary extends Component<
  SceneErrorBoundaryProps,
  SceneErrorBoundaryState
> {
  state: SceneErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): SceneErrorBoundaryState {
    return { hasError: true };
  }

  render() {
    return this.state.hasError ? this.props.fallback : this.props.children;
  }
}

function getSkinnedMesh(root: Object3D): SkinnedMesh {
  let skinnedMesh: SkinnedMesh | null = null;
  root.traverse((object) => {
    if (!skinnedMesh && object instanceof SkinnedMesh) {
      skinnedMesh = object;
    }
  });

  if (!skinnedMesh) {
    throw new Error("The character asset does not contain a skinned mesh.");
  }

  return skinnedMesh;
}

function getPoseBones(skeletonMesh: SkinnedMesh): PlayerPoseBones {
  const bone = (name: string) => {
    const found = skeletonMesh.skeleton.getBoneByName(name);
    if (!found) {
      throw new Error(`The character rig is missing the ${name} bone.`);
    }
    return found;
  };

  return {
    leftShoulder: bone("ShoulderL"),
    rightShoulder: bone("ShoulderR"),
    leftUpperLeg: bone("UpperLegL"),
    rightUpperLeg: bone("UpperLegR"),
    leftLowerLeg: bone("LowerLegL"),
    rightLowerLeg: bone("LowerLegR"),
  };
}

function applyActorSpacePose(
  bone: Bone,
  bindPose: Quaternion,
  actorWorldQuaternion: Quaternion,
  primaryAxis: Vector3,
  primaryAngle: number,
  secondaryAxis: Vector3 | null,
  secondaryAngle: number,
  parentWorldQuaternion: Quaternion,
  axisInParent: Vector3,
  rotationOffset: Quaternion,
  pose: Quaternion,
) {
  if (!bone.parent) {
    return;
  }

  bone.parent.getWorldQuaternion(parentWorldQuaternion).invert();
  pose.copy(bindPose);
  if (primaryAngle !== 0) {
    axisInParent
      .copy(primaryAxis)
      .applyQuaternion(actorWorldQuaternion)
      .applyQuaternion(parentWorldQuaternion)
      .normalize();
    rotationOffset.setFromAxisAngle(axisInParent, primaryAngle);
    pose.premultiply(rotationOffset);
  }
  if (secondaryAxis && secondaryAngle !== 0) {
    axisInParent
      .copy(secondaryAxis)
      .applyQuaternion(actorWorldQuaternion)
      .applyQuaternion(parentWorldQuaternion)
      .normalize();
    rotationOffset.setFromAxisAngle(axisInParent, secondaryAngle);
    pose.premultiply(rotationOffset);
  }
  bone.quaternion.copy(pose);
  bone.updateWorldMatrix(false, false);
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function vehicleFootprintAt(
  x: number,
  z: number,
  yaw: number,
): Array<[number, number]> {
  const forwardX = Math.sin(yaw);
  const forwardZ = Math.cos(yaw);
  const rightX = Math.cos(yaw);
  const rightZ = -Math.sin(yaw);
  const halfWidth = 0.82;
  const halfLength = 1.82;
  const corners: Array<[number, number]> = [];
  for (const forward of [-1, 1]) {
    for (const right of [-1, 1]) {
      corners.push([
        x + forwardX * halfLength * forward + rightX * halfWidth * right,
        z + forwardZ * halfLength * forward + rightZ * halfWidth * right,
      ]);
    }
  }

  return corners;
}

function vehicleCollisionAt(
  x: number,
  z: number,
  yaw: number,
): "building" | "curb" | null {
  const corners = vehicleFootprintAt(x, z, yaw);
  if (corners.some(([cornerX, cornerZ]) => isBlockedAt(cornerX, cornerZ))) {
    return "building";
  }
  if (
    corners.some(([cornerX, cornerZ]) =>
      isCurbOrRaisedSidewalkAtLocal(cornerX, cornerZ),
    )
  ) {
    return "curb";
  }
  return null;
}

function Player({
  input,
  vehicleControls,
  cameraYaw,
  cameraPitch,
  cameraDistance,
  houseTarget,
  houseDoorOpen,
  interiorActive,
  interactionRequested,
  onHouseDoorOpenChange,
  onInteriorActiveChange,
  onInteractionAvailabilityChange,
  onVehicleAvailabilityChange,
  onVehicleDrivingChange,
  onLoaded,
}: PlayerProps) {
  const characterGltf = useLoader(
    GLTFLoader,
    "/assets/quaternius-casual.glb",
  );
  const vehicleGltf = useLoader(
    GLTFLoader,
    "/assets/vehicles/silver-sedan.glb",
  );
  const model = useMemo(
    () => cloneSkinnedModel(characterGltf.scene),
    [characterGltf.scene],
  );
  const vehicleModel = useMemo(
    () => cloneSkinnedModel(vehicleGltf.scene),
    [vehicleGltf.scene],
  );
  const vehicleScale = useMemo(() => {
    vehicleModel.updateWorldMatrix(true, true);
    const bounds = new Box3().setFromObject(vehicleModel);
    const size = bounds.getSize(new Vector3());
    const length = Math.max(size.x, size.z);
    return {
      scale: length > 0 ? 4.25 / length : 1,
      groundOffset: -bounds.min.y,
    };
  }, [vehicleModel]);
  const skinnedMesh = useMemo(() => {
    model.traverse((object) => {
      if (object instanceof SkinnedMesh) {
        object.frustumCulled = false;
      }
    });
    return getSkinnedMesh(model);
  }, [model]);
  const poseBones = useMemo(() => getPoseBones(skinnedMesh), [skinnedMesh]);
  const bindPose = useMemo(
    (): PlayerBindPose => ({
      leftShoulder: poseBones.leftShoulder.quaternion.clone(),
      rightShoulder: poseBones.rightShoulder.quaternion.clone(),
      leftUpperLeg: poseBones.leftUpperLeg.quaternion.clone(),
      rightUpperLeg: poseBones.rightUpperLeg.quaternion.clone(),
      leftLowerLeg: poseBones.leftLowerLeg.quaternion.clone(),
      rightLowerLeg: poseBones.rightLowerLeg.quaternion.clone(),
    }),
    [poseBones],
  );
  const player = useRef<Group>(null);
  const vehicle = useRef<Group>(null);
  const vehicleYaw = useRef(1.558);
  const vehicleSpeed = useRef(0);
  const vehicleSteering = useRef(0);
  const vehicleImpact = useRef(0);
  const vehicleCurbCollisionLatched = useRef(false);
  const vehicleDriving = useRef(false);
  const vehicleWasNear = useRef(false);
  const vehiclePosition = useMemo(() => new Vector3(5, 0, -3.85), []);
  const [vehicleVisualDriving, setVehicleVisualDriving] = useState(false);
  const gaitPhase = useRef(0);
  const interactionWasPressed = useRef(false);
  const interactionAvailable = useRef(false);
  const exteriorCameraDistance = useRef(4.1);
  const { camera } = useThree();
  const desiredCameraPosition = useMemo(() => new Vector3(), []);
  const lookTarget = useMemo(() => new Vector3(), []);
  const bodyForward = useMemo(() => new Vector3(0, 0, 1), []);
  const bodyRight = useMemo(() => new Vector3(1, 0, 0), []);
  const actorWorldQuaternion = useMemo(() => new Quaternion(), []);
  const parentWorldQuaternion = useMemo(() => new Quaternion(), []);
  const axisInParent = useMemo(() => new Vector3(), []);
  const rotationOffset = useMemo(() => new Quaternion(), []);
  const pose = useMemo(() => new Quaternion(), []);

  useEffect(() => {
    onLoaded();
  }, [onLoaded]);

  useFrame((_, delta) => {
    const actor = player.current;
    if (!actor) {
      return;
    }

    const frameDelta = Math.min(delta, 0.05);
    const { x, y, sprint } = input.current;
    let activeInterior = interiorActive;
    const vehicleGroundHeight = Math.max(
      surfaceHeightAtLocal(vehiclePosition.x, vehiclePosition.z),
      ...vehicleFootprintAt(
        vehiclePosition.x,
        vehiclePosition.z,
        vehicleYaw.current,
      ).map(([x, z]) => surfaceHeightAtLocal(x, z)),
    );
    vehiclePosition.y +=
      (vehicleGroundHeight - vehiclePosition.y) *
      (1 - Math.exp(-20 * frameDelta));
    vehicleImpact.current *= Math.exp(-9 * frameDelta);
    if (
      vehicleCurbCollisionLatched.current &&
      vehicleCollisionAt(
        vehiclePosition.x,
        vehiclePosition.z,
        vehicleYaw.current,
      ) !== "curb") {
      vehicleCurbCollisionLatched.current = false;
    }
    const nearVehicle =
      !vehicleDriving.current &&
      !interiorActive &&
      Math.hypot(
        actor.position.x - vehiclePosition.x,
        actor.position.z - vehiclePosition.z,
      ) < 7.5;
    if (nearVehicle !== vehicleWasNear.current) {
      vehicleWasNear.current = nearVehicle;
      onVehicleAvailabilityChange(nearVehicle);
    }
    const interiorYaw = houseTarget?.yaw ?? 0;
    const toInteriorLocal = (positionX: number, positionZ: number) => ({
      x:
        Math.cos(interiorYaw) * positionX -
        Math.sin(interiorYaw) * positionZ,
      z:
        Math.sin(interiorYaw) * positionX +
        Math.cos(interiorYaw) * positionZ,
    });
    const pressedInteract =
      interactionRequested.current ||
      (input.current.interact && !interactionWasPressed.current);
    interactionRequested.current = false;
    interactionWasPressed.current = input.current.interact;

    const interiorPosition = toInteriorLocal(
      actor.position.x,
      actor.position.z,
    );
    const nearDoor = interiorActive
      ? isNearHouseInteriorDoor(interiorPosition.x, interiorPosition.z)
      : houseTarget !== null &&
        Math.hypot(
          actor.position.x - houseTarget.outside.x,
          actor.position.z - houseTarget.outside.z,
        ) < 2.7;
    if (nearDoor !== interactionAvailable.current) {
      interactionAvailable.current = nearDoor;
      onInteractionAvailabilityChange(nearDoor);
    }

    if (pressedInteract && vehicleDriving.current) {
      vehicleDriving.current = false;
      vehicleSpeed.current = 0;
      vehicleCurbCollisionLatched.current = false;
      vehicleImpact.current = 0;
      actor.position.set(
        vehiclePosition.x + Math.cos(vehicleYaw.current) * 2.4,
        surfaceHeightAtLocal(
          vehiclePosition.x + Math.cos(vehicleYaw.current) * 2.4,
          vehiclePosition.z - Math.sin(vehicleYaw.current) * 2.4,
        ),
        vehiclePosition.z - Math.sin(vehicleYaw.current) * 2.4,
      );
      cameraDistance.current = exteriorCameraDistance.current;
      onVehicleDrivingChange(false);
      setVehicleVisualDriving(false);
    } else if (pressedInteract && nearVehicle) {
      vehicleDriving.current = true;
      actor.position.copy(vehiclePosition);
      cameraDistance.current = 7.5;
      onVehicleDrivingChange(true);
      onVehicleAvailabilityChange(false);
      setVehicleVisualDriving(true);
    } else if (pressedInteract && nearDoor) {
      if (interiorActive) {
        if (houseTarget) {
          actor.position.set(
            houseTarget.outside.x,
            houseTarget.center.y,
            houseTarget.outside.z,
          );
          cameraYaw.current = houseTarget.yaw + Math.PI;
        }
        cameraDistance.current = exteriorCameraDistance.current;
        onHouseDoorOpenChange(false);
        onInteriorActiveChange(false);
        activeInterior = false;
      } else if (houseTarget && !houseDoorOpen) {
        onHouseDoorOpenChange(true);
      } else if (houseTarget) {
        exteriorCameraDistance.current = cameraDistance.current;
        actor.position.set(0, 0, 0);
        cameraDistance.current = Math.min(cameraDistance.current, 2.65);
        onInteriorActiveChange(true);
        activeInterior = true;
      }
    }

    const magnitude = Math.hypot(x, y);
    const normalizedX = magnitude > 1 ? x / magnitude : x;
    const normalizedY = magnitude > 1 ? y / magnitude : y;

    if (vehicleDriving.current) {
      const buttons = vehicleControls.current;
      const pedalsActive =
        buttons.accelerate ||
        buttons.brake ||
        buttons.reverse;
      const steeringButtonsActive = buttons.left || buttons.right;
      const throttle = pedalsActive
        ? Number(buttons.accelerate) - Number(buttons.reverse)
        : buttons.keyY;
      const steering = steeringButtonsActive
        ? Number(buttons.right) - Number(buttons.left)
        : buttons.keyX;

      const stepCount = Math.max(1, Math.ceil(frameDelta / (1 / 120)));
      const stepDelta = frameDelta / stepCount;
      for (let step = 0; step < stepCount; step += 1) {
        if (buttons.brake) {
          vehicleSpeed.current *= Math.exp(-8 * stepDelta);
        } else {
          vehicleSpeed.current += throttle * 8.5 * stepDelta;
          vehicleSpeed.current *= Math.exp(
            -(throttle === 0 ? 1.8 : 0.22) * stepDelta,
          );
        }
        vehicleSpeed.current = Math.max(-5, Math.min(14, vehicleSpeed.current));
        vehicleSteering.current +=
          (steering - vehicleSteering.current) *
          (1 - Math.exp(-8 * stepDelta));

        if (Math.abs(vehicleSpeed.current) > 0.08) {
          const speedRatio = Math.min(1, Math.abs(vehicleSpeed.current) / 3);
          vehicleYaw.current -=
            vehicleSteering.current *
            (0.3 + speedRatio * 0.8) *
            Math.sign(vehicleSpeed.current) *
            stepDelta;
        }

        const nextX =
          vehiclePosition.x +
          Math.sin(vehicleYaw.current) * vehicleSpeed.current * stepDelta;
        const nextZ =
          vehiclePosition.z +
          Math.cos(vehicleYaw.current) * vehicleSpeed.current * stepDelta;
        const collision = vehicleCollisionAt(
          nextX,
          nextZ,
          vehicleYaw.current,
        );
        if (collision === "building") {
          vehicleSpeed.current = 0;
          break;
        }
        if (collision === "curb" && !vehicleCurbCollisionLatched.current) {
          vehicleCurbCollisionLatched.current = true;
          vehicleImpact.current = 0.06;
          vehicleSpeed.current *= 0.72;
          vehiclePosition.y = Math.max(
            vehiclePosition.y,
            surfaceHeightAtLocal(nextX, nextZ),
            ...vehicleFootprintAt(
              nextX,
              nextZ,
              vehicleYaw.current,
            ).map(([cornerX, cornerZ]) =>
              surfaceHeightAtLocal(cornerX, cornerZ),
            ),
          );
        }
        vehiclePosition.x = nextX;
        vehiclePosition.z = nextZ;
      }
      actor.position.copy(vehiclePosition);
    }
    if (vehicle.current) {
      vehicle.current.position.copy(vehiclePosition);
      vehicle.current.position.y += vehicleImpact.current;
      vehicle.current.rotation.y = vehicleYaw.current;
    }

    const yaw = cameraYaw.current;
    const cameraRightX = Math.cos(yaw);
    const cameraRightZ = -Math.sin(yaw);
    const cameraForwardX = -Math.sin(yaw);
    const cameraForwardZ = -Math.cos(yaw);
    const moveX =
      normalizedX * cameraRightX + normalizedY * cameraForwardX;
    const moveZ =
      normalizedX * cameraRightZ + normalizedY * cameraForwardZ;
    const isMoving =
      !vehicleDriving.current && magnitude > 0.08;

    if (isMoving) {
      const speed = sprint ? 4.4 : 2.1;
      const nextX = actor.position.x + moveX * speed * frameDelta;
      const nextZ = actor.position.z + moveZ * speed * frameDelta;
      const isBlocked = (positionX: number, positionZ: number) => {
        if (!activeInterior) {
          return isBlockedAt(positionX, positionZ);
        }
        const localPosition = toInteriorLocal(positionX, positionZ);
        return isBlockedInsideHouse(localPosition.x, localPosition.z);
      };
      if (!isBlocked(nextX, nextZ)) {
        actor.position.x = nextX;
        actor.position.z = nextZ;
      } else {
        if (!isBlocked(nextX, actor.position.z)) {
          actor.position.x = nextX;
        }
        if (!isBlocked(actor.position.x, nextZ)) {
          actor.position.z = nextZ;
        }
      }
    }
    // The avatar's local forward axis is +Z.
    const facingYaw = isMoving ? Math.atan2(moveX, moveZ) : yaw + Math.PI;
    const facingDelta = Math.atan2(
      Math.sin(facingYaw - actor.rotation.y),
      Math.cos(facingYaw - actor.rotation.y),
    );
    actor.rotation.y += facingDelta * (1 - Math.exp(-12 * frameDelta));
    actor.position.y = activeInterior
      ? 0
      : vehicleDriving.current
        ? vehiclePosition.y
        : surfaceHeightAtLocal(actor.position.x, actor.position.z);

    if (isMoving) {
      gaitPhase.current =
        (gaitPhase.current +
          frameDelta * (sprint ? 12 : 8) * Math.min(magnitude, 1)) %
        (Math.PI * 2);
    }
    actor.updateMatrixWorld(true);
    actor.getWorldQuaternion(actorWorldQuaternion);

    const gaitStrength = isMoving ? Math.min(magnitude, 1) : 0;
    const stride = Math.sin(gaitPhase.current) * gaitStrength;
    const leftKneeBend = isMoving
      ? Math.max(0, Math.sin(gaitPhase.current + Math.PI / 2)) *
        (sprint ? 0.55 : 0.35) *
        gaitStrength
      : 0;
    const rightKneeBend = isMoving
      ? Math.max(0, Math.sin(gaitPhase.current - Math.PI / 2)) *
        (sprint ? 0.55 : 0.35) *
        gaitStrength
      : 0;
    applyActorSpacePose(
      poseBones.leftShoulder,
      bindPose.leftShoulder,
      actorWorldQuaternion,
      bodyForward,
      -1,
      bodyRight,
      -stride * 0.25,
      parentWorldQuaternion,
      axisInParent,
      rotationOffset,
      pose,
    );
    applyActorSpacePose(
      poseBones.rightShoulder,
      bindPose.rightShoulder,
      actorWorldQuaternion,
      bodyForward,
      1,
      bodyRight,
      stride * 0.25,
      parentWorldQuaternion,
      axisInParent,
      rotationOffset,
      pose,
    );
    applyActorSpacePose(
      poseBones.leftUpperLeg,
      bindPose.leftUpperLeg,
      actorWorldQuaternion,
      bodyRight,
      -stride * (sprint ? 0.5 : 0.35),
      null,
      0,
      parentWorldQuaternion,
      axisInParent,
      rotationOffset,
      pose,
    );
    applyActorSpacePose(
      poseBones.rightUpperLeg,
      bindPose.rightUpperLeg,
      actorWorldQuaternion,
      bodyRight,
      stride * (sprint ? 0.5 : 0.35),
      null,
      0,
      parentWorldQuaternion,
      axisInParent,
      rotationOffset,
      pose,
    );
    applyActorSpacePose(
      poseBones.leftLowerLeg,
      bindPose.leftLowerLeg,
      actorWorldQuaternion,
      bodyRight,
      leftKneeBend,
      null,
      0,
      parentWorldQuaternion,
      axisInParent,
      rotationOffset,
      pose,
    );
    applyActorSpacePose(
      poseBones.rightLowerLeg,
      bindPose.rightLowerLeg,
      actorWorldQuaternion,
      bodyRight,
      rightKneeBend,
      null,
      0,
      parentWorldQuaternion,
      axisInParent,
      rotationOffset,
      pose,
    );

    const distance = cameraDistance.current;
    const pitch = cameraPitch.current;
    const horizontalDistance = Math.cos(pitch) * distance;
    desiredCameraPosition.set(
      actor.position.x + Math.sin(yaw) * horizontalDistance,
      actor.position.y + 0.95 + Math.sin(pitch) * distance,
      actor.position.z + Math.cos(yaw) * horizontalDistance,
    );
    camera.position.copy(desiredCameraPosition);
    lookTarget.set(actor.position.x, actor.position.y + 0.95, actor.position.z);
    camera.lookAt(lookTarget);
  });

  return (
    <group>
      <group
        ref={vehicle}
        position={[vehiclePosition.x, vehiclePosition.y, vehiclePosition.z]}
        rotation={[0, vehicleYaw.current, 0]}
      >
        <primitive
          object={vehicleModel}
          position={[0, vehicleScale.groundOffset * vehicleScale.scale, 0]}
          scale={vehicleScale.scale}
        />
      </group>
      <group
        ref={player}
        rotation={[0, Math.PI, 0]}
        visible={!vehicleVisualDriving}
      >
          <primitive object={model} scale={0.95} />
      </group>
    </group>
  );
}

function VehicleControlButton({
  control,
  label,
  onChange,
}: {
  control: VehicleButtonControl;
  label: string;
  onChange: (control: VehicleButtonControl, pressed: boolean) => void;
}) {
  return (
    <button
      aria-label={label}
      className={`vehicle-control-button vehicle-control-${control}`}
      onLostPointerCapture={() => onChange(control, false)}
      onPointerCancel={() => onChange(control, false)}
      onPointerDown={(event) => {
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        onChange(control, true);
      }}
      onPointerUp={() => onChange(control, false)}
      type="button"
    >
      {label}
    </button>
  );
}

export default function GameScreen({ locale, onBack }: GameScreenProps) {
  const copy = translations[locale];
  const input = useRef<MovementInput>({
    x: 0,
    y: 0,
    sprint: false,
    interact: false,
  });
  const vehicleControls = useRef<VehicleControls>({
    accelerate: false,
    brake: false,
    reverse: false,
    left: false,
    right: false,
    keyX: 0,
    keyY: 0,
  });
  const interactionRequested = useRef(false);
  const cameraYaw = useRef(0);
  const cameraPitch = useRef(0.3);
  const cameraDistance = useRef(4.1);
  const pressedKeys = useRef(new Set<string>());
  const touchState = useRef({
    active: false,
    x: 0,
    y: 0,
    sprint: false,
  });
  const cameraPointers = useRef(new Map<number, { x: number; y: number }>());
  const pinchDistance = useRef<number | null>(null);
  const stageElement = useRef<HTMLElement>(null);
  const [characterLoaded, setCharacterLoaded] = useState(false);
  const [contextLost, setContextLost] = useState(false);
  const [houseTarget, setHouseTarget] =
    useState<SampleBuildingTarget | null>(null);
  const [houseDoorOpen, setHouseDoorOpen] = useState(false);
  const [interiorActive, setInteriorActive] = useState(false);
  const [interactionAvailable, setInteractionAvailable] = useState(false);
  const [vehicleAvailable, setVehicleAvailable] = useState(false);
  const [vehicleDriving, setVehicleDriving] = useState(false);
  const [canvasElement, setCanvasElement] =
    useState<HTMLCanvasElement | null>(null);
  const stickElement = useRef<HTMLDivElement>(null);
  const stickNub = useRef<HTMLSpanElement>(null);

  const syncInput = useCallback(() => {
    const keys = pressedKeys.current;
    const touch = touchState.current;
    const keyX =
      Number(keys.has("KeyD") || keys.has("ArrowRight")) -
      Number(keys.has("KeyA") || keys.has("ArrowLeft"));
    const keyY =
      Number(keys.has("KeyW") || keys.has("ArrowUp")) -
      Number(keys.has("KeyS") || keys.has("ArrowDown"));
    vehicleControls.current.keyX = keyX;
    vehicleControls.current.keyY = keyY;

    input.current = {
      x: touch.active ? touch.x : keyX,
      y: touch.active ? touch.y : keyY,
      sprint: touch.sprint || keys.has("ShiftLeft") || keys.has("ShiftRight"),
      interact: keys.has("KeyE"),
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.target instanceof HTMLElement &&
        event.target.closest("button, input, select, textarea")
      ) {
        return;
      }

      if (
        [
          "KeyW",
          "KeyA",
          "KeyS",
          "KeyD",
          "ArrowUp",
          "ArrowDown",
          "ArrowLeft",
          "ArrowRight",
          "KeyE",
          "ShiftLeft",
          "ShiftRight",
        ].includes(event.code)
      ) {
        event.preventDefault();
        pressedKeys.current.add(event.code);
        syncInput();
      }
    };

    const onKeyUp = (event: KeyboardEvent) => {
      pressedKeys.current.delete(event.code);
      syncInput();
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [syncInput]);

  useEffect(() => {
    if (!canvasElement) {
      return;
    }

    const onLost = (event: Event) => {
      event.preventDefault();
      setContextLost(true);
    };
    const onRestored = () => setContextLost(false);

    canvasElement.addEventListener("webglcontextlost", onLost);
    canvasElement.addEventListener("webglcontextrestored", onRestored);
    return () => {
      canvasElement.removeEventListener("webglcontextlost", onLost);
      canvasElement.removeEventListener("webglcontextrestored", onRestored);
    };
  }, [canvasElement]);

  useEffect(() => {
    const stage = stageElement.current;
    if (!stage) {
      return;
    }

    const onWheel = (event: WheelEvent) => {
      if (
        event.target instanceof Element &&
        event.target.closest(".game-hud")
      ) {
        return;
      }

      event.preventDefault();
      cameraDistance.current = clamp(
        cameraDistance.current + event.deltaY * 0.006,
        2.2,
        9,
      );
    };

    stage.addEventListener("wheel", onWheel, { passive: false });
    return () => stage.removeEventListener("wheel", onWheel);
  }, [cameraDistance]);

  function updateStick(event: ReactPointerEvent<HTMLDivElement>) {
    const element = stickElement.current;
    if (!element) {
      return;
    }

    const bounds = element.getBoundingClientRect();
    const radius = bounds.width * 0.34;
    let x = (event.clientX - (bounds.left + bounds.width / 2)) / radius;
    let y = -(event.clientY - (bounds.top + bounds.height / 2)) / radius;
    const distance = Math.hypot(x, y);

    if (distance > 1) {
      x /= distance;
      y /= distance;
    }

    touchState.current.active = true;
    touchState.current.x = x;
    touchState.current.y = y;
    stickNub.current?.style.setProperty("--stick-x", `${x * 23}px`);
    stickNub.current?.style.setProperty("--stick-y", `${-y * 23}px`);
    syncInput();
  }

  function releaseStick() {
    touchState.current.active = false;
    touchState.current.x = 0;
    touchState.current.y = 0;
    stickNub.current?.style.setProperty("--stick-x", "0px");
    stickNub.current?.style.setProperty("--stick-y", "0px");
    syncInput();
  }

  function handleStagePointerDown(
    event: ReactPointerEvent<HTMLDivElement>,
  ) {
    if ((event.target as HTMLElement).closest(".game-hud")) {
      return;
    }
    if (event.pointerType === "mouse" && event.button !== 0) {
      return;
    }

    const pointers = cameraPointers.current;
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.size === 2) {
      const [first, second] = [...pointers.values()];
      pinchDistance.current = Math.hypot(
        first.x - second.x,
        first.y - second.y,
      );
    }
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function handleStagePointerMove(
    event: ReactPointerEvent<HTMLDivElement>,
  ) {
    const pointers = cameraPointers.current;
    const previous = pointers.get(event.pointerId);
    if (!previous) {
      return;
    }

    const deltaX = event.clientX - previous.x;
    const deltaY = event.clientY - previous.y;
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });

    if (pointers.size > 1) {
      const [first, second] = [...pointers.values()];
      const distance = Math.hypot(first.x - second.x, first.y - second.y);
      if (pinchDistance.current !== null) {
        cameraDistance.current = clamp(
          cameraDistance.current - (distance - pinchDistance.current) * 0.012,
          2.2,
          9,
        );
      }
      pinchDistance.current = distance;
      return;
    }

    cameraYaw.current -= deltaX * 0.006;
    cameraPitch.current = clamp(cameraPitch.current + deltaY * 0.004, 0.12, 0.85);
  }

  function endCameraDrag(event: ReactPointerEvent<HTMLDivElement>) {
    const pointers = cameraPointers.current;
    pointers.delete(event.pointerId);
    if (pointers.size < 2) {
      pinchDistance.current = null;
    }
  }

  function setSprint(active: boolean) {
    touchState.current.sprint = active;
    syncInput();
  }

  function setVehicleControl(
    control: VehicleButtonControl,
    pressed: boolean,
  ) {
    vehicleControls.current[control] = pressed;
  }

  return (
    <main className="game-screen">
      <header className="game-topbar">
        <button className="back-button" onClick={onBack} type="button">
          <svg viewBox="0 0 20 20" aria-hidden="true">
            <path d="M12.5 4 6.5 10l6 6" />
          </svg>
          {copy.returnSettings}
        </button>
        <span className="game-title">{copy.testTitle}</span>
        <span className="build-label">{copy.eyebrow}</span>
      </header>

      <section
        className="game-stage"
        ref={stageElement}
        onPointerDown={handleStagePointerDown}
        onPointerMove={handleStagePointerMove}
        onPointerUp={endCameraDrag}
        onPointerCancel={endCameraDrag}
        onLostPointerCapture={endCameraDrag}
      >
        <SceneErrorBoundary
          fallback={<div className="scene-error">{copy.characterLoadError}</div>}
        >
          <Canvas
            aria-label={copy.testTitle}
            camera={{ position: [0, 2.15, 4.1], fov: 47, near: 0.1, far: 160 }}
            dpr={[1, 1.35]}
            fallback={<div className="scene-error">{copy.webglUnsupported}</div>}
            gl={{
              alpha: true,
              antialias: false,
              powerPreference: "high-performance",
            }}
            onCreated={({ gl }) => setCanvasElement(gl.domElement)}
          >
            <ambientLight color="#dce4ef" intensity={1.05} />
            <fog attach="fog" args={["#bcc9ce", 80, 175]} />
            <directionalLight
              color="#fff0d5"
              intensity={2.5}
              position={[-35, 75, 45]}
              castShadow
            />
            <directionalLight
              color="#c6d9e3"
              intensity={0.42}
              position={[25, 30, -35]}
            />
            <Suspense fallback={null}>
              <YogyakartaWorld
                houseDoorOpen={houseDoorOpen}
                interiorActive={interiorActive}
                interiorYaw={houseTarget?.yaw ?? 0}
                onSampleBuildingReady={setHouseTarget}
              />
              <Player
                cameraDistance={cameraDistance}
                cameraPitch={cameraPitch}
                cameraYaw={cameraYaw}
                houseDoorOpen={houseDoorOpen}
                houseTarget={houseTarget}
                interactionRequested={interactionRequested}
                interiorActive={interiorActive}
                input={input}
                vehicleControls={vehicleControls}
                onHouseDoorOpenChange={setHouseDoorOpen}
                onInteractionAvailabilityChange={setInteractionAvailable}
                onInteriorActiveChange={setInteriorActive}
                onLoaded={() => setCharacterLoaded(true)}
                onVehicleAvailabilityChange={setVehicleAvailable}
                onVehicleDrivingChange={(driving) => {
                  setVehicleDriving(driving);
                  if (!driving) {
                    for (const control of [
                      "accelerate",
                      "brake",
                      "reverse",
                      "left",
                      "right",
                    ] as const) {
                      vehicleControls.current[control] = false;
                    }
                  }
                }}
              />
            </Suspense>
          </Canvas>
        </SceneErrorBoundary>

        {!characterLoaded && !contextLost && (
          <div className="loading-label">{copy.characterLoading}</div>
        )}
        {contextLost && (
          <div className="scene-error" role="alert">
            {copy.contextLost}
          </div>
        )}

        <div className="game-hud game-instructions">
          <span className="instruction-desktop">{copy.desktopHelp}</span>
          <span className="instruction-touch">{copy.touchHelp}</span>
        </div>

        {(interactionAvailable || vehicleAvailable || vehicleDriving) && (
          <button
            className="game-hud interaction-button"
            onClick={() => {
              interactionRequested.current = true;
            }}
            type="button"
          >
            {vehicleDriving
              ? locale === "id"
                ? "Turun dari mobil"
                : "Exit vehicle"
              : vehicleAvailable
                ? locale === "id"
                  ? "Naik mobil"
                  : "Enter vehicle"
                : interiorActive
                  ? copy.leaveHouse
                  : houseDoorOpen
                    ? copy.enterHouse
                    : copy.openHouseDoor}
          </button>
        )}

        <div className="game-hud map-credit">
          <a
            href="https://www.openstreetmap.org/copyright"
            rel="noreferrer"
            target="_blank"
          >
            {copy.mapCredit}
          </a>
          <span aria-hidden="true">·</span>
          <a
            href="https://www.opentopodata.org/"
            rel="noreferrer"
            target="_blank"
          >
            {copy.elevationCredit}
          </a>
        </div>

        {!vehicleDriving && (
          <div className="game-hud touch-controls">
            <div
              aria-label={copy.touchHelp}
              className="virtual-joystick"
              onLostPointerCapture={releaseStick}
              onPointerDown={(event) => {
                event.preventDefault();
                event.currentTarget.setPointerCapture(event.pointerId);
                updateStick(event);
              }}
              onPointerMove={(event) => {
                if (event.currentTarget.hasPointerCapture(event.pointerId)) {
                  updateStick(event);
                }
              }}
              onPointerUp={releaseStick}
              ref={stickElement}
              role="application"
            >
              <span className="joystick-center" ref={stickNub} />
            </div>
            <button
              className="sprint-button"
              onLostPointerCapture={() => setSprint(false)}
              onPointerDown={(event) => {
                event.preventDefault();
                event.currentTarget.setPointerCapture(event.pointerId);
                setSprint(true);
              }}
              onPointerUp={() => setSprint(false)}
              onPointerCancel={() => setSprint(false)}
              type="button"
            >
              {copy.sprint}
            </button>
          </div>
        )}

        {vehicleDriving && (
          <div
            aria-label={locale === "id" ? "Kontrol mobil" : "Vehicle controls"}
            className="game-hud vehicle-controls"
          >
            <div className="vehicle-control-group vehicle-steering-controls">
              <VehicleControlButton
                control="left"
                label={copy.vehicleLeft}
                onChange={setVehicleControl}
              />
              <VehicleControlButton
                control="right"
                label={copy.vehicleRight}
                onChange={setVehicleControl}
              />
            </div>
            <div className="vehicle-control-group vehicle-pedal-controls">
              <VehicleControlButton
                control="accelerate"
                label={copy.vehicleAccelerate}
                onChange={setVehicleControl}
              />
              <VehicleControlButton
                control="brake"
                label={copy.vehicleBrake}
                onChange={setVehicleControl}
              />
              <VehicleControlButton
                control="reverse"
                label={copy.vehicleReverse}
                onChange={setVehicleControl}
              />
            </div>
          </div>
        )}

        <a
          className="game-hud asset-credit"
          href="https://quaternius.com/packs/ultimatemodularcharacters.html"
          rel="noreferrer"
          target="_blank"
        >
          {copy.assetCredit}
        </a>
      </section>
    </main>
  );
}
