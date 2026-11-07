/**
 * The Ro/Box website's code block bar: a yellow dot, the title (or the language, "Python" by
 * default), an Output switch (editor only), and a Copy button. `output` blocks show the website's
 * "Output" label instead; see `.code-block-node` in robox-content.scss.
 */
interface CodeBlockHeaderOptions {
  getCode(): string;
  /** Adds an output block straight after this one, or removes the one there. */
  toggleOutput(): void;
}
interface CodeBlockHeaderState {
  language: unknown;
  title: unknown;
  /** An output block follows this one. */
  hasOutput: boolean;
  editable: boolean;
}
interface CodeBlockHeader {
  dom: HTMLElement;
  update(state: CodeBlockHeaderState): void;
}

const OUTPUT_LANGUAGE = "output";

const languageLabel = (language: string): string => {
  if (!language || language === "python" || language === "py") return "Python";

  return language;
};
const createCodeBlockHeader = (options: CodeBlockHeaderOptions): CodeBlockHeader => {
  const dom = document.createElement("div");
  const title = document.createElement("span");
  const actions = document.createElement("div");
  const output = document.createElement("button");
  const copy = document.createElement("button");
  let resetTimer: ReturnType<typeof setTimeout> | undefined;

  dom.className = "code-block-bar";
  dom.contentEditable = "false";
  title.className = "code-block-title";
  actions.className = "code-block-actions";
  output.className = "code-block-output-toggle";
  output.type = "button";
  output.setAttribute("role", "switch");
  output.innerHTML =
    '<span class="code-block-switch" aria-hidden="true"></span><span>Output</span>';
  copy.className = "code-block-copy";
  copy.type = "button";
  copy.textContent = "Copy";

  // The buttons keep the editor's selection; their clicks act.
  for (const button of [output, copy]) {
    button.addEventListener("mousedown", (event) => event.preventDefault());
  }
  output.addEventListener("click", () => options.toggleOutput());
  copy.addEventListener("click", () => {
    void navigator.clipboard?.writeText(options.getCode()).then(() => {
      copy.textContent = "Copied!";
      clearTimeout(resetTimer);
      resetTimer = setTimeout(() => (copy.textContent = "Copy"), 1500);
    });
  });
  actions.append(output, copy);
  dom.append(title, actions);

  return {
    dom,
    update(state) {
      const name = typeof state.language === "string" ? state.language : "";
      const isOutput = name === OUTPUT_LANGUAGE;
      const custom = typeof state.title === "string" ? state.title.trim() : "";

      dom.dataset.output = String(isOutput);
      title.textContent = isOutput ? "Output" : custom || languageLabel(name);
      copy.hidden = isOutput;
      output.hidden = isOutput || !state.editable;
      output.setAttribute("aria-checked", String(state.hasOutput));
      output.title = state.hasOutput
        ? "Remove the output panel under this code"
        : "Add an output panel under this code";
    }
  };
};

export { createCodeBlockHeader, OUTPUT_LANGUAGE };
export type { CodeBlockHeader };
