import { Extension } from "@tiptap/core";
import type { EditorState, Transaction } from "@tiptap/pm/state";
import { TextSelection } from "@tiptap/pm/state";
import { isPositionInInheritedField } from "#editor/ui/block-utils";

/**
 * Leaves the innermost element, e.g. a callout, for the block after it: that paragraph, or a new one.
 * Mod-Enter does it from anywhere inside, as it does for code blocks.
 */
const getElementLeave = (state: EditorState): Transaction | null => {
  const { $from } = state.selection;

  for (let depth = $from.depth; depth > 0; depth -= 1) {
    if ($from.node(depth).type.name !== "element") continue;

    const after = $from.after(depth);
    const next = state.doc.nodeAt(after);
    const paragraph = state.schema.nodes.paragraph;
    const tr = state.tr;

    if (next?.type !== paragraph) {
      const $after = state.doc.resolve(after);

      if (!$after.parent.canReplaceWith($after.index(), $after.index(), paragraph)) return null;

      tr.insert(after, paragraph.create());
    }

    return tr.setSelection(TextSelection.create(tr.doc, after + 1));
  }

  return null;
};

/**
 * Runs before other keymaps: HardBreak binds Mod-Enter to a line break, which would win otherwise.
 * Inside no element, the key goes on to them.
 */
const ElementExit = Extension.create({
  name: "elementExit",
  priority: 1000,
  addKeyboardShortcuts() {
    return {
      "Mod-Enter": () => {
        const { state, view } = this.editor;

        if (
          !this.editor.isEditable ||
          isPositionInInheritedField(state.doc, state.selection.from)
        ) {
          return false;
        }

        const tr = getElementLeave(state);

        if (!tr) return false;

        view.dispatch(tr.scrollIntoView());
        return true;
      }
    };
  }
});

export { ElementExit, getElementLeave };
