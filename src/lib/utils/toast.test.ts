import { describe, expect, it } from 'vitest';
import {
	DEFAULT_TOAST_DURATION_MS,
	ERROR_TOAST_DURATION_MS,
	parseFormToast,
	parseToastPayload,
	resolveToastDurationMs
} from './toast';

describe('parseToastPayload', () => {
	it('parses all supported variants and trims message whitespace', () => {
		expect(parseToastPayload({ variant: 'success', message: '  Ativo removido.  ' })).toEqual({
			variant: 'success',
			message: 'Ativo removido.'
		});
		expect(parseToastPayload({ variant: 'error', message: 'Erro.' })).toEqual({
			variant: 'error',
			message: 'Erro.'
		});
		expect(parseToastPayload({ variant: 'warning', message: 'Atenção.' })).toEqual({
			variant: 'warning',
			message: 'Atenção.'
		});
		expect(parseToastPayload({ variant: 'info', message: 'Sincronizado.' })).toEqual({
			variant: 'info',
			message: 'Sincronizado.'
		});
	});

	it('strips extra fields from objects', () => {
		expect(
			parseToastPayload({
				variant: 'success',
				message: 'Premissas atualizadas.',
				extraField: 123
			})
		).toEqual({
			variant: 'success',
			message: 'Premissas atualizadas.'
		});
	});

	it('returns null for invalid shapes, unsupported variants, or blank messages', () => {
		expect(parseToastPayload(null)).toBeNull();
		expect(parseToastPayload(undefined)).toBeNull();
		expect(parseToastPayload([])).toBeNull();
		expect(parseToastPayload({})).toBeNull();
		expect(parseToastPayload({ variant: 'danger', message: 'Ok' })).toBeNull();
		expect(parseToastPayload({ variant: 'info', message: '   ' })).toBeNull();
		expect(parseToastPayload({ variant: 'info', message: 123 })).toBeNull();
	});
});

describe('parseFormToast', () => {
	it('extracts and normalizes a namespaced toast alongside unrelated form fields', () => {
		expect(
			parseFormToast({
				createdId: 42,
				toast: { variant: 'success', message: '  Ativo cadastrado.  ' }
			})
		).toEqual({
			variant: 'success',
			message: 'Ativo cadastrado.'
		});
	});

	it('returns null for un-namespaced objects, missing toast, or invalid payloads', () => {
		expect(parseFormToast({ variant: 'success', message: 'Sem namespace' })).toBeNull();
		expect(parseFormToast(null)).toBeNull();
		expect(parseFormToast({})).toBeNull();
		expect(parseFormToast({ toast: { variant: 'info', message: '   ' } })).toBeNull();
	});
});

describe('resolveToastDurationMs', () => {
	it('uses 4000ms default and 6000ms for errors', () => {
		expect(resolveToastDurationMs({ variant: 'success', message: 'Ok' })).toBe(
			DEFAULT_TOAST_DURATION_MS
		);
		expect(resolveToastDurationMs({ variant: 'warning', message: 'Ok' })).toBe(
			DEFAULT_TOAST_DURATION_MS
		);
		expect(resolveToastDurationMs({ variant: 'info', message: 'Ok' })).toBe(
			DEFAULT_TOAST_DURATION_MS
		);
		expect(resolveToastDurationMs({ variant: 'error', message: 'Erro' })).toBe(
			ERROR_TOAST_DURATION_MS
		);
	});
});
