import {
  Atkinson_Hyperlegible_Mono,
  Atkinson_Hyperlegible_Next,
} from "next/font/google";

const ui = Atkinson_Hyperlegible_Next({
  display: "swap",
  subsets: ["latin"],
  variable: "--font-ui",
});

const code = Atkinson_Hyperlegible_Mono({
  display: "swap",
  subsets: ["latin"],
  variable: "--font-code",
});

export const fontVariables = `${ui.variable} ${code.variable}`;
