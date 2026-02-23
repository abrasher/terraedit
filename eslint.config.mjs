import eslint from '@eslint/js'
import prettierConfig from 'eslint-config-prettier'
import { defineConfig } from 'eslint/config'
import tseslint from 'typescript-eslint'
import reactHooks from 'eslint-plugin-react-hooks'
import reactPlugin from 'eslint-plugin-react'
import unicorn from 'eslint-plugin-unicorn'

export default defineConfig(
  {
    ignores: [
      'out/**',
      'dist/**',
      'node_modules/**',
      'src/renderer/src/lib/api/generated/**',
      'src/renderer/src/env.d.ts',
      '.worktree/**',
    ],
  },
  eslint.configs.recommended,
  ...tseslint.configs.recommendedTypeChecked,
  {
    plugins: {
      unicorn,
    },
    rules: {
      ...unicorn.configs.unopinionated.rules,
      // Disable rules with auto-fixes that can break code
      'unicorn/no-array-for-each': 'off', // forEach on custom types doesn't have [Symbol.iterator]
      'unicorn/no-useless-undefined': 'off', // breaks mockReturnValue(undefined) → mockReturnValue()
      'unicorn/prefer-single-call': 'off', // incorrectly combines non-Array push() calls
      'unicorn/prefer-global-this': 'off', // prefer window in renderer for clarity
    },
  },
  {
    languageOptions: {
      parserOptions: {
        projectService: {
          allowDefaultProject: ['*.js', '*.mjs'],
        },
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  {
    files: ['*.config.*', 'vitest.config.ts', 'electron.vite.config.ts'],
    ...tseslint.configs.disableTypeChecked,
  },
  reactPlugin.configs.flat.recommended,
  reactHooks.configs.flat.recommended,
  reactPlugin.configs.flat['jsx-runtime'],
  prettierConfig,
  {
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-unsafe-assignment': 'error',
      '@typescript-eslint/no-unsafe-member-access': 'error',
      '@typescript-eslint/no-unsafe-call': 'error',
      '@typescript-eslint/no-unsafe-return': 'error',
      '@typescript-eslint/no-unsafe-argument': 'error',
    },
  },
  {
    files: ['*.config.*', 'vitest.config.ts', 'electron.vite.config.ts'],
    rules: {
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-unsafe-assignment': 'off',
      '@typescript-eslint/no-unsafe-member-access': 'off',
      '@typescript-eslint/no-unsafe-call': 'off',
      '@typescript-eslint/no-unsafe-return': 'off',
      '@typescript-eslint/no-unsafe-argument': 'off',
    },
  },
  {
    files: [
      '**/*.test.ts',
      '**/*.test.tsx',
      '**/*.spec.ts',
      '**/*.spec.tsx',
      'tests/e2e/**/*.ts',
      'src/renderer/src/test/**',
      'src/test/**',
    ],
    rules: {
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-unsafe-assignment': 'off',
      '@typescript-eslint/no-unsafe-member-access': 'off',
      '@typescript-eslint/no-unsafe-call': 'off',
      '@typescript-eslint/no-unsafe-return': 'off',
      '@typescript-eslint/no-unsafe-argument': 'off',
      '@typescript-eslint/require-await': 'off',
      '@typescript-eslint/no-misused-promises': 'off',
      '@typescript-eslint/unbound-method': 'off',
      '@typescript-eslint/no-floating-promises': 'off',
      'react-hooks/rules-of-hooks': 'off',
    },
  },
  {
    settings: {
      react: {
        version: 'detect',
      },
    },
  },
  {
    // StatusBar uses setState in effects for two intentional patterns that are safe:
    // 1. Caching last known cursor coords/elevation (lines 77-84) to prevent UI jiggling
    //    when cursor leaves map - updates only when props change, no infinite loop risk
    // 2. Initializing form state from locked range (lines 91-96) - one-way sync from store
    //    to local form state, no infinite loop risk
    files: ['src/renderer/src/components/StatusBar.tsx'],
    rules: {
      'react-hooks/set-state-in-effect': 'off',
    },
  },
  {
    // Number input components use setState in effects to sync local display string state
    // from numeric prop values. This is intentional - allows typing "empty" during editing
    // while syncing from external changes (undo, selection change). Safe pattern with
    // no infinite loop risk since effect only runs when prop value changes.
    files: ['src/renderer/src/components/properties/inputs/*.tsx'],
    rules: {
      'react-hooks/set-state-in-effect': 'off',
    },
  },
  {
    // electron-vite compiles main process to CJS which doesn't support top-level await.
    // Must use app.whenReady().then() pattern instead.
    files: ['src/main/**/*.ts'],
    rules: {
      'unicorn/prefer-top-level-await': 'off',
    },
  }
)
