import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        // jam.fun brand palette — dark neon aesthetic
        jam: {
          bg: "#0a0a0a",
          surface: "#111111",
          card: "#161616",
          border: "#2a2a2a",
          primary: "#00ff88",      // neon green
          secondary: "#7c3aed",   // purple
          accent: "#ff6b35",      // orange for sells
          buy: "#00ff88",
          sell: "#ff4444",
          muted: "#666666",
          text: "#e5e5e5",
        },
      },
      fontFamily: {
        mono: ["JetBrains Mono", "Fira Code", "monospace"],
      },
      animation: {
        "pulse-green": "pulse 2s cubic-bezier(0.4, 0, 0.6, 1) infinite",
        "ticker-scroll": "scroll 20s linear infinite",
      },
    },
  },
  plugins: [],
};

export default config;
