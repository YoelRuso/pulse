import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';
import prettier from 'eslint-config-prettier';
import globals from 'globals';

export default tseslint.config(
  {
    ignores: ['**/dist/**', '**/coverage/**', '**/node_modules/**', 'packages/desktop/release/**'],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    // Un `_` delante marca a propósito lo que se descarta (p. ej. al quitar campos con rest).
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', destructuredArrayIgnorePattern: '^_' },
      ],
    },
  },
  {
    files: [
      'packages/server/**/*.ts',
      '.claude/hooks/**/*.mjs',
      'packages/*/scripts/**/*.mjs',
      '*.config.{js,ts}',
      'packages/*/*.config.{js,ts}',
    ],
    languageOptions: { globals: globals.node },
  },
  {
    files: ['packages/site/**/*.ts'],
    languageOptions: { globals: globals.browser },
  },
  {
    files: ['packages/web/**/*.{ts,tsx}'],
    languageOptions: { globals: globals.browser },
    plugins: { 'react-hooks': reactHooks },
    rules: reactHooks.configs.recommended.rules,
  },
  {
    // La simulación es una fuente de datos más (ADR 0003): el lienzo, la mesa de trabajo y el
    // resto del front no dependen de ella, para que el modo en vivo funcione con cualquier
    // proyecto. Solo la raíz elige la fuente, y las pruebas pueden usar el fixture como datos.
    files: ['packages/web/src/**/*.{ts,tsx}'],
    ignores: ['packages/web/src/features/simulation/**', 'packages/web/src/App.tsx', '**/*.test.*'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['**/simulation/*'],
              message: 'La simulación es una fuente de datos: recibe lo que necesites por props.',
            },
          ],
        },
      ],
    },
  },
  prettier,
);
