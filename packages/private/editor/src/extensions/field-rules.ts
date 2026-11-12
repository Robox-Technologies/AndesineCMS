import {
  getFieldKey,
  getFieldProblems,
  getFieldRuleOutcome,
  getFieldRules,
  isShortLinkSchema,
  SHORT_LINK_BASE_URL,
  SHORT_LINK_SLUG,
  slugify,
  type EntryFieldState,
  type FieldProblem,
  type FieldRuleOutcome
} from "@andesine/document";
import { Extension, type Editor } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { Plugin, PluginKey, type EditorState, type Transaction } from "@tiptap/pm/state";
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view";
import { ySyncPluginKey } from "@tiptap/y-tiptap";
import type { EditorMode, EditorSchemaField } from "#editor/client-types";
import { getSchemaFields, insertOptionalField } from "#editor/lib/optional-fields";

interface FieldRulesOptions {
  mode: EditorMode;
  notify?(type: "success" | "error" | "info", text: string): void;
}
interface FieldAction {
  label: string;
  run(view: EditorView): void;
}

const fieldRulesPluginKey = new PluginKey("fieldRules");

const isEmptyFragmentNode = (node: ProseMirrorNode): boolean => {
  let empty = true;

  node.forEach((child) => {
    const inlineOnly = child.content.content.every((inline) => {
      return inline.isText || inline.type.name === "hardBreak";
    });

    empty &&= child.type.name === "paragraph" && inlineOnly && !child.textContent.trim();
  });

  return empty;
};
const getFieldStates = (document: ProseMirrorNode): EntryFieldState[] => {
  const states: EntryFieldState[] = [];

  document.forEach((node) => {
    const fieldID = node.attrs.schemaFieldID;

    if (typeof fieldID !== "string") return;
    if (node.type.name === "property") states.push({ fieldID, value: node.attrs.value });
    if (node.type.name === "fragment") states.push({ fieldID, empty: isEmptyFragmentNode(node) });
  });

  return states;
};
const getFieldValues = (document: ProseMirrorNode): Map<string, unknown> => {
  return new Map(getFieldStates(document).map(({ fieldID, value }) => [fieldID, value]));
};
/** Which optional fields the entry's Kind or Destination requires or rules out. */
const getEntryRuleOutcome = (
  fields: EditorSchemaField[],
  document: ProseMirrorNode
): FieldRuleOutcome => {
  return getFieldRuleOutcome(getFieldRules(fields), getFieldValues(document));
};
const findFieldNode = (
  document: ProseMirrorNode,
  fieldID: string
): { node: ProseMirrorNode; pos: number } | null => {
  let found: { node: ProseMirrorNode; pos: number } | null = null;

  document.forEach((node, pos) => {
    if (!found && node.attrs.schemaFieldID === fieldID) found = { node, pos };
  });

  return found;
};
const getTitleText = (document: ProseMirrorNode): string => {
  const first = document.firstChild;

  return first?.type.name === "title" ? first.textContent : "";
};
/** Where a missing field goes: before the first field after it in the schema. */
const getMissingFieldPosition = (
  document: ProseMirrorNode,
  fields: EditorSchemaField[],
  fieldID: string
): number => {
  const order = fields.map(({ id }) => id);
  let position: number | null = null;

  document.forEach((child, offset) => {
    const follows =
      child.type.name === "paragraph" ||
      order.indexOf(child.attrs.schemaFieldID) > order.indexOf(fieldID);

    if (follows && position === null) position = offset;
  });

  return position ?? document.content.size;
};
/**
 * When Kind or Destination changes: adds the fields its new value requires, and removes the
 * ones it rules out. Also tidies a typed short link slug, e.g. "Box Lid" → "box-lid".
 */
const applyFieldRules = (
  editor: Editor,
  options: FieldRulesOptions,
  oldState: EditorState,
  state: EditorState
): Transaction | null => {
  const fields = getSchemaFields(editor);
  const rules = getFieldRules(fields);
  const oldValues = getFieldValues(oldState.doc);
  const values = getFieldValues(state.doc);
  const { tr } = state;
  const controlChanged = rules.some(({ controlID }) => {
    return oldValues.get(controlID) !== values.get(controlID);
  });

  if (controlChanged) {
    const outcome = getFieldRuleOutcome(rules, values);
    const removed: Array<{ id: string; label: string }> = [];
    const removals: Array<{ from: number; to: number }> = [];

    state.doc.forEach((node, pos) => {
      const fieldID = node.attrs.schemaFieldID;

      if (typeof fieldID !== "string" || !outcome.excluded.has(fieldID)) return;

      removals.push({ from: pos, to: pos + node.nodeSize });

      const hasContent =
        node.type.name === "fragment"
          ? !isEmptyFragmentNode(node)
          : node.attrs.value !== "" && node.attrs.value !== null;

      if (hasContent)
        removed.push({ id: fieldID, label: `${node.attrs.label || node.attrs.name}` });
    });

    // From the end, so earlier positions stay valid.
    for (const { from, to } of removals.reverse()) tr.delete(from, to);

    const present = new Set(getFieldStates(tr.doc).map(({ fieldID }) => fieldID));

    for (const field of fields) {
      if (outcome.required.has(field.id) && !present.has(field.id)) {
        insertOptionalField(tr, fields, field);
      }
    }

    if (removed.length) {
      const reason = outcome.reasons.get(removed[0].id);
      const labels = removed.map(({ label }) => label).join(" and ");

      options.notify?.(
        "info",
        `Removed ${labels}${reason ? `, as ${reason}` : ""}. Undo to bring it back.`
      );
    }
  }

  if (isShortLinkSchema(fields)) {
    const slugField = fields.find((field) => {
      return field.kind === "property" && getFieldKey(field) === "slug";
    });
    const slug = slugField && values.get(slugField.id);
    const tidied = typeof slug === "string" ? slugify(slug) : "";
    const found = slugField && findFieldNode(tr.doc, slugField.id);

    if (
      found &&
      typeof slug === "string" &&
      slug !== oldValues.get(slugField!.id) &&
      tidied &&
      tidied !== slug
    ) {
      tr.setNodeMarkup(found.pos, undefined, { ...found.node.attrs, value: tidied });
    }
  }

  return tr.docChanged ? tr : null;
};
const createProblemWidget = (
  problems: FieldProblem[],
  action: FieldAction | null
): ((view: EditorView) => HTMLElement) => {
  return (view) => {
    const container = document.createElement("div");
    const muted = problems.every(({ code }) => code === "empty");

    container.contentEditable = "false";
    container.className = muted ? "robox-field-hint" : "robox-field-hint robox-field-problem";
    container.setAttribute("data-field-hint", "");

    for (const problem of problems) {
      const message = document.createElement("span");

      message.textContent = problem.message;
      container.append(message);
    }

    if (action) {
      const button = document.createElement("button");

      button.type = "button";
      button.textContent = action.label;
      button.addEventListener("mousedown", (event) => event.preventDefault());
      button.addEventListener("click", (event) => {
        event.preventDefault();
        action.run(view);
      });
      container.append(button);
    }

    return container;
  };
};
const createSlugPreviewWidget = (slug: string): (() => HTMLElement) => {
  return () => {
    const container = document.createElement("div");
    const link = document.createElement("code");
    const button = document.createElement("button");

    container.contentEditable = "false";
    container.className = "robox-field-hint";
    container.setAttribute("data-field-hint", "");
    link.textContent = `${SHORT_LINK_BASE_URL}${slug}`;
    button.type = "button";
    button.textContent = "Copy";
    button.addEventListener("mousedown", (event) => event.preventDefault());
    button.addEventListener("click", (event) => {
      event.preventDefault();
      void navigator.clipboard?.writeText(`${SHORT_LINK_BASE_URL}${slug}`).then(() => {
        button.textContent = "Copied";
        setTimeout(() => (button.textContent = "Copy"), 1500);
      });
    });
    container.append(link, button);

    return container;
  };
};
/** Hints under the fields: what to fix before publishing, and a short link's full URL. */
const createDecorations = (
  fields: EditorSchemaField[],
  document: ProseMirrorNode
): DecorationSet => {
  const problems = getFieldProblems(fields, getFieldStates(document));
  const decorations: Decoration[] = [];
  const shortLink = isShortLinkSchema(fields);
  const fieldsByID = new Map(fields.map((field) => [field.id, field]));
  const problemsByField = new Map<string, FieldProblem[]>();

  for (const problem of problems) {
    problemsByField.set(problem.fieldID, [
      ...(problemsByField.get(problem.fieldID) ?? []),
      problem
    ]);
  }

  for (const [fieldID, fieldProblems] of problemsByField) {
    const field = fieldsByID.get(fieldID)!;
    const found = findFieldNode(document, fieldID);
    const missing = fieldProblems.some(({ code }) => code === "missing");
    const excluded = fieldProblems.some(({ code }) => code === "excluded");
    const key = getFieldKey(field);
    const title = getTitleText(document);
    let action: FieldAction | null = null;

    if (missing) {
      action = {
        label: `Add ${field.label}`,
        run: (view) => {
          const { tr } = view.state;

          insertOptionalField(tr, fields, field);
          view.dispatch(tr);
          view.focus();
        }
      };
    } else if (excluded) {
      action = {
        label: `Remove ${field.label}`,
        run: (view) => {
          const current = findFieldNode(view.state.doc, fieldID);

          if (!current) return;

          view.dispatch(view.state.tr.delete(current.pos, current.pos + current.node.nodeSize));
        }
      };
    } else if (shortLink && key === "slug" && slugify(title)) {
      const suggestion = slugify(title);
      const value = found?.node.attrs.value;

      if (value !== suggestion) {
        action = {
          label: `Use "${suggestion}"`,
          run: (view) => {
            const current = findFieldNode(view.state.doc, fieldID);

            if (!current) return;

            view.dispatch(
              view.state.tr.setNodeMarkup(current.pos, undefined, {
                ...current.node.attrs,
                value: suggestion
              })
            );
          }
        };
      }
    }

    const position = found
      ? found.pos + found.node.nodeSize
      : getMissingFieldPosition(document, fields, fieldID);
    const messages = fieldProblems.map(({ message }) => message).join("|");

    decorations.push(
      Decoration.widget(position, createProblemWidget(fieldProblems, action), {
        side: found ? -1 : 1,
        ignoreSelection: true,
        stopEvent: () => true,
        key: `field-hint:${fieldID}:${messages}:${action?.label ?? ""}`
      })
    );
  }

  if (shortLink) {
    const slugField = fields.find((field) => {
      return field.kind === "property" && getFieldKey(field) === "slug";
    });
    const found = slugField && findFieldNode(document, slugField.id);
    const slug = found?.node.attrs.value;

    if (found && typeof slug === "string" && SHORT_LINK_SLUG.test(slug)) {
      decorations.push(
        Decoration.widget(found.pos + found.node.nodeSize, createSlugPreviewWidget(slug), {
          side: -2,
          ignoreSelection: true,
          stopEvent: () => true,
          key: `slug-preview:${slug}`
        })
      );
    }
  }

  return DecorationSet.create(document, decorations);
};
/**
 * Ro/Box field rules in the entry editor (see `getFieldRules`): Kind and Destination add and
 * remove the fields they select, and hints show what to fix before publishing.
 */
const FieldRules = Extension.create<FieldRulesOptions>({
  name: "fieldRules",
  addOptions() {
    return { mode: "entry" };
  },
  addProseMirrorPlugins() {
    const { editor, options } = this;

    if (options.mode !== "entry") return [];

    let cache: { document: ProseMirrorNode; fields: EditorSchemaField[]; set: DecorationSet };

    return [
      new Plugin({
        key: fieldRulesPluginKey,
        appendTransaction(transactions, oldState, state) {
          // Only for this client's edits: each collaborator would add the fields again.
          const local = transactions.some((transaction) => {
            return transaction.docChanged && !transaction.getMeta(ySyncPluginKey);
          });

          if (!local || !editor.isEditable) return null;

          return applyFieldRules(editor, options, oldState, state);
        },
        props: {
          decorations(state) {
            const fields = getSchemaFields(editor);

            if (!editor.isEditable || fields.length === 0) return null;

            if (cache?.document !== state.doc || cache.fields !== fields) {
              cache = { document: state.doc, fields, set: createDecorations(fields, state.doc) };
            }

            return cache.set;
          }
        }
      })
    ];
  }
});

export { FieldRules, getEntryRuleOutcome };
