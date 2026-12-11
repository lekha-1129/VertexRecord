/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,jsx}"],
  theme: {
    extend: {
      fontFamily: { sans: ["Plus Jakarta Sans", "system-ui", "sans-serif"] },
      colors: {
        ink: { 950: "#080808", 900: "#050505", 800: "#202020", 700: "#292929", 600: "#303030" },
        accent: { DEFAULT: "#F5D66E", dark: "#d9b54a" },
        slate: { 100: "#FFFFFF", 300: "#A3A3A3", 400: "#737373", 500: "#525252" },
      },
      keyframes: {
        blob: {
          "0%,100%": { transform: "translate(0,0) scale(1)" },
          "33%": { transform: "translate(40px,-30px) scale(1.12)" },
          "66%": { transform: "translate(-30px,30px) scale(.92)" },
        },
        pulseRing: { "0%": { transform: "scale(1)", opacity: ".7" }, "100%": { transform: "scale(2.2)", opacity: "0" } },
        slideIn: { "0%": { transform: "translateY(10px)", opacity: "0" }, "100%": { transform: "translateY(0)", opacity: "1" } },
        fadeIn: { "0%": { opacity: "0" }, "100%": { opacity: "1" } },
        skeleton: { "0%": { backgroundPosition: "200% 0" }, "100%": { backgroundPosition: "-200% 0" } },
      },
      animation: {
        blob: "blob 14s ease-in-out infinite",
        ring: "pulseRing 1.6s ease-out infinite",
        slideIn: "slideIn 0.2s ease-out",
        fadeIn: "fadeIn 0.15s ease-out",
        skeleton: "skeleton 1.2s ease-in-out infinite",
      },
    },
  },
  plugins: [],
};
