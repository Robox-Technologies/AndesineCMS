import { defineExtension, viewRefs } from "@andesine/extensions";
import type { Views } from "./src/views";

const View = viewRefs<Views>();

export default defineExtension({
  name: "robox/resources",
  version: "0.1.0",
  displayName: "Ro/Box Resources",
  description: "Resource groups for the Ro/Box website.",
  icon: "i-lucide:book-open",
  apiVersion: 1,
  // Read and create resource groups (a collection plus its settings entry) from the Groups panel.
  permissions: ["read:collections", "read:entries", "collections", "entries"],
  panels: [
    {
      id: "groups",
      side: "left",
      name: "Resource groups",
      icon: "i-lucide:layout-grid",
      view: View.GroupsPanel
    }
  ]
});
