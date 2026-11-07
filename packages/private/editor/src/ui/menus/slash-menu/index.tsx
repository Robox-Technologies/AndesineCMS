import {
  type Accessor,
  type Component,
  createEffect,
  createMemo,
  onCleanup,
  untrack
} from "solid-js";
import { createSlashMenuPlugin, slashMenuPluginKey } from "./plugin";
import { type Editor } from "@tiptap/core";
import { createElementViewItems, createSlashMenuItems, withElementItems } from "./items";
import { createSnippetItems } from "./snippet-items";
import type { EditorMode, ElementViews } from "#editor/client-types";
import { MobileSlashMenuTrigger } from "./mobile-trigger";

interface SlashMenuProps {
  editor: Editor;
  menuContainerRef: Accessor<HTMLElement | null>;
  mode: EditorMode;
  elementViews?: ElementViews;
}

const SlashMenu: Component<SlashMenuProps> = (props) => {
  const menuItems = createSlashMenuItems();
  // A category's snippets follow its elements, e.g. "Tip" after "Callout" in the Ro/Box group.
  const elementItems = createMemo(() => {
    const items = [
      ...createElementViewItems(props.elementViews?.list() ?? []),
      ...createSnippetItems(props.elementViews?.snippets?.() ?? [])
    ];
    const groups = [...new Set(items.map(({ group }) => group))].sort(
      (first, second) => Number(first === "Elements") - Number(second === "Elements")
    );

    return items.sort(
      (first, second) => groups.indexOf(first.group) - groups.indexOf(second.group)
    );
  });
  const items = () => withElementItems(menuItems, elementItems());

  createEffect(() => {
    const slashMenuPlugin = createSlashMenuPlugin({
      editor: props.editor,
      menuContainerRef: props.menuContainerRef,
      menuItems: items,
      mode: props.mode
    });

    const editor = props.editor;

    // Registering updates every plugin view; their reactive reads must not re-run this effect.
    untrack(() =>
      editor.registerPlugin(slashMenuPlugin, (plugin, plugins) => [plugin, ...plugins])
    );
    onCleanup(() => untrack(() => editor.unregisterPlugin(slashMenuPluginKey)));
  });
  return (
    <MobileSlashMenuTrigger
      editor={props.editor}
      menuContainerRef={props.menuContainerRef}
      mode={props.mode}
      items={items}
    />
  );
};

export { SlashMenu };
