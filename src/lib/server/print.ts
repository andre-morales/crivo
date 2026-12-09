/**
 * Server-side rendering helper for standalone, script-free, print-optimized HTML documents.
 */
import type { Component } from 'svelte';
import { render } from 'svelte/server';

export interface PrintableHtmlOptions {
	title: string;
	lang?: string;
}

const HTML_ESCAPE_MAP: Record<string, string> = {
	'&': '&amp;',
	'<': '&lt;',
	'>': '&gt;',
	'"': '&quot;',
	"'": '&#39;'
};

/**
 * Escape text inserted into the HTML shell outside Svelte-rendered markup.
 */
function escapeHtmlAttrOrText(value: string): string {
	return value.replace(/[&<>"']/g, (char) => HTML_ESCAPE_MAP[char] ?? char);
}

/**
 * Strip Svelte hydration and control-flow comment anchors (`<!--[-->`, `<!--[0-->`, `<!--[-1-->`,
 * `<!--]-->`, `<!---->`) from static HTML.
 */
function stripHydrationComments(html: string): string {
	return html.replace(/<!--(?:!|\]|\[[-!\d]*)?-->/g, '');
}

/**
 * Render a Svelte 5 component (authored with `<svelte:options css="injected" />`) into a
 * self-contained, zero-JS `<!doctype html>` document suitable for printing or archiving as a BLOB.
 */
export function renderPrintableHtml<Props extends Record<string, unknown>>(
	component: Component<Props>,
	props: Props,
	options: PrintableHtmlOptions
): string {
	const rendered = render(component, { props });
	const lang = escapeHtmlAttrOrText(options.lang ?? 'pt-BR');
	const title = escapeHtmlAttrOrText(options.title);
	const head = stripHydrationComments(rendered.head).trim();
	const body = stripHydrationComments(rendered.body).trim();

	return [
		'<!doctype html>',
		`<html lang="${lang}">`,
		'<head>',
		'<meta charset="utf-8" />',
		'<meta name="viewport" content="width=device-width, initial-scale=1" />',
		`<title>${title}</title>`,
		head,
		'</head>',
		'<body>',
		body,
		'</body>',
		'</html>'
	]
		.filter((line) => line.length > 0)
		.join('\n');
}

/**
 * Render a printable Svelte component directly into a UTF-8 Buffer for SQLite BLOB persistence.
 */
export function renderPrintableHtmlBuffer<Props extends Record<string, unknown>>(
	component: Component<Props>,
	props: Props,
	options: PrintableHtmlOptions
): Buffer {
	return Buffer.from(renderPrintableHtml(component, props, options), 'utf8');
}

/**
 * Build standard security and caching headers for serving a standalone HTML report response.
 */
export function buildPrintableHtmlHeaders(downloadFilename?: string | null): HeadersInit {
	const headers: Record<string, string> = {
		'Content-Type': 'text/html; charset=utf-8',
		'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline';",
		'X-Content-Type-Options': 'nosniff',
		'Cache-Control': 'private, no-store'
	};
	if (downloadFilename) {
		headers['Content-Disposition'] = `attachment; filename="${downloadFilename}"`;
	}
	return headers;
}
