import { defineConfig } from 'eslint/config';
import sonarjs from 'eslint-plugin-sonarjs';
import svelte from 'eslint-plugin-svelte';
import ts from 'typescript-eslint';

/**
 * Standalone advisory ESLint 10 config used solely by `pnpm analyze:arch`
 * to measure function-level cognitive complexity across production `.ts` and `.svelte` files.
 */
export default defineConfig(
	{
		ignores: [
			'.analysis/',
			'.svelte-kit/',
			'build/',
			'data/',
			'dist/',
			'drizzle/',
			'node_modules/',
			'**/*.test.ts'
		]
	},
	...svelte.configs.base,
	{
		files: ['src/**/*.ts'],
		languageOptions: {
			parser: ts.parser
		},
		plugins: {
			sonarjs
		},
		rules: {
			'sonarjs/cognitive-complexity': ['warn', 8]
		}
	},
	{
		files: ['src/**/*.svelte'],
		languageOptions: {
			parserOptions: {
				parser: ts.parser
			}
		},
		plugins: {
			sonarjs
		},
		rules: {
			'sonarjs/cognitive-complexity': ['warn', 8]
		}
	}
);
