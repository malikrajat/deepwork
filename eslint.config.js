// @ts-check
const eslint = require('@eslint/js');
const tseslint = require('typescript-eslint');
const angular = require('angular-eslint');

/**
 * DeepWork's lint setup: TypeScript, Angular templates, and nothing else.
 *
 * The rule sets are the Angular project's own recommendations. Explicit `any`
 * is an error in application code so that storage rows and bridge payloads
 * stay typed; test fixtures keep the exemption because reaching private
 * collaborators through mocks is clearer with casts there. Template
 * accessibility rules are errors, and the existing templates are clean.
 */
module.exports = tseslint.config(
  {
    ignores: [
      'dist/**',
      '.angular/**',
      'coverage/**',
      'node_modules/**',
      'test-results/**',
      'playwright-report/**',
      'src-tauri/**',
      // Kilo Code keeps its own worktrees inside the project folder; those are
      // separate checkouts, not this one's source.
      '.kilo/**',
    ],
  },
  {
    files: ['**/*.ts'],
    extends: [
      eslint.configs.recommended,
      ...tseslint.configs.recommended,
      ...angular.configs.tsRecommended,
    ],
    processor: angular.processInlineTemplates,
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      // Empty lifecycle hooks and empty catch blocks are deliberate here.
      '@typescript-eslint/no-empty-function': 'off',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
    },
  },
  {
    files: ['**/*.html'],
    extends: [...angular.configs.templateRecommended, ...angular.configs.templateAccessibility],
  },
  {
    files: ['tests/**/*.ts'],
    rules: {
      '@typescript-eslint/no-explicit-any': 'off',
    },
  },
);
