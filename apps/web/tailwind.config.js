/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        trading: {
          bg: 'var(--trading-bg)',
          surface: 'var(--trading-surface)',
          surfaceHover: 'var(--trading-surface-hover)',
          border: 'var(--trading-border)',
          borderLight: 'var(--trading-border-light)',
          text: 'var(--trading-text)',
          textMuted: 'var(--trading-text-muted)',
          green: '#089981',
          greenHover: '#067a67',
          red: '#f23645',
          redHover: '#cc2d3a',
          blue: '#2962ff',
          blueHover: '#1e53e5',
        }
      }
    },
  },
  plugins: [],
}
