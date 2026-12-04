/**
 * Orchestrates the advisory static-analysis suite (`pnpm analyze:arch`),
 * writes raw per-tool reports into `.analysis/`, and synthesizes a compact
 * `.analysis/SUMMARY.md` executive index tailored for LLM-assisted refactors.
 */
import { execFile } from 'node:child_process';
import { mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { performance } from 'node:perf_hooks';
import { type LanguageInfo, tokei } from '@kitschpatrol/tokei';
import { type AbstractionReport, analyzeAbstractions } from './abstractions.ts';

const PROJECT_ROOT = process.cwd();
const OUT_DIR = join(PROJECT_ROOT, '.analysis');
const BIN_DIR = join(PROJECT_ROOT, 'node_modules', '.bin');
const MAX_BUFFER_BYTES = 32 * 1024 * 1024;

interface DepcruiseViolation {
	type: string;
	from: string;
	to: string;
	rule: { severity: 'error' | 'warn' | 'info' | 'ignore'; name: string };
}

interface DepcruiseModule {
	source: string;
	dependencies: Array<{ resolved?: string; circular?: boolean }>;
	dependents?: string[];
	instability?: number;
	orphan?: boolean;
}

interface DepcruiseFolder {
	name: string;
	moduleCount: number;
	afferentCouplings: number;
	efferentCouplings: number;
	instability: number;
}

interface DepcruiseReport {
	modules: DepcruiseModule[];
	folders?: DepcruiseFolder[];
	summary: {
		violations: DepcruiseViolation[];
		error: number;
		warn: number;
		info: number;
		totalCruised: number;
		totalDependenciesCruised: number;
	};
}

interface SonarFinding {
	file: string;
	line: number;
	score: number;
	message: string;
}

interface FtaRawEntry {
	file_name: string;
	cyclo: number;
	line_count: number;
	fta_score: number;
	assessment: string;
}

interface FtaEntry {
	fileName: string;
	cyclo: number;
	lineCount: number;
	ftaScore: number;
	assessment: string;
}

interface JscpdClone {
	lines: number;
	tokens: number;
	firstFile: { name: string; start: number; end: number };
	secondFile: { name: string; start: number; end: number };
}

interface JscpdReport {
	statistics: {
		total: {
			lines: number;
			clones: number;
			duplicatedLines: number;
			percentage: number;
		};
	};
	duplicates: JscpdClone[];
}

interface TimedResult<T> {
	data: T;
	elapsedMs: number;
}

interface AnalysisBundle {
	tokei: TimedResult<LanguageInfo[]>;
	depcruise: TimedResult<DepcruiseReport>;
	sonar: TimedResult<SonarFinding[]>;
	fta: TimedResult<FtaEntry[]>;
	jscpd: TimedResult<JscpdReport>;
	repomix: TimedResult<{ filePath: string }>;
	abstractions: TimedResult<AbstractionReport>;
}

/**
 * Run all 7 analyzers concurrently, save raw artifacts, and write `.analysis/SUMMARY.md`.
 */
async function main(): Promise<void> {
	const totalStart = performance.now();
	await rm(OUT_DIR, { recursive: true, force: true });
	await mkdir(OUT_DIR, { recursive: true });

	console.log('Running architecture analysis suite...');

	const [tokeiRes, depcruiseRes, sonarRes, ftaRes, jscpdRes, repomixRes, abstractionsRes] =
		await Promise.all([
			timed('tokei', runTokei),
			timed('dependency-cruiser', runDepcruise),
			timed('eslint-plugin-sonarjs', runSonar),
			timed('fta-cli', runFta),
			timed('jscpd (loose)', runLooseJscpd),
			timed('repomix (--compress)', runRepomix),
			timed('ts-morph (abstractions)', runAbstractions)
		]);

	const bundle: AnalysisBundle = {
		tokei: tokeiRes,
		depcruise: depcruiseRes,
		sonar: sonarRes,
		fta: ftaRes,
		jscpd: jscpdRes,
		repomix: repomixRes,
		abstractions: abstractionsRes
	};

	const artifactStats = await collectArtifactStats();
	const summary = buildSummaryMarkdown(bundle, artifactStats);
	await writeFile(join(OUT_DIR, 'SUMMARY.md'), summary, 'utf8');

	const totalElapsed = Math.round(performance.now() - totalStart);
	console.log(`\nDone in ${totalElapsed}ms -> .analysis/SUMMARY.md`);
}

/**
 * Execute an analysis step, recording wall-clock timing and logging completion.
 */
async function timed<T>(label: string, task: () => Promise<T>): Promise<TimedResult<T>> {
	const start = performance.now();
	const data = await task();
	const elapsedMs = Math.round(performance.now() - start);
	console.log(`  [ok] ${label} (${elapsedMs}ms)`);
	return { data, elapsedMs };
}

/**
 * Count lines of code, comments, and blanks across `src/` and `tests/` via native Rust `tokei`.
 */
async function runTokei(): Promise<LanguageInfo[]> {
	const data = await tokei({
		include: ['src', 'tests'],
		files: true
	});
	await writeFile(join(OUT_DIR, 'tokei.json'), `${JSON.stringify(data, null, 2)}\n`, 'utf8');
	return data;
}

/**
 * Run `dependency-cruiser` with advisory rules + stability metrics and emit split JSON files.
 */
async function runDepcruise(): Promise<DepcruiseReport> {
	const fullOutPath = join(OUT_DIR, '.depcruise-full.json');
	await runBin('depcruise', [
		'src',
		'--config',
		'scripts/analyze/depcruise.config.ts',
		'--metrics',
		'--output-type',
		'json',
		'--output-to',
		fullOutPath
	]);
	const raw = await readFile(fullOutPath, 'utf8');
	await rm(fullOutPath, { force: true });

	const parsed = JSON.parse(raw) as DepcruiseReport;
	const violationsPayload = {
		summary: {
			error: parsed.summary.error,
			warn: parsed.summary.warn,
			info: parsed.summary.info,
			totalCruised: parsed.summary.totalCruised,
			totalDependenciesCruised: parsed.summary.totalDependenciesCruised
		},
		violations: parsed.summary.violations
	};
	const metricsPayload = {
		folders: (parsed.folders ?? []).filter((f) => f.name.startsWith('src')),
		modules: parsed.modules
			.filter((m) => m.source.startsWith('src/') && !m.source.endsWith('.test.ts'))
			.map((m) => ({
				source: m.source,
				fanIn: m.dependents?.length ?? 0,
				fanOut: m.dependencies.length,
				instability: Number((m.instability ?? 0).toFixed(3)),
				orphan: Boolean(m.orphan)
			}))
	};

	await Promise.all([
		writeFile(
			join(OUT_DIR, 'depcruise-violations.json'),
			`${JSON.stringify(violationsPayload, null, 2)}\n`,
			'utf8'
		),
		writeFile(
			join(OUT_DIR, 'depcruise-metrics.json'),
			`${JSON.stringify(metricsPayload, null, 2)}\n`,
			'utf8'
		)
	]);

	return parsed;
}

/**
 * Run standalone advisory ESLint `sonarjs/cognitive-complexity` across `src/`.
 */
async function runSonar(): Promise<SonarFinding[]> {
	const outPath = join(OUT_DIR, 'sonarjs.json');
	await runBin(
		'eslint',
		[
			'--config',
			'scripts/analyze/eslint.config.js',
			'--format',
			'json',
			'--output-file',
			outPath,
			'src'
		],
		{ allowNonZero: true }
	);
	const raw = await readFile(outPath, 'utf8');
	const results = JSON.parse(raw) as Array<{
		filePath: string;
		messages: Array<{ ruleId: string | null; line: number; message: string }>;
	}>;

	const findings: SonarFinding[] = [];
	for (const fileResult of results) {
		const relPath = relative(PROJECT_ROOT, fileResult.filePath).replaceAll('\\', '/');
		for (const msg of fileResult.messages) {
			if (msg.ruleId !== 'sonarjs/cognitive-complexity') {
				continue;
			}
			const scoreMatch = /from (\d+) to/u.exec(msg.message);
			const score = scoreMatch ? Number(scoreMatch[1]) : 0;
			findings.push({
				file: relPath,
				line: msg.line,
				score,
				message: msg.message
			});
		}
	}

	findings.sort((a, b) => b.score - a.score || a.file.localeCompare(b.file) || a.line - b.line);
	return findings;
}

/**
 * Run native Rust `fta-cli` maintainability analysis across `src/`.
 */
async function runFta(): Promise<FtaEntry[]> {
	const stdout = await runBin('fta', ['src', '--json']);
	const rawEntries = JSON.parse(stdout) as FtaRawEntry[];
	const entries: FtaEntry[] = rawEntries
		.filter((entry) => !entry.file_name.endsWith('.test.ts'))
		.map((entry) => ({
			fileName: entry.file_name.startsWith('src/') ? entry.file_name : `src/${entry.file_name}`,
			cyclo: entry.cyclo,
			lineCount: entry.line_count,
			ftaScore: entry.fta_score,
			assessment: entry.assessment
		}))
		.sort((a, b) => b.ftaScore - a.ftaScore);

	await writeFile(join(OUT_DIR, 'fta.json'), `${JSON.stringify(entries, null, 2)}\n`, 'utf8');
	return entries;
}

/**
 * Run a looser, non-failing `jscpd` scan to surface near-miss duplication clusters.
 */
async function runLooseJscpd(): Promise<JscpdReport> {
	const tmpDir = join(OUT_DIR, '.jscpd-tmp');
	await runBin(
		'jscpd',
		[
			'src',
			'--ignore',
			'**/*.test.ts',
			'--min-lines',
			'6',
			'--min-tokens',
			'50',
			'--threshold',
			'100',
			'--reporters',
			'json',
			'--output',
			tmpDir,
			'--silent'
		],
		{ allowNonZero: true }
	);

	const raw = await readFile(join(tmpDir, 'jscpd-report.json'), 'utf8');
	await writeFile(join(OUT_DIR, 'jscpd.json'), raw, 'utf8');
	await rm(tmpDir, { recursive: true, force: true });

	return JSON.parse(raw) as JscpdReport;
}

/**
 * Generate `.analysis/skeleton.md` via `repomix --compress` using Tree-sitter.
 */
async function runRepomix(): Promise<{ filePath: string }> {
	await runBin('repomix', ['--config', 'scripts/analyze/repomix.config.ts', '--quiet']);
	return { filePath: '.analysis/skeleton.md' };
}

/**
 * Run the focused `ts-morph` v28 over-abstraction audit and write `.analysis/abstractions.json`.
 */
async function runAbstractions(): Promise<AbstractionReport> {
	const report = analyzeAbstractions(PROJECT_ROOT);
	await writeFile(
		join(OUT_DIR, 'abstractions.json'),
		`${JSON.stringify(report, null, 2)}\n`,
		'utf8'
	);
	return report;
}

/**
 * Execute a local `node_modules/.bin` executable and return its stdout.
 */
async function runBin(
	binName: string,
	args: string[],
	options?: { allowNonZero?: boolean }
): Promise<string> {
	const binPath = join(BIN_DIR, binName);
	return new Promise<string>((resolvePromise, rejectPromise) => {
		execFile(binPath, args, { cwd: PROJECT_ROOT, maxBuffer: MAX_BUFFER_BYTES }, (error, stdout) => {
			if (error && !options?.allowNonZero) {
				rejectPromise(new Error(error.message));
				return;
			}
			resolvePromise(stdout);
		});
	});
}

interface ArtifactStat {
	name: string;
	kb: string;
	lines: number;
}

/**
 * Measure size and line count of every generated artifact in `.analysis/`.
 */
async function collectArtifactStats(): Promise<ArtifactStat[]> {
	const entries = await readdir(OUT_DIR);
	const stats: ArtifactStat[] = [];

	for (const name of entries.sort()) {
		if (name.startsWith('.')) {
			continue;
		}
		const fullPath = join(OUT_DIR, name);
		const fileStat = await stat(fullPath);
		if (!fileStat.isFile()) {
			continue;
		}
		const content = await readFile(fullPath, 'utf8');
		const lines = content.split('\n').length;
		stats.push({
			name,
			kb: (fileStat.size / 1024).toFixed(1),
			lines
		});
	}

	return stats;
}

/**
 * Synthesize a compact LLM-first Markdown executive report from all 7 tool outputs.
 */
function buildSummaryMarkdown(bundle: AnalysisBundle, artifacts: ArtifactStat[]): string {
	const sections: string[] = [
		'# Crivo Architecture Analysis Summary',
		'',
		`Generated: ${new Date().toISOString()}`,
		'',
		'Start here before reading raw JSON reports or source files. For full codebase API signatures without function bodies, open `.analysis/skeleton.md`.',
		'',
		buildFootprintSection(bundle.tokei.data),
		buildDepcruiseSection(bundle.depcruise.data),
		buildComplexitySection(bundle.sonar.data, bundle.fta.data),
		buildAbstractionsSection(bundle.abstractions.data),
		buildDuplicationSection(bundle.jscpd.data),
		buildArtifactIndexSection(artifacts)
	];

	return `${sections.join('\n')}\n`;
}

/**
 * Format Section 1: Codebase footprint by language, directory, and top 15 largest production files.
 */
function buildFootprintSection(languages: LanguageInfo[]): string {
	const sortedLangs = [...languages].sort((a, b) => b.code - a.code);
	const allReports = languages.flatMap((lang) =>
		(lang.reports ?? []).map((report) => ({
			...report,
			path: report.name.replaceAll('\\', '/').replace(/^\.\//u, ''),
			language: lang.language
		}))
	);

	const prodReports = allReports.filter(
		(r) => r.path.startsWith('src/') && !r.path.endsWith('.test.ts')
	);

	const dirRollup = new Map<string, { files: number; code: number; comments: number }>();
	for (const report of allReports) {
		const bucket = classifyDirectoryBucket(report.path);
		const current = dirRollup.get(bucket) ?? { files: 0, code: 0, comments: 0 };
		current.files++;
		current.code += report.code;
		current.comments += report.comments;
		dirRollup.set(bucket, current);
	}

	const lines: string[] = [
		'## 1. Codebase Footprint (`@kitschpatrol/tokei`)',
		'',
		'### By Language (`src/` + `tests/`)',
		'| Language | Files | Code | Comments | Blanks | Total |',
		'| --- | ---: | ---: | ---: | ---: | ---: |'
	];

	for (const lang of sortedLangs) {
		lines.push(
			`| ${lang.language} | ${lang.files} | ${lang.code} | ${lang.comments} | ${lang.blanks} | ${lang.lines} |`
		);
	}

	lines.push(
		'',
		'### By Architectural Area',
		'| Area | Files | Code | Comments |',
		'| --- | ---: | ---: | ---: |'
	);

	for (const [bucket, totals] of [...dirRollup.entries()].sort((a, b) => b[1].code - a[1].code)) {
		lines.push(`| \`${bucket}\` | ${totals.files} | ${totals.code} | ${totals.comments} |`);
	}

	lines.push(
		'',
		'### Top 15 Largest Production Files (by Code LOC)',
		'| File | Code | Comments | Blanks | Total |',
		'| --- | ---: | ---: | ---: | ---: |'
	);

	for (const file of [...prodReports].sort((a, b) => b.code - a.code).slice(0, 15)) {
		lines.push(
			`| \`${file.path}\` | ${file.code} | ${file.comments} | ${file.blanks} | ${file.lines} |`
		);
	}

	return lines.join('\n');
}

/**
 * Group a repo-relative path into a top-level architectural bucket.
 */
function classifyDirectoryBucket(relPath: string): string {
	if (relPath.startsWith('tests/')) {
		return 'tests/';
	}
	if (relPath.endsWith('.test.ts')) {
		return 'src/ (unit tests)';
	}
	if (relPath.startsWith('src/lib/finance/')) {
		return 'src/lib/finance/';
	}
	if (relPath.startsWith('src/lib/server/')) {
		return 'src/lib/server/';
	}
	if (relPath.startsWith('src/lib/components/')) {
		return 'src/lib/components/';
	}
	if (relPath.startsWith('src/lib/utils/')) {
		return 'src/lib/utils/';
	}
	if (relPath.startsWith('src/routes/')) {
		return 'src/routes/';
	}
	if (relPath.startsWith('src/styles/')) {
		return 'src/styles/';
	}
	return 'src/ (root)';
}

/**
 * Format Section 2: Boundary violations, informal warnings, and coupling hubs.
 */
function buildDepcruiseSection(report: DepcruiseReport): string {
	const prodModules = report.modules.filter(
		(m) => m.source.startsWith('src/') && !m.source.endsWith('.test.ts')
	);

	const byRule = new Map<string, { severity: string; count: number; samples: string[] }>();
	for (const v of report.summary.violations) {
		const existing = byRule.get(v.rule.name) ?? {
			severity: v.rule.severity,
			count: 0,
			samples: []
		};
		existing.count++;
		if (existing.samples.length < 3) {
			existing.samples.push(`${v.from} -> ${v.to}`);
		}
		byRule.set(v.rule.name, existing);
	}

	const lines: string[] = [
		'',
		'## 2. Architecture & Coupling (`dependency-cruiser`)',
		'',
		`- Modules cruised: **${report.summary.totalCruised}** (${report.summary.totalDependenciesCruised} dependencies)`,
		`- Violations: **${report.summary.error}** errors, **${report.summary.warn}** warnings, **${report.summary.info}** info notes`
	];

	if (byRule.size > 0) {
		lines.push(
			'',
			'### Boundary & Informal-Coupling Findings',
			'| Rule | Severity | Count | Sample Edges |',
			'| --- | --- | ---: | --- |'
		);
		for (const [ruleName, info] of byRule) {
			lines.push(
				`| \`${ruleName}\` | ${info.severity} | ${info.count} | ${info.samples.map((s) => `\`${s}\``).join(', ')} |`
			);
		}
	}

	const topFanIn = [...prodModules]
		.sort((a, b) => (b.dependents?.length ?? 0) - (a.dependents?.length ?? 0))
		.slice(0, 15);
	const topFanOut = [...prodModules]
		.sort((a, b) => b.dependencies.length - a.dependencies.length)
		.slice(0, 15);

	lines.push(
		'',
		'### Top 15 Fan-In Hubs (Highest Blast Radius)',
		'| Module | Fan-In | Fan-Out | Instability |',
		'| --- | ---: | ---: | ---: |'
	);
	for (const mod of topFanIn) {
		lines.push(
			`| \`${mod.source}\` | ${mod.dependents?.length ?? 0} | ${mod.dependencies.length} | ${(mod.instability ?? 0).toFixed(2)} |`
		);
	}

	lines.push(
		'',
		'### Top 15 Fan-Out Coordinators (Most Dependencies)',
		'| Module | Fan-Out | Fan-In | Instability |',
		'| --- | ---: | ---: | ---: |'
	);
	for (const mod of topFanOut) {
		lines.push(
			`| \`${mod.source}\` | ${mod.dependencies.length} | ${mod.dependents?.length ?? 0} | ${(mod.instability ?? 0).toFixed(2)} |`
		);
	}

	return lines.join('\n');
}

/**
 * Format Section 3: Function-level cognitive complexity (`sonarjs`) + file-level maintainability (`fta-cli`).
 */
function buildComplexitySection(sonar: SonarFinding[], fta: FtaEntry[]): string {
	const lines: string[] = [
		'',
		'## 3. Complexity Hotspots (`eslint-plugin-sonarjs` + `fta-cli`)',
		'',
		`### Top 20 Functions by Cognitive Complexity (threshold >= 8; total flagged: ${sonar.length})`,
		'| Score | Location |',
		'| ---: | --- |'
	];

	for (const item of sonar.slice(0, 20)) {
		lines.push(`| **${item.score}** | \`${item.file}:${item.line}\` |`);
	}

	lines.push(
		'',
		'### Top 15 TypeScript Files by FTA Maintainability Score (lower is better)',
		'| FTA Score | Cyclo | LOC | Assessment | File |',
		'| ---: | ---: | ---: | --- | --- |'
	);

	for (const entry of fta.slice(0, 15)) {
		lines.push(
			`| ${entry.ftaScore.toFixed(2)} | ${entry.cyclo} | ${entry.lineCount} | ${entry.assessment} | \`${entry.fileName}\` |`
		);
	}

	return lines.join('\n');
}

/**
 * Format Section 4: Symbol-level over-abstraction & typing escape-hatch signals (`ts-morph`).
 */
function buildAbstractionsSection(report: AbstractionReport): string {
	const { counts } = report.typingEscapeHatches;
	const lines: string[] = [
		'',
		'## 4. Over-Abstraction & Typing Signals (`ts-morph`)',
		'',
		`- Scanned **${report.scannedTsFiles}** production \`.ts\` files + **${report.scannedSvelteFiles}** \`.svelte\` files for importer tracking`,
		`- Single-importer exports in \`src/lib/\`: **${report.singleImporterExports.lib.length}** (+ ${report.singleImporterExports.dbSchema.length} in \`db/schema.ts\`)`,
		`- Thin pass-through wrappers: **${report.thinPassThroughWrappers.length}**`,
		`- Single-implementation abstractions: **${report.singleImplementationAbstractions.length}**`,
		`- Typing escape hatches: \`Omit\`=${counts.Omit}, \`Pick\`=${counts.Pick}, \`as\` casts=${counts['as-cast']}, explicit \`any\`=${counts['explicit-any']}`
	];

	if (report.thinPassThroughWrappers.length > 0) {
		lines.push(
			'',
			'### Thin Pass-Through Wrapper Candidates (top 15)',
			'| Function | Delegates To | Statements |',
			'| --- | --- | ---: |'
		);
		for (const item of report.thinPassThroughWrappers.slice(0, 15)) {
			lines.push(
				`| \`${item.file}:${item.line}\` (\`${item.name}\`) | \`${item.callee}\` | ${item.statementCount} |`
			);
		}
	}

	if (report.singleImplementationAbstractions.length > 0) {
		lines.push(
			'',
			'### Single-Implementation Abstractions',
			'| Kind | Declaration | Implementations |',
			'| --- | --- | --- |'
		);
		for (const item of report.singleImplementationAbstractions) {
			const implText =
				item.implementations.length > 0
					? item.implementations.map((i) => `\`${i}\``).join(', ')
					: '_none_';
			lines.push(
				`| ${item.kind} | \`${item.file}:${item.line}\` (\`${item.name}\`) | ${implText} |`
			);
		}
	}

	if (report.singleImporterExports.lib.length > 0) {
		lines.push(
			'',
			'### Single-Importer Exports in `src/lib/` (top 20; full list in `.analysis/abstractions.json`)',
			'| Export | Kind | Only Production Importer |',
			'| --- | --- | --- |'
		);
		for (const item of report.singleImporterExports.lib.slice(0, 20)) {
			lines.push(`| \`${item.file}\` → \`${item.symbol}\` | ${item.kind} | \`${item.importer}\` |`);
		}
	}

	if (report.typingEscapeHatches.items.length > 0) {
		lines.push(
			'',
			'### Typing Escape Hatches (top 15; full list in `.analysis/abstractions.json`)',
			'| Kind | Location | Snippet |',
			'| --- | --- | --- |'
		);
		for (const item of report.typingEscapeHatches.items.slice(0, 15)) {
			const safeSnippet = item.snippet.replaceAll('|', '\\|');
			lines.push(`| \`${item.kind}\` | \`${item.file}:${item.line}\` | \`${safeSnippet}\` |`);
		}
	}

	return lines.join('\n');
}

/**
 * Format Section 5: Near-miss duplication clusters from the looser `jscpd` run.
 */
function buildDuplicationSection(report: JscpdReport): string {
	const total = report.statistics.total;
	const sortedClones = [...report.duplicates].sort((a, b) => b.lines - a.lines);

	const lines: string[] = [
		'',
		'## 5. Near-Miss Duplication (`jscpd` loose pass: min 6 lines / 50 tokens)',
		'',
		`- Duplicated lines: **${total.duplicatedLines}** / ${total.lines} (**${total.percentage.toFixed(2)}%**) across **${total.clones}** clone pairs`
	];

	if (sortedClones.length > 0) {
		lines.push(
			'',
			'### Top 15 Clone Pairs',
			'| Lines | Tokens | First Occurrence | Second Occurrence |',
			'| ---: | ---: | --- | --- |'
		);
		for (const clone of sortedClones.slice(0, 15)) {
			lines.push(
				`| ${clone.lines} | ${clone.tokens} | \`${clone.firstFile.name}:${clone.firstFile.start}-${clone.firstFile.end}\` | \`${clone.secondFile.name}:${clone.secondFile.start}-${clone.secondFile.end}\` |`
			);
		}
	}

	return lines.join('\n');
}

/**
 * Format Section 6: Index of all `.analysis/` artifacts with sizes and intended usage.
 */
function buildArtifactIndexSection(artifacts: ArtifactStat[]): string {
	const descriptions: Record<string, string> = {
		'skeleton.md':
			'Tree-sitter compressed API surface of all `src/` files (read instead of full files)',
		'tokei.json': 'Full per-language and per-file LOC/comments/blanks counts (`src/` + `tests/`)',
		'depcruise-violations.json': 'All hard + informal dependency-cruiser rule findings',
		'depcruise-metrics.json': 'Per-folder and per-module fan-in, fan-out, and instability metrics',
		'sonarjs.json': 'Full ESLint `sonarjs/cognitive-complexity` JSON report',
		'fta.json': 'Full Rust `fta-cli` Halstead + cyclomatic + maintainability JSON report',
		'abstractions.json':
			'Full `ts-morph` single-importer, thin-wrapper, abstraction, and escape-hatch report',
		'jscpd.json': 'Full loose-threshold near-miss clone report'
	};

	const lines: string[] = [
		'',
		'## 6. Artifact Index (`.analysis/`)',
		'',
		'| Artifact | Size (KB) | Lines | Purpose |',
		'| --- | ---: | ---: | --- |'
	];

	for (const art of artifacts) {
		const desc = descriptions[art.name] ?? 'Analysis artifact';
		lines.push(`| \`.analysis/${art.name}\` | ${art.kb} | ${art.lines} | ${desc} |`);
	}

	return lines.join('\n');
}

await main();
