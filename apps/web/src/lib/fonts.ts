import {
  Atkinson_Hyperlegible_Mono,
  Balsamiq_Sans,
  Host_Grotesk,
  Poppins,
} from "next/font/google";

// What is read.
const ui = Poppins({
  display: "swap",
  subsets: ["latin"],
  variable: "--font-ui",
  weight: ["300", "400", "500", "600", "700"],
});

// The back office, in the phone app's own face.
const app = Host_Grotesk({
  display: "swap",
  subsets: ["latin"],
  variable: "--font-app",
  weight: ["400", "500", "600", "700"],
});

// What is announced: names, titles and the big amounts.
const display = Balsamiq_Sans({
  display: "swap",
  subsets: ["latin"],
  variable: "--font-title",
  weight: ["400", "700"],
});

// Codes and references, where a zero must not pass for an O.
const code = Atkinson_Hyperlegible_Mono({
  display: "swap",
  subsets: ["latin"],
  variable: "--font-code",
});

export const fontVariables = `${app.variable} ${ui.variable} ${display.variable} ${code.variable}`;
