import { createEffect, createRoot } from "solid-js";
import type { ElementViewRenderer } from "#editor/client-types";

type CalloutType = keyof typeof CALLOUTS;

/** The Ro/Box website's callouts (src/features/docs/callouts.ts there) and slash menu icons. */
const CALLOUTS = {
  tip: { label: "Tip", icon: "i-lucide:lightbulb" },
  warning: { label: "Watch out", icon: "i-lucide:triangle-alert" },
  try: { label: "Try it", icon: "i-lucide:flask-conical" }
} as const;
const CALLOUT_TYPES = Object.keys(CALLOUTS) as CalloutType[];

const calloutType = (value: unknown): CalloutType => {
  return typeof value === "string" && value in CALLOUTS ? (value as CalloutType) : "tip";
};
const element = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string) => {
  const node = document.createElement(tag);

  node.className = className;

  return node;
};

/**
 * The built-in `<Callout type title>` view, drawn like the website's `aside.callout` (styles in
 * robox-content.scss). Hovering shows the type switcher; the title is edited in the block menu.
 */
const calloutRenderer: ElementViewRenderer = {
  mount(mount) {
    return createRoot((dispose) => {
      const box = element("div", "robox-callout");
      const header = element("div", "robox-callout-header");
      const title = element("p", "robox-callout-title");
      const switcher = element("div", "robox-callout-switcher");
      const body = element("div", "robox-callout-body");
      const buttons = CALLOUT_TYPES.map((type) => {
        const button = element("button", "robox-callout-type");

        button.type = "button";
        button.textContent = CALLOUTS[type].label;
        button.title = `Make this a ${CALLOUTS[type].label} callout`;
        button.addEventListener("click", () => {
          mount.setProps({ ...mount.props(), type });
        });

        return button;
      });

      switcher.append(...buttons);
      header.append(title, switcher);
      body.append(mount.contentDOM);
      box.append(header, body);
      mount.container.append(box);

      createEffect(() => {
        const props = mount.props();
        const type = calloutType(props.type);
        const custom = typeof props.title === "string" ? props.title.trim() : "";

        box.dataset.calloutType = type;
        title.textContent = custom || CALLOUTS[type].label;
        buttons.forEach((button, index) => {
          button.setAttribute("aria-pressed", String(CALLOUT_TYPES[index] === type));
        });
      });

      return () => {
        mount.parking.append(mount.contentDOM);
        mount.container.replaceChildren();
        dispose();
      };
    });
  }
};

export { CALLOUT_TYPES, CALLOUTS, calloutRenderer, calloutType };
export type { CalloutType };
