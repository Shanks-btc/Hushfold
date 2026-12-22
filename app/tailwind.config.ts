import type { Config } from "tailwindcss";

/**
 * Private Inbox palette. Night blue for the app, paper only for tickets and
 * receipts (the things the product produces), one signal blue for actions,
 * and seal violet for amounts the chain cannot see.
 */
export default {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: ["'Schibsted Grotesk'", "ui-sans-serif", "system-ui", "sans-serif"],
        mono: ["'IBM Plex Mono'", "ui-monospace", "monospace"],
      },
      colors: {
        night: "#0E1838",
        surface: "#16224A",
        raised: "#1D2B5A",
        line: "#2A3A6E",
        paper: "#F3F5FB",
        ink: "#121A33",
        signal: "#6A8BFF",
        seal: "#9AA3C7",
        mist: "#A9B3D3",
        fog: "#D3D9EC",
        ok: "#46C08F",
        warn: "#F0B45B",
      },
      fontSize: {
        // Modular scale (1.25) on a 16px base.
        xs: ["0.8rem", "1.15rem"],
        sm: ["0.9rem", "1.35rem"],
        base: ["1rem", "1.55rem"],
        lg: ["1.25rem", "1.75rem"],
        xl: ["1.563rem", "2rem"],
        "2xl": ["1.953rem", "2.3rem"],
        "3xl": ["2.441rem", "2.7rem"],
        "4xl": ["3.052rem", "3.2rem"],
        "5xl": ["3.815rem", "3.9rem"],
      },
    },
  },
  plugins: [],
} satisfies Config;
