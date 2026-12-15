import type { Config } from 'tailwindcss';
import tailwindcssAnimate from 'tailwindcss-animate';

const config: Config = {
  darkMode: 'class',
  content: [
    './index.html',
    './client/src/**/*.{ts,tsx,css}',
  ],
  prefix: '',
  plugins: [tailwindcssAnimate],
};

export default config;
