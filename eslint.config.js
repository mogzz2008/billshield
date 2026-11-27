import js from '@eslint/js';
import globals from 'globals';
export default [
  { ignores: ['node_modules/', 'public/app.js', 'public/app.js.map', 'video-src/out/'] },
  js.configs.recommended,
  {
    files: ['**/*.{js,mjs}'],
    languageOptions: { ecmaVersion: 2024, sourceType: 'module', globals: { ...globals.browser, ...globals.node } },
    rules: { 'no-unused-vars': ['error', { argsIgnorePattern: '^_' }] },
  },
];
