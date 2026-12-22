import type { Config } from "tailwindcss";
export default {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}"],
  theme: {
    extend: {
      fontFamily: { sans: ["ui-sans-serif", "system-ui", "Inter", "sans-serif"], mono: ["ui-monospace", "SFMono-Regular", "monospace"] },
      colors: { ink: "#0e1116", paper: "#f6f5f1", line: "#e3e0d8", accent: "#3b5bdb", ok: "#2b8a3e", warn: "#b35c00" },
    },
  },
  plugins: [],
} satisfies Config;
