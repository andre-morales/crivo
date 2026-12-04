import type { IConfiguration } from 'dependency-cruiser';
import baseConfig from '../../.dependency-cruiser.ts';

/**
 * Extended dependency-cruiser config used only by `pnpm analyze:arch`.
 * Adds advisory informal-boundary checks (`warn`/`info`) and stability metrics
 * without adding noise to `pnpm lint`.
 */
const config: IConfiguration = {
	...baseConfig,
	forbidden: [
		...(baseConfig.forbidden ?? []),
		{
			name: 'no-type-circular',
			severity: 'info',
			comment:
				'Informal boundary note: cycle includes type-only edges (safe at runtime, worth unwinding during refactors).',
			from: {},
			to: {
				circular: true
			}
		},
		{
			name: 'finance-type-imports-from-server',
			severity: 'info',
			comment:
				'Informal boundary note: finance/ imports domain types from server/db/schema.ts (type-only; consider relocating shared domain types if finance/ is ever extracted).',
			from: {
				path: '^src/lib/finance/',
				pathNot: '\\.test\\.ts$'
			},
			to: {
				path: '^src/lib/server/',
				dependencyTypes: ['type-only']
			}
		},
		{
			name: 'not-to-orphan',
			severity: 'warn',
			comment: 'Module appears unreferenced within src/ (outside SvelteKit entry points).',
			from: {
				orphan: true,
				path: '^src/',
				pathNot: [
					'(^|/)\\+.*\\.(ts|js|svelte)$',
					'^src/hooks(\\.server|\\.client)?\\.ts$',
					'^src/app\\.(d\\.ts|css|html)$',
					'^src/styles/',
					'\\.test\\.ts$'
				]
			},
			to: {}
		},
		{
			name: 'no-cross-route-imports',
			severity: 'warn',
			comment:
				'Route-local components or schemas should stay local to their route; promote shared code to src/lib/.',
			from: {
				path: '^src/routes/([^/]+)/',
				pathNot: '\\.test\\.ts$'
			},
			to: {
				path: '^src/routes/(?!$1/)[^/]+/'
			}
		}
	],
	options: {
		...baseConfig.options,
		metrics: true
	}
};

export default config;
