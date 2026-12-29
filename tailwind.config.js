/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  darkMode: "class",
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Segoe UI Variable Text"', '"Segoe UI"', "Inter", "system-ui", "sans-serif"],
      },
      colors: {
        fin: {
          bg: "#0b0e14",
          surface: "rgba(20, 25, 36, 0.72)",
          border: "rgba(148, 163, 184, 0.14)",
          accent: "#4f8cff",
          cyan: "#38bdf8",
        },
      },
    },
  },
  plugins: [],
};
