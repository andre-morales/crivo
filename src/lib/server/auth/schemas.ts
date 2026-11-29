/**
 * Zod form validation schemas for login and account registration.
 */
import { z } from 'zod';
import type { FormParseResult } from '#lib/server/forms';

const USERNAME_PATTERN = /^[a-z0-9._-]+$/;

const usernameSchema = z
	.string()
	.trim()
	.toLowerCase()
	.min(3, 'O usuário deve ter entre 3 e 32 caracteres (letras, números, ".", "_" ou "-").')
	.max(32, 'O usuário deve ter entre 3 e 32 caracteres (letras, números, ".", "_" ou "-").')
	.regex(
		USERNAME_PATTERN,
		'O usuário deve ter entre 3 e 32 caracteres (letras, números, ".", "_" ou "-").'
	);

const loginSchema = z.object({
	username: z.string().trim().toLowerCase().min(1, 'Informe o usuário.').pipe(usernameSchema),
	password: z.string().min(1, 'Informe a senha.')
});

const registerSchema = z
	.object({
		username: usernameSchema,
		password: z
			.string()
			.min(6, 'A senha deve ter pelo menos 6 caracteres.')
			.max(128, 'A senha deve ter no máximo 128 caracteres.'),
		confirmPassword: z.string()
	})
	.refine((data) => data.password === data.confirmPassword, {
		error: 'As senhas não coincidem.',
		path: ['confirmPassword']
	});

/**
 * Validate login credentials from a FormData payload without trimming password whitespace.
 */
export function parseLoginForm(
	formData: FormData
): FormParseResult<{ username: string; password: string }> {
	const result = loginSchema.safeParse({
		username: readFormString(formData, 'username'),
		password: readFormString(formData, 'password')
	});
	if (!result.success) {
		return {
			ok: false,
			error: result.error.issues[0]?.message ?? 'Dados de login inválidos.'
		};
	}
	return { ok: true, data: result.data };
}

/**
 * Validate new account registration fields from a FormData payload without trimming passwords.
 */
export function parseRegisterForm(
	formData: FormData
): FormParseResult<{ username: string; password: string }> {
	const result = registerSchema.safeParse({
		username: readFormString(formData, 'username'),
		password: readFormString(formData, 'password'),
		confirmPassword: readFormString(formData, 'confirmPassword')
	});
	if (!result.success) {
		return {
			ok: false,
			error: result.error.issues[0]?.message ?? 'Dados de cadastro inválidos.'
		};
	}
	return { ok: true, data: { username: result.data.username, password: result.data.password } };
}

/**
 * Read a string field from FormData without trimming, coercing missing/file values to `""`.
 */
function readFormString(formData: FormData, key: string): string {
	const value = formData.get(key);
	return typeof value === 'string' ? value : '';
}
