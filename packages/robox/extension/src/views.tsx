import { defineViews } from "@andesine/extensions/solid";
import { GroupsPanel } from "./frontend/groups-panel";

const views = defineViews({ GroupsPanel });

export type Views = typeof views;
export default views;
