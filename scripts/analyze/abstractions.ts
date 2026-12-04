/**
 * Narrowly scoped `ts-morph` v28 structural audit detecting symbol-level
 * over-abstraction and typing escape hatches not covered by off-the-shelf CLIs.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import {
	type ExportedDeclarations,
	type FunctionDeclaration,
	Node,
	Project,
	type SourceFile,
	SyntaxKind
} from 'ts-morph';

/** Exported symbol in `src/lib/` referenced by only a single production importer. */
export interface SingleImporterExport {
	file: string;
	symbol: string;
	kind: string;
	importer: string;
}

/** Exported function whose body simply delegates to another call with forwarded arguments. */
export interface ThinPassThroughWrapper {
	file: string;
	line: number;
	name: string;
	callee: string;
	statementCount: number;
}

/** Polymorphic abstraction (`abstract class` or class-implemented `interface`) with <= 1 implementation. */
export interface SingleImplementationAbstraction {
	file: string;
	line: number;
	name: string;
	kind: 'abstract-class' | 'interface';
	implementations: string[];
}

/** Location of a typing escape hatch (`Omit`, `Pick`, non-`const` `as`, or explicit `any`). */
export interface TypingEscapeHatch {
	file: string;
	line: number;
	kind: 'Omit' | 'Pick' | 'as-cast' | 'explicit-any';
	snippet: string;
}

/** Complete output written to `.analysis/abstractions.json`. */
export interface AbstractionReport {
	scannedTsFiles: number;
	scannedSvelteFiles: number;
	singleImporterExports: {
		lib: SingleImporterExport[];
		dbSchema: SingleImporterExport[];
	};
	thinPassThroughWrappers: ThinPassThroughWrapper[];
	singleImplementationAbstractions: SingleImplementationAbstraction[];
	typingEscapeHatches: {
		counts: Record<TypingEscapeHatch['kind'], number>;
		items: TypingEscapeHatch[];
	};
}

const MAX_WRAPPER_STATEMENTS = 3;
const MAX_SNIPPET_LENGTH = 90;
const SVELTE_SCRIPT_PATTERN = /<script\b[^>]*>([\s\S]*?)<\/script>/gu;
const IMPORT_STATEMENT_PATTERN =
	/import\s+(?:type\s+)?(?:(?:\*\s+as\s+\w+)|(?:\{([^}]+)\})|(\w+))(?:\s*,\s*\{([^}]+)\})?\s+from\s+['"]([^'"]+)['"]/gu;

/**
 * Run the 4 symbol-level over-abstraction checks across production `src/` files.
 */
export function analyzeAbstractions(projectRoot: string): AbstractionReport {
	const project = new Project({
		tsConfigFilePath: join(projectRoot, 'tsconfig.json'),
		skipAddingFilesFromTsConfig: false
	});

	const prodFiles = project
		.getSourceFiles()
		.filter((sf) => isProductionSrcFile(projectRoot, sf.getFilePath()));

	const svelteImports = collectSvelteImports(projectRoot);
	const singleImporterExports = findSingleImporterExports(projectRoot, prodFiles, svelteImports);
	const thinPassThroughWrappers = findThinPassThroughWrappers(projectRoot, prodFiles);
	const singleImplementationAbstractions = findSingleImplementationAbstractions(
		projectRoot,
		prodFiles
	);
	const typingEscapeHatches = findTypingEscapeHatches(projectRoot, prodFiles);

	return {
		scannedTsFiles: prodFiles.length,
		scannedSvelteFiles: svelteImports.fileCount,
		singleImporterExports,
		thinPassThroughWrappers,
		singleImplementationAbstractions,
		typingEscapeHatches
	};
}

/**
 * Check whether an absolute file path is a production TypeScript file inside `src/`.
 */
function isProductionSrcFile(projectRoot: string, absPath: string): boolean {
	const rel = toPosixRel(projectRoot, absPath);
	if (!rel.startsWith('src/') || rel.endsWith('.test.ts') || rel.endsWith('.d.ts')) {
		return false;
	}
	return rel.endsWith('.ts');
}

/**
 * Convert an absolute path to a normalized POSIX path relative to the repo root.
 */
function toPosixRel(projectRoot: string, absPath: string): string {
	return relative(projectRoot, absPath).replaceAll('\\', '/');
}

interface SvelteImportIndex {
	fileCount: number;
	importersByTarget: Map<string, Map<string, Set<string>>>;
}

/**
 * Scan `.svelte` `<script>` blocks to map resolved TS module targets to imported symbols per Svelte file.
 */
function collectSvelteImports(projectRoot: string): SvelteImportIndex {
	const sveltePaths = walkFiles(join(projectRoot, 'src'), '.svelte');
	const importersByTarget = new Map<string, Map<string, Set<string>>>();

	for (const absPath of sveltePaths) {
		const content = readFileSync(absPath, 'utf8');
		const importerRel = toPosixRel(projectRoot, absPath);

		for (const scriptMatch of content.matchAll(SVELTE_SCRIPT_PATTERN)) {
			const scriptBody = captureGroup(scriptMatch, 1);
			recordScriptImports(projectRoot, absPath, importerRel, scriptBody, importersByTarget);
		}
	}

	return {
		fileCount: sveltePaths.length,
		importersByTarget
	};
}

/**
 * Parse ES import statements in a Svelte `<script>` block and index them by resolved target file.
 */
function recordScriptImports(
	projectRoot: string,
	importerAbs: string,
	importerRel: string,
	scriptBody: string,
	importersByTarget: Map<string, Map<string, Set<string>>>
): void {
	for (const match of scriptBody.matchAll(IMPORT_STATEMENT_PATTERN)) {
		const namedA = captureGroup(match, 1);
		const defaultName = captureGroup(match, 2);
		const namedB = captureGroup(match, 3);
		const specifier = captureGroup(match, 4);

		const targetRel = resolveImportSpecifier(projectRoot, importerAbs, specifier);
		if (!targetRel) {
			continue;
		}

		const symbolNames = extractImportedSymbolNames(defaultName, namedA, namedB);
		if (symbolNames.length === 0) {
			continue;
		}

		let symbolMap = importersByTarget.get(targetRel);
		if (!symbolMap) {
			symbolMap = new Map<string, Set<string>>();
			importersByTarget.set(targetRel, symbolMap);
		}

		for (const sym of symbolNames) {
			let importers = symbolMap.get(sym);
			if (!importers) {
				importers = new Set<string>();
				symbolMap.set(sym, importers);
			}
			importers.add(importerRel);
		}
	}
}

/**
 * Safely read an optional regex capture group as a string.
 */
function captureGroup(match: RegExpExecArray, index: number): string {
	return match.at(index) ?? '';
}

/**
 * Extract original exported symbol names from default and named import clauses.
 */
function extractImportedSymbolNames(defaultName: string, namedA: string, namedB: string): string[] {
	const names: string[] = [];
	if (defaultName.length > 0) {
		names.push('default');
	}
	const combinedNamed = `${namedA},${namedB}`;
	for (const rawPart of combinedNamed.split(',')) {
		const cleaned = rawPart
			.trim()
			.replace(/^type\s+/u, '')
			.split(/\s+as\s+/u)[0]
			?.trim();
		if (cleaned) {
			names.push(cleaned);
		}
	}
	return names;
}

/**
 * Resolve `#lib/*` or relative specifiers from a `.svelte` file to a repo-relative `.ts` path.
 */
function resolveImportSpecifier(
	projectRoot: string,
	importerAbs: string,
	specifier: string
): string | null {
	let candidateBase: string | null = null;
	if (specifier.startsWith('#lib/')) {
		candidateBase = join(projectRoot, 'src/lib', specifier.slice('#lib/'.length));
	} else if (specifier.startsWith('.')) {
		candidateBase = resolve(dirname(importerAbs), specifier);
	}
	if (!candidateBase) {
		return null;
	}
	const normalized = candidateBase.endsWith('.ts') ? candidateBase : `${candidateBase}.ts`;
	return toPosixRel(projectRoot, normalized);
}

/**
 * Recursively collect files with the given extension under a directory.
 */
function walkFiles(dirPath: string, extension: string): string[] {
	const results: string[] = [];
	for (const entry of readdirSync(dirPath, { withFileTypes: true })) {
		const fullPath = join(dirPath, entry.name);
		if (entry.isDirectory()) {
			results.push(...walkFiles(fullPath, extension));
		} else if (entry.isFile() && entry.name.endsWith(extension)) {
			results.push(fullPath);
		}
	}
	return results;
}

/**
 * Find exported symbols under `src/lib/` imported by exactly one production file.
 */
function findSingleImporterExports(
	projectRoot: string,
	prodFiles: SourceFile[],
	svelteImports: SvelteImportIndex
): { lib: SingleImporterExport[]; dbSchema: SingleImporterExport[] } {
	const importersByTarget = new Map<string, Map<string, Set<string>>>();

	for (const sf of prodFiles) {
		const importerRel = toPosixRel(projectRoot, sf.getFilePath());
		for (const imp of sf.getImportDeclarations()) {
			const targetFile = imp.getModuleSpecifierSourceFile();
			if (!targetFile) {
				continue;
			}
			const targetRel = toPosixRel(projectRoot, targetFile.getFilePath());
			if (!targetRel.startsWith('src/lib/')) {
				continue;
			}
			indexTsImportDeclaration(targetRel, importerRel, imp, importersByTarget);
		}
	}

	mergeImportIndexes(importersByTarget, svelteImports.importersByTarget);

	const lib: SingleImporterExport[] = [];
	const dbSchema: SingleImporterExport[] = [];

	for (const sf of prodFiles) {
		const fileRel = toPosixRel(projectRoot, sf.getFilePath());
		if (!fileRel.startsWith('src/lib/')) {
			continue;
		}
		const symbolMap = importersByTarget.get(fileRel);
		for (const [symbolName, decls] of sf.getExportedDeclarations()) {
			const importers = symbolMap?.get(symbolName);
			if (importers?.size !== 1) {
				continue;
			}
			const [onlyImporter] = [...importers];
			if (!onlyImporter || onlyImporter === fileRel) {
				continue;
			}
			const entry: SingleImporterExport = {
				file: fileRel,
				symbol: symbolName,
				kind: describeDeclarationKind(decls[0]),
				importer: onlyImporter
			};
			if (fileRel === 'src/lib/server/db/schema.ts') {
				dbSchema.push(entry);
			} else {
				lib.push(entry);
			}
		}
	}

	lib.sort((a, b) => a.file.localeCompare(b.file) || a.symbol.localeCompare(b.symbol));
	dbSchema.sort((a, b) => a.symbol.localeCompare(b.symbol));

	return { lib, dbSchema };
}

/**
 * Record named, default, and namespace imports from a TS `ImportDeclaration`.
 */
function indexTsImportDeclaration(
	targetRel: string,
	importerRel: string,
	imp: ReturnType<SourceFile['getImportDeclarations']>[number],
	index: Map<string, Map<string, Set<string>>>
): void {
	let symbolMap = index.get(targetRel);
	if (!symbolMap) {
		symbolMap = new Map<string, Set<string>>();
		index.set(targetRel, symbolMap);
	}

	const addSymbol = (name: string): void => {
		let set = symbolMap.get(name);
		if (!set) {
			set = new Set<string>();
			symbolMap.set(name, set);
		}
		set.add(importerRel);
	};

	if (imp.getDefaultImport()) {
		addSymbol('default');
	}
	for (const named of imp.getNamedImports()) {
		addSymbol(named.getName());
	}
	if (imp.getNamespaceImport()) {
		const targetSf = imp.getModuleSpecifierSourceFile();
		if (targetSf) {
			for (const exportedName of targetSf.getExportedDeclarations().keys()) {
				addSymbol(exportedName);
			}
		}
	}
}

/**
 * Merge Svelte importer sets into the main target -> symbol -> importers map.
 */
function mergeImportIndexes(
	target: Map<string, Map<string, Set<string>>>,
	source: Map<string, Map<string, Set<string>>>
): void {
	for (const [file, symbolMap] of source) {
		let destSymbolMap = target.get(file);
		if (!destSymbolMap) {
			destSymbolMap = new Map<string, Set<string>>();
			target.set(file, destSymbolMap);
		}
		for (const [sym, importers] of symbolMap) {
			let destSet = destSymbolMap.get(sym);
			if (!destSet) {
				destSet = new Set<string>();
				destSymbolMap.set(sym, destSet);
			}
			for (const imp of importers) {
				destSet.add(imp);
			}
		}
	}
}

/**
 * Return a compact human-readable kind label for an exported AST declaration.
 */
function describeDeclarationKind(decl: ExportedDeclarations | undefined): string {
	if (!decl) {
		return 'unknown';
	}
	switch (decl.getKind()) {
		case SyntaxKind.FunctionDeclaration:
			return 'function';
		case SyntaxKind.ClassDeclaration:
			return 'class';
		case SyntaxKind.InterfaceDeclaration:
			return 'interface';
		case SyntaxKind.TypeAliasDeclaration:
			return 'type';
		case SyntaxKind.VariableDeclaration:
			return 'const';
		default:
			return decl.getKindName();
	}
}

/**
 * Detect exported functions that merely delegate parameters to a single inner call.
 */
function findThinPassThroughWrappers(
	projectRoot: string,
	prodFiles: SourceFile[]
): ThinPassThroughWrapper[] {
	const wrappers: ThinPassThroughWrapper[] = [];

	for (const sf of prodFiles) {
		const fileRel = toPosixRel(projectRoot, sf.getFilePath());
		for (const fn of sf.getFunctions()) {
			const wrapper = inspectFunctionForPassThrough(fileRel, fn);
			if (wrapper) {
				wrappers.push(wrapper);
			}
		}
	}

	wrappers.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
	return wrappers;
}

/**
 * Inspect a single exported function declaration to see if it is a thin pass-through wrapper.
 */
function inspectFunctionForPassThrough(
	fileRel: string,
	fn: FunctionDeclaration
): ThinPassThroughWrapper | null {
	if (!fn.isExported()) {
		return null;
	}
	const name = fn.getName();
	if (!name) {
		return null;
	}
	const body = fn.getBody();
	if (!body || !Node.isBlock(body)) {
		return null;
	}
	const statements = body.getStatements();
	if (statements.length === 0 || statements.length > MAX_WRAPPER_STATEMENTS) {
		return null;
	}

	const lastStatement = statements.at(-1)?.asKind(SyntaxKind.ReturnStatement);
	if (!lastStatement) {
		return null;
	}
	const returnedExpr = unwrapAwait(lastStatement.getExpression());
	if (!returnedExpr || !Node.isCallExpression(returnedExpr)) {
		return null;
	}

	const paramNames = new Set(fn.getParameters().map((p) => p.getName()));
	if (paramNames.size === 0) {
		return null;
	}

	const forwardedParams = countForwardedParams(returnedExpr.getArguments(), paramNames);
	const allStatementsSimple =
		statements.length === 1 ||
		statements.slice(0, -1).every((st) => st.getKind() === SyntaxKind.VariableStatement);
	if (!allStatementsSimple || forwardedParams < Math.ceil(paramNames.size / 2)) {
		return null;
	}

	const calleeText = returnedExpr.getExpression().getText().replaceAll(/\s+/gu, ' ');
	if (calleeText.startsWith('new ') || calleeText === 'd') {
		return null;
	}

	return {
		file: fileRel,
		line: fn.getStartLineNumber(),
		name,
		callee: calleeText,
		statementCount: statements.length
	};
}

/**
 * Unwrap an optional `await` expression to inspect the underlying call.
 */
function unwrapAwait(expr: Node | undefined): Node | undefined {
	if (!expr) {
		return undefined;
	}
	return Node.isAwaitExpression(expr) ? expr.getExpression() : expr;
}

/**
 * Count how many of the function's own parameter names appear directly in the inner call arguments.
 */
function countForwardedParams(args: Node[], paramNames: Set<string>): number {
	let count = 0;
	for (const arg of args) {
		const text = arg.getText();
		if (paramNames.has(text)) {
			count++;
		}
	}
	return count;
}

/**
 * Detect `abstract class` declarations or class-implemented `interface` declarations with <= 1 implementation.
 */
function findSingleImplementationAbstractions(
	projectRoot: string,
	prodFiles: SourceFile[]
): SingleImplementationAbstraction[] {
	const subclassesByBase = new Map<string, Set<string>>();
	const implementersByInterface = new Map<string, Set<string>>();

	for (const sf of prodFiles) {
		const fileRel = toPosixRel(projectRoot, sf.getFilePath());
		for (const cls of sf.getClasses()) {
			const clsName = cls.getName() ?? '<anonymous>';
			const clsLabel = `${fileRel}#${clsName}`;

			const baseClass = cls.getBaseClass();
			if (baseClass) {
				const key = `${toPosixRel(projectRoot, baseClass.getSourceFile().getFilePath())}#${baseClass.getName() ?? ''}`;
				addToMapSet(subclassesByBase, key, clsLabel);
			}

			for (const impl of cls.getImplements()) {
				const typeSym = impl.getExpression().getType().getSymbol();
				const decl = typeSym?.getDeclarations()[0];
				if (decl && Node.isInterfaceDeclaration(decl)) {
					const key = `${toPosixRel(projectRoot, decl.getSourceFile().getFilePath())}#${decl.getName()}`;
					addToMapSet(implementersByInterface, key, clsLabel);
				}
			}
		}
	}

	const findings: SingleImplementationAbstraction[] = [];

	for (const sf of prodFiles) {
		const fileRel = toPosixRel(projectRoot, sf.getFilePath());
		for (const cls of sf.getClasses()) {
			if (!cls.isAbstract()) {
				continue;
			}
			const name = cls.getName() ?? '<anonymous>';
			const impls = [...(subclassesByBase.get(`${fileRel}#${name}`) ?? [])];
			if (impls.length <= 1) {
				findings.push({
					file: fileRel,
					line: cls.getStartLineNumber(),
					name,
					kind: 'abstract-class',
					implementations: impls
				});
			}
		}

		for (const iface of sf.getInterfaces()) {
			if (!iface.isExported()) {
				continue;
			}
			const name = iface.getName();
			const impls = [...(implementersByInterface.get(`${fileRel}#${name}`) ?? [])];
			if (impls.length === 1) {
				findings.push({
					file: fileRel,
					line: iface.getStartLineNumber(),
					name,
					kind: 'interface',
					implementations: impls
				});
			}
		}
	}

	findings.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
	return findings;
}

/**
 * Add a value into a `Map<string, Set<string>>`.
 */
function addToMapSet(map: Map<string, Set<string>>, key: string, value: string): void {
	let set = map.get(key);
	if (!set) {
		set = new Set<string>();
		map.set(key, set);
	}
	set.add(value);
}

/**
 * Find `Omit<...>`, `Pick<...>`, non-`const` `as` casts, and explicit `any` annotations in production `src/` TypeScript files.
 */
function findTypingEscapeHatches(
	projectRoot: string,
	prodFiles: SourceFile[]
): { counts: Record<TypingEscapeHatch['kind'], number>; items: TypingEscapeHatch[] } {
	const counts: Record<TypingEscapeHatch['kind'], number> = {
		Omit: 0,
		Pick: 0,
		'as-cast': 0,
		'explicit-any': 0
	};
	const items: TypingEscapeHatch[] = [];

	for (const sf of prodFiles) {
		const fileRel = toPosixRel(projectRoot, sf.getFilePath());

		for (const typeRef of sf.getDescendantsOfKind(SyntaxKind.TypeReference)) {
			const typeName = typeRef.getTypeName().getText();
			if (typeName === 'Omit' || typeName === 'Pick') {
				counts[typeName]++;
				items.push({
					file: fileRel,
					line: typeRef.getStartLineNumber(),
					kind: typeName,
					snippet: compactSnippet(typeRef.getText())
				});
			}
		}

		for (const asExpr of sf.getDescendantsOfKind(SyntaxKind.AsExpression)) {
			const targetType = asExpr.getTypeNode()?.getText().trim();
			if (targetType === 'const') {
				continue;
			}
			counts['as-cast']++;
			items.push({
				file: fileRel,
				line: asExpr.getStartLineNumber(),
				kind: 'as-cast',
				snippet: compactSnippet(asExpr.getText())
			});
		}

		for (const anyNode of sf.getDescendantsOfKind(SyntaxKind.AnyKeyword)) {
			counts['explicit-any']++;
			items.push({
				file: fileRel,
				line: anyNode.getStartLineNumber(),
				kind: 'explicit-any',
				snippet: compactSnippet(anyNode.getParent()?.getText() ?? anyNode.getText())
			});
		}
	}

	items.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
	return { counts, items };
}

/**
 * Collapse whitespace and truncate a source snippet for compact reporting.
 */
function compactSnippet(raw: string): string {
	const singleLine = raw.replaceAll(/\s+/gu, ' ').trim();
	if (singleLine.length <= MAX_SNIPPET_LENGTH) {
		return singleLine;
	}
	return `${singleLine.slice(0, MAX_SNIPPET_LENGTH - 3)}...`;
}
