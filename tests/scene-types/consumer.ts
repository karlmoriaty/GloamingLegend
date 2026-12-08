import type {
  InteriorNodeId,
  NodeKind,
  SceneDocument,
} from "@gloaminglegend/scene-types";
import { interiorNodeIds, interiorSceneId } from "@gloaminglegend/scene-types";

const scene: SceneDocument = {
  schemaVersion: 1,
  id: interiorSceneId,
  name: "Type test",
  nodes: [{ id: "room", name: "Room", kind: "group" }],
  materials: [],
  environment: {},
};

const kind: NodeKind = "mesh";
const nodeId: InteriorNodeId = interiorNodeIds.room;
const exactNodeId: "room" = interiorNodeIds.room;

void scene;
void kind;
void nodeId;
void exactNodeId;