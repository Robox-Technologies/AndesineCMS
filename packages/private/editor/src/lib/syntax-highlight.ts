import { HighlightStyle } from "@codemirror/language";
import { tags as t } from "@lezer/highlight";

/*
 * GitHub Light syntax colors from uiwjs/react-codemirror/themes/github.
 * MIT License — Copyright (c) 2021 uiw
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */
const syntaxHighlightStyle = HighlightStyle.define([
  { tag: [t.standard(t.tagName), t.tagName], color: "var(--syntax-tag)" },
  { tag: [t.comment, t.bracket], color: "var(--syntax-punctuation)" },
  { tag: [t.className, t.propertyName], color: "var(--syntax-property)" },
  { tag: [t.variableName, t.attributeName, t.number, t.operator], color: "var(--syntax-value)" },
  { tag: [t.keyword, t.typeName, t.typeOperator], color: "#d73a49" },
  { tag: [t.string, t.meta, t.regexp], color: "var(--syntax-string)" },
  { tag: [t.name, t.quote], color: "#22863a" },
  { tag: [t.heading, t.strong], color: "#24292e", fontWeight: "bold" },
  { tag: t.emphasis, color: "#24292e", fontStyle: "italic" },
  { tag: t.deleted, color: "#b31d28", backgroundColor: "#ffeef0" },
  { tag: [t.atom, t.bool, t.special(t.variableName)], color: "var(--syntax-literal)" },
  { tag: [t.url, t.escape, t.regexp, t.link], color: "var(--syntax-string)" },
  { tag: t.link, textDecoration: "underline" },
  { tag: t.strikethrough, textDecoration: "line-through" },
  { tag: t.invalid, color: "#cb2431" }
]);

/**
 * The Ro/Box website's code theme (src/features/docs/codeTheme.ts there: the Python editor's
 * palette, darkened for WCAG AA on #f8f8f8), mapped from its TextMate scopes to Lezer tags.
 */
const roboxCodeHighlightStyle = HighlightStyle.define([
  { tag: [t.comment, t.lineComment, t.blockComment], color: "#636363", fontStyle: "italic" },
  { tag: [t.string, t.special(t.string), t.docString], color: "#4f7619" },
  { tag: [t.escape], color: "#ff6166" },
  { tag: [t.number, t.bool, t.null, t.atom], color: "#7a5a00", fontWeight: "bold" },
  {
    tag: [
      t.keyword,
      t.controlKeyword,
      t.definitionKeyword,
      t.moduleKeyword,
      t.operatorKeyword,
      t.modifier,
      t.self
    ],
    color: "#1a6fa3",
    fontWeight: "bold"
  },
  {
    tag: [
      t.function(t.variableName),
      t.function(t.propertyName),
      t.function(t.definition(t.variableName)),
      t.standard(t.variableName)
    ],
    color: "#b8323a"
  },
  { tag: [t.className, t.typeName, t.definition(t.className)], color: "#1a6fa3" },
  { tag: [t.punctuation, t.bracket, t.operator, t.separator, t.derefOperator], color: "#5c6b70" }
]);

export { roboxCodeHighlightStyle, syntaxHighlightStyle };
