import js from '@eslint/js';
import { defineConfig } from 'eslint/config';
import prettier from 'eslint-config-prettier';
import svelte from 'eslint-plugin-svelte';
import globals from 'globals';
import ts from 'typescript-eslint';

export default defineConfig(
	{
		ignores: [
			'.svelte-kit/',
			'build/',
			'data/',
			'dist/',
			'drizzle/*.sql',
			'drizzle/meta/',
			'node_modules/'
		]
	},
	js.configs.all,
	...ts.configs.all,
	...svelte.configs.all,
	prettier,
	...svelte.configs.prettier,
	{
		languageOptions: {
			globals: {
				...globals.browser,
				...globals.node
			},
			parserOptions: {
				projectService: true,
				tsconfigRootDir: import.meta.dirname,
				extraFileExtensions: ['.svelte']
			}
		},
		rules: {
			// -- Typescript lint rules --
			'@typescript-eslint/array-type': ['error', { default: 'array-simple' }],
			'@typescript-eslint/switch-exhaustiveness-check': [
				'error',
				{ considerDefaultExhaustiveForUnions: true }
			],
			// SvelteKit's error() and redirect() throw HttpError/Redirect control-flow objects, not Error instances
			'@typescript-eslint/only-throw-error': 'off',
			// SvelteKit load functions and actions are conventionally async even when backed by synchronous SQLite queries
			'@typescript-eslint/require-await': 'off',
			// Interpolating numbers and primitives in template literals is clear and idiomatic
			'@typescript-eslint/restrict-template-expressions': 'off',
			// Some other overkill rules that are very hard to adhere to (and not very worth it)
			'@typescript-eslint/no-magic-numbers': 'off',
			'@typescript-eslint/no-non-null-assertion': 'off',
			'@typescript-eslint/prefer-readonly-parameter-types': 'off',
			'@typescript-eslint/strict-boolean-expressions': 'off',
			'@typescript-eslint/no-unsafe-type-assertion': 'off',
			'@typescript-eslint/naming-convention': 'off',
			'@typescript-eslint/explicit-function-return-type': 'off',
			'@typescript-eslint/no-use-before-define': 'off',
			'@typescript-eslint/consistent-return': 'off',
			'@typescript-eslint/max-params': 'off',
			'@typescript-eslint/prefer-destructuring': 'off',
			'@typescript-eslint/no-empty-object-type': 'off',

			// -- JS lint rules --
			'max-lines-per-function': ['error', { max: 300 }],
			'max-lines': ['error', { max: 1750 }],
			'sort-imports': ['error', { ignoreDeclarationSort: true, ignoreCase: true }],
			// Conflicts with @typescript-eslint/switch-exhaustiveness-check where default: marks unions exhaustive
			'default-case': 'off',
			'capitalized-comments': 'off',
			'one-var': 'off',
			'sort-keys': 'off',
			'id-length': 'off',
			'max-statements': 'off',
			'no-ternary': 'off',
			'func-style': 'off',
			'require-unicode-regexp': 'off',
			'prefer-named-capture-group': 'off',
			'no-inline-comments': 'off',
			'no-negated-condition': 'off',
			'no-undefined': 'off',
			'no-await-in-loop': 'off',
			'no-plusplus': 'off',
			'no-continue': 'off',
			'no-bitwise': 'off',
			complexity: 'off',
			'arrow-body-style': 'off'
		}
	},
	{
		files: ['**/*.test.ts'],
		rules: {
			'max-lines-per-function': ['error', { max: 450 }]
		}
	},
	{
		files: ['src/lib/finance/*.ts'],
		rules: {
			'no-restricted-imports': [
				'error',
				{
					patterns: [
						{
							group: ['./assets/*', './assets/**', '#lib/finance/assets/*'],
							message:
								'Root finance primitives must stay scope-agnostic and cannot import from assets/.'
						},
						{
							group: ['./portfolio/*', './portfolio/**', '#lib/finance/portfolio/*'],
							message:
								'Root finance primitives must stay scope-agnostic and cannot import from portfolio/.'
						}
					]
				}
			]
		}
	},
	{
		files: ['src/lib/finance/assets/**/*.ts'],
		rules: {
			'no-restricted-imports': [
				'error',
				{
					patterns: [
						{
							group: [
								'../portfolio/*',
								'../portfolio/**',
								'../../portfolio/*',
								'../../portfolio/**',
								'#lib/finance/portfolio/*'
							],
							message:
								'Single-asset modules under finance/assets/ cannot import from multi-asset finance/portfolio/.'
						}
					]
				}
			]
		}
	},
	{
		files: ['**/*.svelte', '**/*.svelte.ts', '**/*.svelte.js'],
		languageOptions: {
			parserOptions: {
				projectService: true,
				tsconfigRootDir: import.meta.dirname,
				extraFileExtensions: ['.svelte'],
				parser: ts.parser
			}
		},
		rules: {
			// Local root-mounted app; plain root-relative hrefs like "/settings" are cleaner than resolve()
			'svelte/no-navigation-without-resolve': 'off',
			// Svelte 5 snippet renders ({@render children()}) trigger false-positive unsafe-call errors under svelte-eslint-parser
			'@typescript-eslint/no-unsafe-call': 'off',
			// Svelte 5 `generics="T extends Foo"` is lowered to `type T = Foo` by svelte-eslint-parser, triggering false positives when Foo is a default type parameter
			'@typescript-eslint/no-unnecessary-type-arguments': 'off',
			'svelte/block-lang': ['error', { script: ['ts'] }],
			'svelte/sort-attributes': 'off',
			// Global design-system classes live in src/styles/*.css outside component <style> blocks
			'svelte/no-unused-class-name': 'off',
			// Scoped .class selectors are preferred over #id and bare element selectors
			'svelte/consistent-selector-style': 'off'
		}
	}
);
