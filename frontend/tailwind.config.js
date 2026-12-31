/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        sherlock: {
          50: '#F4F7FA',
          100: '#E9EFF5',
          200: '#D4E0EC',
          300: '#B0C6DA',
          400: '#6BA8D1',
          500: '#4688B5',
          600: '#33688E',
          700: '#2E4659', // Exact logo "DB" corporate steel-petrol
          800: '#1C2A33', // Exact logo "Sherlock" executive deep navy
          900: '#121C24', // Night mode elevated card/header surface
          950: '#0B1218', // Night mode deep obsidian-petrol canvas
        },
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'sans-serif'],
        mono: ['JetBrains Mono', 'Fira Code', 'Consolas', 'monospace'],
      },
      boxShadow: {
        corp: '0 1px 2px 0 rgba(28, 42, 51, 0.05), 0 1px 3px 0 rgba(28, 42, 51, 0.06)',
        'corp-md': '0 4px 12px -2px rgba(28, 42, 51, 0.08), 0 2px 4px -1px rgba(28, 42, 51, 0.04)',
        'corp-lg': '0 12px 28px -6px rgba(28, 42, 51, 0.14), 0 4px 10px -2px rgba(28, 42, 51, 0.06)',
      },
    },
  },
  plugins: [],
};
