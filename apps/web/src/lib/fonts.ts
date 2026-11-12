import {
  Atkinson_Hyperlegible_Mono,
  Bricolage_Grotesque,
  Figtree,
} from "next/font/google";

// What is read: a warm, open face with even figures for money.
const ui = Figtree({
  display: "swap",
  subsets: ["latin"],
  variable: "--font-ui",
});

// What is announced: names, titles and the big amounts.
const display = Bricolage_Grotesque({
  display: "swap",
  subsets: ["latin"],
  variable: "--font-title",
});

// Codes and references, where a zero must not pass for an O.
const code = Atkinson_Hyperlegible_Mono({
  display: "swap",
  subsets: ["latin"],
  variable: "--font-code",
});

export const fontVariables = `${ui.variable} ${display.variable} ${code.variable}`;
