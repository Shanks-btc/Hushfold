import type { Config } from "tailwindcss";

/**
 * Hushfold palette: warm graphite, paper-white text, and sealing-wax amber
 * for the one thing that matters, your amount. Sealed amounts are a hatched
 * bar in muted wax.
 */
export default {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: ["'Geist'", "ui-sans-serif", "system-ui", "sans-serif"],
        mono: ["'Geist Mono'", "ui-monospace", "monospace"],
      },
      colors: {
        night: "#0B0C0E",
        surface: "#131418",
        raised: "#1B1D22",
        line: "#2A2C32",
        paper: "#EDEAE3",
        ink: "#16161A",
        signal: "#E8A53F",
        seal: "#6F6A60",
        mist: "#8E8B84",
        fog: "#CBC7BE",
        ok: "#7FC79A",
        warn: "#E8835F",
      },
      fontSize: {
        xs: ["0.8rem", "1.15rem"],
        sm: ["0.9rem", "1.35rem"],
        base: ["1rem", "1.6rem"],
        lg: ["1.2rem", "1.8rem"],
        xl: ["1.5rem", "2rem"],
        "2xl": ["2rem", "2.4rem"],
        "3xl": ["2.6rem", "2.9rem"],
        "4xl": ["3.4rem", "3.6rem"],
        "5xl": ["4.4rem", "4.5rem"],
        "6xl": ["6rem", "6rem"],
        "7xl": ["8.5rem", "8.2rem"],
      },
    },
  },
  plugins: [],
} satisfies Config;
