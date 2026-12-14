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
const NO_AUTH = {
  selector: "CallExpression[callee.name='require'][arguments.0.value=/^(\\.\\.\\/)+auth(\\/|$)/]",
  message: 'Модуль tasks не залежить від auth: залежність передається з src/index.js (ADR-0006).',
};
const NO_TASKS = {
  selector: "CallExpression[callee.name='require'][arguments.0.value=/^(\\.\\.\\/)+tasks(\\/|$)/]",
  message: 'Модуль auth не залежить від tasks (spec, розділ 3.1).',
};

const forbid = (...rules) => ({ 'no-restricted-syntax': ['error', ...rules] });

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
  { files: ['src/**/*.js'], rules: forbid(NO_PG, NO_ASYNC_HOOKS) },
  { files: ['src/tasks/**/*.js'], rules: forbid(NO_PG, NO_ASYNC_HOOKS, NO_AUTH) },
  { files: ['src/auth/**/*.js'], rules: forbid(NO_PG, NO_ASYNC_HOOKS, NO_TASKS) },
  { files: ['src/tasks/repository.pg.js'], rules: forbid(NO_ASYNC_HOOKS, NO_AUTH) },
  { files: ['src/auth/repository.pg.js'], rules: forbid(NO_ASYNC_HOOKS, NO_TASKS) },
  { files: ['src/shared/db.js'], rules: forbid(NO_ASYNC_HOOKS) },
  { files: ['src/shared/context.js'], rules: forbid(NO_PG) },
  { ignores: ['node_modules/', 'coverage/', 'dist/'] },
  { ignores: ['node_modules/', 'coverage/', 'dist/', 'load/'] },
];
