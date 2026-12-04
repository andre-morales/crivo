import { defineConfig } from 'repomix';

export default defineConfig({
	include: ['src/**/*.ts', 'src/**/*.svelte', 'src/**/*.css'],
	ignore: {
		useGitignore: true,
		useDefaultPatterns: true,
		customPatterns: ['**/*.test.ts', '.analysis/**', '.svelte-kit/**', 'build/**', 'dist/**']
	},
	output: {
		filePath: '.analysis/skeleton.md',
		style: 'markdown',
		compress: true,
		removeComments: true,
		removeEmptyLines: true,
		showLineNumbers: false,
		fileSummary: true,
		directoryStructure: true
	}
});
