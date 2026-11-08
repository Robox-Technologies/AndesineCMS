import { type Component } from "solid-js";
import clsx from "clsx";

interface LogoProps {
  class?: string;
}

/** The Ro/Box wordmark, served by the web app from `public/robox-logo.svg`. */
const Logo: Component<LogoProps> = (props) => (
  <img
    src="/robox-logo.svg"
    alt="Ro/Box"
    width="444"
    height="89"
    class={clsx(":base: h-8 w-auto", props.class)}
  />
);

export { Logo };
