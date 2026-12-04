const js = require('@eslint/js');
const globals = require('globals');
const prettier = require('eslint-config-prettier');

const NO_PG = {
  selector: "CallExpression[callee.name='require'][arguments.0.value='pg']",
  message: 'pg можна імпортувати лише в repository.pg.js та shared/db.js (ADR-0005).',
};

const NO_ASYNC_HOOKS = {
  selector: "CallExpression[callee.name='require'][arguments.0.value=/async_hooks$/]",
  message: 'AsyncLocalStorage дозволений лише в shared/context.js (ADR-0006).',
};

module.exports = [
  js.configs.recommended,
  prettier,
  {
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'commonjs',
      globals: { ...globals.node },
    },
    rules: {
      'no-unused-vars': 'error',
      eqeqeq: 'error',
      'no-console': 'warn',
    },
  },
  {
    files: ['src/**/*.js'],
    rules: {
      'no-restricted-syntax': ['error', NO_PG, NO_ASYNC_HOOKS],
    },
  },
  {
    files: ['src/**/repository.pg.js', 'src/shared/db.js'],
    rules: {
      'no-restricted-syntax': ['error', NO_ASYNC_HOOKS],
    },
  },
  {
    files: ['src/shared/context.js'],
    rules: {
      'no-restricted-syntax': ['error', NO_PG],
    },
  },
  { ignores: ['node_modules/', 'coverage/', 'dist/'] },
];
