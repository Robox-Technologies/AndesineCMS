import { DropdownArea } from "@andesine/components";
import { type Component, Show } from "solid-js";
import type { Editor } from "@tiptap/core";
import {
  createNodeViewRenderer,
  type NodeViewComponentProps,
  type UpdateAttributesOptions
} from "#editor/lib";
import { PropertyMenu, propertyTypeDetails, type PropertyAttrs } from "./menu";
import { PropertyValue } from "./value";
import { isOptionalField } from "#editor/lib/optional-fields";
import { InheritedSchemaFieldBadge } from "#editor/ui/inherited-schema-field-badge";
import clsx from "clsx";
import type { EditorImages } from "#editor/client-types";
import { getEntryFiles } from "#editor/lib/entry-files";
import { getSchemaFields } from "#editor/lib/optional-fields";
import { getFieldKey, isShortLinkSchema } from "@andesine/document";
import type { LinkInputEntry } from "@andesine/components";
import type { EditorLinks } from "#editor/client-types";

const RESOURCES_PATH = "Resources";

const getEditorLinks = (editor: Editor): EditorLinks | undefined => {
  const links = editor.extensionManager.extensions.find(({ name }) => name === "links");

  return (links?.options as { links?(): EditorLinks | undefined } | undefined)?.links?.();
};

interface PropertyViewProps extends NodeViewComponentProps<PropertyAttrs> {
  schemaMode: boolean;
}

const PropertyView: Component<PropertyViewProps> = (props) => {
  const attrs = (): PropertyAttrs => {
    return props.node().attrs as PropertyAttrs;
  };
  const updateAttributes = (
    attributes: Partial<PropertyAttrs>,
    options?: UpdateAttributesOptions
  ) => {
    props.updateAttributes({ ...attrs(), ...attributes }, options);
  };
  const type = () => attrs().type;
  const isInput = () => ["text", "number", "checkbox"].includes(type());
  const isMultiSelect = () => type() === "multi-select";
  const selectOnFocus = (event: FocusEvent) => {
    const target = event.target;

    if (target instanceof Element && target.closest("[data-property-checkbox-value]")) return;

    props.select();
  };
  // Back to the editor, to go on with the arrow keys; open dropdowns close first.
  const selectOnEscape = (event: KeyboardEvent) => {
    if (event.key !== "Escape" || event.defaultPrevented) return;

    event.preventDefault();
    event.stopPropagation();
    props.editor.view.focus();
    props.select();
  };
  const editable = () => props.editable() && !attrs().inherited;
  // File properties upload through the same API as images.
  const files = (): EditorImages | undefined => getEntryFiles(props.editor);
  const schemaEnforced = () => !props.schemaMode && Boolean(attrs().schemaFieldID);
  // A short link's Resource is picked from the Resources collections' entries.
  const resourceEntries = (): LinkInputEntry[] | undefined => {
    const fields = getSchemaFields(props.editor);
    const isResource =
      !props.schemaMode &&
      type() === "text" &&
      getFieldKey({ kind: "property", label: attrs().label }) === "resource" &&
      isShortLinkSchema(fields);

    if (!isResource) return undefined;

    return (getEditorLinks(props.editor)?.entries() ?? []).filter(({ path }) => {
      return path === RESOURCES_PATH || path.startsWith(`${RESOURCES_PATH} / `);
    });
  };
  const configurable = () => {
    return !schemaEnforced() || isOptionalField(props.editor, attrs().schemaFieldID);
  };

  const menu = () => (
    <PropertyMenu
      attrs={attrs()}
      editor={props.editor}
      getPos={props.getPos}
      schemaMode={props.schemaMode}
      schemaEnforced={schemaEnforced()}
      disabled={!editable()}
      selected={props.selected()}
      selectProperty={props.select}
      updateAttributes={updateAttributes}
      deleteProperty={props.deleteNode}
    />
  );

  return (
    <div
      class="relative flex min-h-9 w-full flex-col items-start md:flex-row md:gap-4"
      data-inherited-schema-field={attrs().inherited ? "" : undefined}
      aria-readonly={editable() ? undefined : "true"}
    >
      <Show when={attrs().inherited}>
        <InheritedSchemaFieldBadge />
      </Show>
      <div class="w-full md:w-auto">
        <Show
          when={configurable()}
          fallback={
            <div class="flex h-9 w-full min-w-0 items-center gap-1 text-sm font-medium md:w-48">
              <div
                class={`h-4.5 w-4.5 shrink-0 text-gray-300 ${propertyTypeDetails[type()].icon}`}
              />
              <span class="min-w-0 truncate text-gray-500">{attrs().label || "Property"}</span>
            </div>
          }
        >
          <Show when={editable()} fallback={menu()}>
            <DropdownArea>{menu()}</DropdownArea>
          </Show>
        </Show>
      </div>
      <div
        class={clsx("h-full flex items-center min-h-9 w-full min-w-0 flex-1", {
          "py-1": isInput(),
          "py-0.5": !isInput() && !isMultiSelect()
        })}
        data-property-value
        onFocusIn={selectOnFocus}
        onKeyDown={selectOnEscape}
      >
        <PropertyValue
          attrs={attrs()}
          disabled={!editable()}
          files={files()}
          entries={resourceEntries()}
          initialValue={props.schemaMode}
          selected={props.selected()}
          selectProperty={props.select}
          updateAttributes={updateAttributes}
        />
      </div>
    </div>
  );
};
const createPropertyViewRenderer = (
  owner: unknown,
  editable: () => boolean,
  schemaMode = false
) => {
  const Renderer: Component<NodeViewComponentProps<PropertyAttrs>> = (props) => (
    <PropertyView {...props} schemaMode={schemaMode} />
  );

  return createNodeViewRenderer(Renderer, {
    class: "ProseMirror-widget",
    attributes: {
      "data-node-view-wrapper": "true",
      "data-property-node-view": ""
    },
    ignoreMutation(mutation) {
      if (mutation.type === "selection") return false;

      return true;
    },
    stopEvent(event, context) {
      if (context.node().attrs.inherited) return true;

      return !(event instanceof DragEvent);
    }
  })(owner, editable);
};

export { createPropertyViewRenderer };
