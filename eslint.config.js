import js from '@eslint/js';
import globals from 'globals';
import react from 'eslint-plugin-react';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';

export default [
  { ignores: ['docs', 'dist', 'node_modules'] },
  js.configs.recommended,
  {
    files: ['src/**/*.{js,jsx}'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      parserOptions: {
        ecmaFeatures: { jsx: true },
      },
      globals: {
        ...globals.browser,
        __BUILD_DATE__: 'readonly',
      },
    },
    settings: {
      react: { version: '18.3' },
    },
    plugins: {
      react,
      'react-hooks': reactHooks,
      'react-refresh': reactRefresh,
    },
    rules: {
      ...react.configs.recommended.rules,
      ...react.configs['jsx-runtime'].rules,
      ...reactHooks.configs.recommended.rules,
      'react/prop-types': 'off',
      'react/no-unescaped-entities': 'off',
      'react-refresh/only-export-components': [
        'warn',
        { allowConstantExport: true },
      ],
      'no-unused-vars': [
        'warn',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      'no-empty': ['error', { allowEmptyCatch: true }],
    },
  },
  {
    files: ['src/App.jsx', 'src/components/**/*.{js,jsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: './data',
              message: 'Import normalized view models from src/data/normalize.js instead of legacy src/data.js.',
            },
            {
              name: '../data',
              message: 'Import normalized view models from src/data/normalize.js instead of legacy src/data.js.',
            },
            {
              name: './data.js',
              message: 'Import normalized view models from src/data/normalize.js instead of legacy src/data.js.',
            },
            {
              name: '../data.js',
              message: 'Import normalized view models from src/data/normalize.js instead of legacy src/data.js.',
            },
          ],
          patterns: [
            {
              group: ['./data/*.json', '../data/*.json', '**/data/*.json'],
              message: 'Consume normalized view models from src/data/normalize.js instead of importing raw JSON files.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['scripts/**/*.mjs', '*.config.js', 'src/**/*.test.{js,jsx}'],
    languageOptions: {
      globals: globals.node,
    },
  },
];
