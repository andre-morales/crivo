import { describe, expect, it } from 'vitest';
import { parseLoginForm, parseRegisterForm } from '#lib/server/auth/schemas';

/**
 * Build a FormData instance from raw string key/value pairs.
 */
function makeFormData(entries: Record<string, string>): FormData {
	const fd = new FormData();
	for (const [key, value] of Object.entries(entries)) {
		fd.set(key, value);
	}
	return fd;
}

describe('auth form schemas', () => {
	it('normalizes username and preserves password whitespace on login', () => {
		const res = parseLoginForm(makeFormData({ username: '  Andre.Silva  ', password: '  abc  ' }));
		expect(res).toEqual({
			ok: true,
			data: { username: 'andre.silva', password: '  abc  ' }
		});
	});

	it('rejects empty username or password on login', () => {
		expect(parseLoginForm(makeFormData({ username: '   ', password: 'secret' }))).toEqual({
			ok: false,
			error: 'Informe o usuário.'
		});
		expect(parseLoginForm(makeFormData({ username: 'andre', password: '' }))).toEqual({
			ok: false,
			error: 'Informe a senha.'
		});
	});

	it('validates username rules, password length, and confirmation on register', () => {
		const valid = parseRegisterForm(
			makeFormData({
				username: 'User_01-Test',
				password: ' 12345 ',
				confirmPassword: ' 12345 '
			})
		);
		expect(valid).toEqual({
			ok: true,
			data: { username: 'user_01-test', password: ' 12345 ' }
		});

		expect(
			parseRegisterForm(
				makeFormData({
					username: 'ab',
					password: 'password',
					confirmPassword: 'password'
				})
			).ok
		).toBe(false);

		expect(
			parseRegisterForm(
				makeFormData({
					username: 'invalid user',
					password: 'password',
					confirmPassword: 'password'
				})
			).ok
		).toBe(false);

		expect(
			parseRegisterForm(
				makeFormData({
					username: 'validuser',
					password: '12345',
					confirmPassword: '12345'
				})
			)
		).toEqual({
			ok: false,
			error: 'A senha deve ter pelo menos 6 caracteres.'
		});

		expect(
			parseRegisterForm(
				makeFormData({
					username: 'validuser',
					password: 'password1',
					confirmPassword: 'password2'
				})
			)
		).toEqual({
			ok: false,
			error: 'As senhas não coincidem.'
		});
	});
});
