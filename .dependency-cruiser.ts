import type { IConfiguration } from 'dependency-cruiser';

const config: IConfiguration = {
	forbidden: [
		{
			name: 'no-circular',
			severity: 'error',
			comment:
				'Runtime imports in src/ must form an acyclic dependency graph to keep refactors predictable.',
			from: {},
			to: {
				circular: true,
				dependencyTypesNot: ['type-only'],
				viaOnly: {
					dependencyTypesNot: ['type-only']
				}
			}
		},
		{
			name: 'finance-root-no-upper-layers',
			severity: 'error',
			comment:
				'Root finance primitives (src/lib/finance/*.ts) must stay scope-agnostic and cannot import from assets/ or portfolio/.',
			from: {
				path: '^src/lib/finance/[^/]+\\.ts$',
				pathNot: '\\.test\\.ts$'
			},
			to: {
				path: '^src/lib/finance/(assets|portfolio)/'
			}
		},
		{
			name: 'finance-assets-no-portfolio',
			severity: 'error',
			comment:
				'Single-asset modules under src/lib/finance/assets/ cannot import from multi-asset src/lib/finance/portfolio/.',
			from: {
				path: '^src/lib/finance/assets/',
				pathNot: '\\.test\\.ts$'
			},
			to: {
				path: '^src/lib/finance/portfolio/'
			}
		},
		{
			name: 'finance-pure-runtime',
			severity: 'error',
			comment:
				'src/lib/finance/ must remain pure TypeScript with zero runtime imports from server/, routes/, components/, DB drivers, or Svelte.',
			from: {
				path: '^src/lib/finance/',
				pathNot: '\\.test\\.ts$'
			},
			to: {
				path: '^(src/lib/server/|src/routes/|src/lib/components/|node_modules/(drizzle-orm|better-sqlite3|svelte)/|\\$app/|\\$env/)',
				dependencyTypesNot: ['type-only']
			}
		},
		{
			name: 'bills-pure-runtime',
			severity: 'error',
			comment:
				'src/lib/bills/ must remain pure TypeScript with zero runtime imports from server/, routes/, components/, DB drivers, or Svelte.',
			from: {
				path: '^src/lib/bills/',
				pathNot: '\\.test\\.ts$'
			},
			to: {
				path: '^(src/lib/server/|src/routes/|src/lib/components/|node_modules/(drizzle-orm|better-sqlite3|svelte)/|\\$app/|\\$env/)',
				dependencyTypesNot: ['type-only']
			}
		},
		{
			name: 'server-no-routes',
			severity: 'error',
			comment:
				'src/lib/server/ must never depend on src/routes/, except printable Svelte templates under src/routes/(print)/.',
			from: {
				path: '^src/lib/server/'
			},
			to: {
				path: '^src/routes/',
				pathNot: '^src/routes/\\(print\\)/'
			}
		},
		{
			name: 'ui-components-domain-agnostic',
			severity: 'error',
			comment:
				'src/lib/components/ui/ primitives must remain domain-agnostic and cannot import finance, bills, server, routes, or domain component folders.',
			from: {
				path: '^src/lib/components/ui/'
			},
			to: {
				path: '^(src/lib/finance/|src/lib/bills/|src/lib/server/|src/routes/|src/lib/components/(auth|bills|charts|format|portfolio)/)'
			}
		},
		{
			name: 'import-review-domain-agnostic',
			severity: 'error',
			comment:
				'src/lib/components/import-review/ primitives must remain domain-agnostic and cannot import ai, finance, bills, server, routes, or domain component folders.',
			from: {
				path: '^src/lib/components/import-review/'
			},
			to: {
				path: '^(src/lib/ai/|src/lib/finance/|src/lib/bills/|src/lib/server/|src/routes/|src/lib/components/(auth|bills|charts|format|portfolio)/)'
			}
		},
		{
			name: 'client-no-server-runtime',
			severity: 'error',
			comment:
				'Client-reachable components, utils, and .svelte routes cannot import runtime values from src/lib/server/ (use `import type` or colocated `*.remote.ts` RPC modules).',
			from: {
				path: '^(src/lib/components/|src/lib/utils/|src/routes/.*\\.svelte$)',
				pathNot: '\\.(test|remote)\\.ts$'
			},
			to: {
				path: '^src/lib/server/',
				dependencyTypesNot: ['type-only']
			}
		},
		{
			name: 'no-barrel-index',
			severity: 'error',
			comment:
				'Avoid barrel index.ts files; import concrete modules directly (only src/lib/server/db/index.ts is exempted).',
			from: {},
			to: {
				path: '^src/.*/index\\.(ts|js)$',
				pathNot: '^src/lib/server/db/index\\.ts$'
			}
		}
	],
	options: {
		doNotFollow: {
			path: ['node_modules']
		},
		exclude: {
			path: ['^\\.svelte-kit/', '^build/', '^dist/', '^\\.analysis/', '^drizzle/', '^data/']
		},
		tsPreCompilationDeps: 'specify',
		tsConfig: {
			fileName: './tsconfig.json'
		},
		enhancedResolveOptions: {
			exportsFields: ['exports'],
			conditionNames: ['import', 'require', 'node', 'default', 'types'],
			mainFields: ['module', 'main', 'types', 'typings']
		}
	}
};

export default config;
