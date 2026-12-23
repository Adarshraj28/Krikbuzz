import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./app/**/*.{ts,tsx}', './components/**/*.{ts,tsx}', './hooks/**/*.{ts,tsx}', './lib/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        navy: {
          950: '#050912',
          900: '#070D1A',
          850: '#0A1222',
          800: '#0D1729',
          700: '#122036',
          600: '#1A2C47',
        },
        electric: {
          DEFAULT: '#2F7BFF',
          400: '#5B97FF',
          500: '#2F7BFF',
          600: '#1F63DB',
        },
        lime: {
          DEFAULT: '#C6FF3D',
          400: '#D4FF6B',
          500: '#B4F02A',
        },
        ink: {
          DEFAULT: '#F3F6FB',
          muted: '#8C99AF',
          faint: '#5C6980',
        },
        danger: '#FF5C6C',
        warn: '#FFB347',
      },
      fontFamily: {
        sans: ['var(--font-inter)', 'Inter', 'system-ui', '-apple-system', 'Segoe UI', 'sans-serif'],
      },
      boxShadow: {
        glow: '0 0 0 1px rgba(47,123,255,0.35), 0 10px 40px -12px rgba(47,123,255,0.45)',
        card: '0 1px 0 0 rgba(255,255,255,0.04) inset, 0 20px 40px -24px rgba(0,0,0,0.8)',
      },
      keyframes: {
        pulseDot: {
          '0%, 100%': { opacity: '1', transform: 'scale(1)' },
          '50%': { opacity: '0.45', transform: 'scale(0.8)' },
        },
        shimmer: {
          '100%': { transform: 'translateX(100%)' },
        },
      },
      animation: {
        pulseDot: 'pulseDot 1.4s ease-in-out infinite',
        shimmer: 'shimmer 1.6s infinite',
      },
    },
  },
  plugins: [],
};

export default config;
