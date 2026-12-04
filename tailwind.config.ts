import type { Config } from "tailwindcss";
export default {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Noto Sans JP"', "system-ui", "sans-serif"],
        display: ['"Outfit"', '"Noto Sans JP"', "system-ui", "sans-serif"],
      },
      colors: {
        brand: { 50: "#eef5ff", 100: "#d9e8ff", 200: "#b6d2ff", 300: "#84b2fb", 500: "#1f5fd6", 600: "#1849a8", 700: "#133a85", 800: "#0f2d66", 900: "#0b1f47", 950: "#071330" },
        ball: { 100: "#f6fccf", 200: "#ecf89c", 300: "#e0f25f", 400: "#d2ea2c", 500: "#b9d313", 600: "#8fa50c" },
      },
    },
  },
  plugins: [],
} satisfies Config;
