import { definePreset, type Rule } from "unocss";

const andesineIcons = {
  // The Ro/Box robot mark (website favicon); the eyes are evenodd rings so it works as a mask
  logo: `<svg viewBox="40 40 432 432" fill="currentColor"><path fill-rule="evenodd" d="M147.582 164.093H363.548A18.578 18.578 0 0 1 382.126 182.671V305.748A18.578 18.578 0 0 1 363.548 324.326H147.582A18.578 18.578 0 0 1 129.004 305.748V182.671A18.578 18.578 0 0 1 147.582 164.093ZM176.205 245.261a33.26 33.26 0 1 0 66.52 0a33.26 33.26 0 1 0 -66.52 0ZM188.675 245.261a20.79 20.79 0 1 0 41.58 0a20.79 20.79 0 1 0 -41.58 0ZM267.524 245.261a33.26 33.26 0 1 0 66.52 0a33.26 33.26 0 1 0 -66.52 0ZM279.994 245.261a20.79 20.79 0 1 0 41.58 0a20.79 20.79 0 1 0 -41.58 0Z"/><path d="M391.415 189.637H439.779C451.026 189.637 460.143 198.754 460.143 210.001V327.092C460.143 338.338 451.026 347.456 439.779 347.456H391.415V189.637ZM119.715 189.73H71.3515C60.105 189.73 50.9879 198.848 50.9879 210.094V327.185C50.9879 338.432 60.105 347.549 71.3515 347.549H119.715V189.73Z"/></svg>`
};
/**
 * Ro/Box website palette (NewRoboxWebsite `src/styles/global.css`). Coral is the brand and
 * call-to-action colour; `ink` is the website's body text and `shadow` its hard drop shadow.
 */
const robox = {
  red: "#ff6166",
  blue: "#2588c7",
  green: "#91cc31",
  yellow: "#ffcd44",
  ink: "#405c64",
  shadow: "#26363b"
};
const andesineTheme = {
  colors: {
    robox,
    // Gradients run secondary → primary → secondary; close coral tones keep them near-flat
    primary: robox.red,
    secondary: "#ff7a72",
    // A deeper coral for outlines, carets and focus rings
    tertiary: "#f0545a",
    // Slate-teal grays around the website's ink (700) and shadow (900); 50/100 are its page tones
    gray: {
      50: "#f8f8f8",
      100: "#efefef",
      200: "#e1e5e6",
      300: "#c9d0d2",
      400: "#97a6aa",
      500: "#6d8389",
      600: "#556d74",
      700: "#405c64",
      800: "#334b52",
      850: "#2c4148",
      900: "#26363b",
      950: "#18242a"
    }
  }
};
const andesineRules: Rule[] = [
  [
    /^mask-edge-fading-(?:\[side=(t|b|r|l)\]|(t|b|r|l))-(\d+)$/,
    ([, bracketSide, shortSide, value]) => {
      const side = bracketSide || shortSide;
      const rem = Number(value) / 4;
      const direction = {
        t: "to bottom",
        b: "to top",
        r: "to left",
        l: "to right"
      }[side];

      return {
        "mask-image": `linear-gradient(${direction}, transparent 0%, black ${rem}rem, black 100%)`,
        "mask-repeat": "no-repeat"
      };
    }
  ],
  [
    /^mask-edge-fading-(\d+)$/,
    ([, value]) => {
      const rem = Number(value) / 4;

      return {
        "mask-image": [
          `linear-gradient(to top, black 0%, black 100%)`,
          `linear-gradient(to top, transparent 0%, black 100%)`,
          `linear-gradient(to right, transparent 0%, black 100%)`,
          `linear-gradient(to bottom, transparent 0%, black 100%)`,
          `linear-gradient(to left, transparent 0%, black 100%)`
        ].join(", "),
        "mask-position": `center, top, right, bottom, left`,
        "mask-size": `100% 100%, 100% ${rem}rem, ${rem}rem 100%, 100% ${rem}rem, ${rem}rem 100%`,
        "mask-repeat": "no-repeat, no-repeat, no-repeat, no-repeat, no-repeat",
        "mask-composite": "subtract, add, add, add"
      };
    }
  ]
];
/** Andesine theme tokens and rules for the web app. */
const presetAndesine = definePreset(() => ({
  name: "andesine",
  theme: andesineTheme,
  rules: andesineRules
}));

export { andesineIcons, andesineTheme, presetAndesine };
