<script lang="ts">
	import { enhance } from '$app/forms';
	import AuthCard from '#lib/components/auth/AuthCard.svelte';
	import type { ActionData } from './$types';

	const { form }: { form: ActionData } = $props();
</script>

<AuthCard
	title="Criar conta"
	subtitle="Cadastre um usuário para gerenciar sua própria carteira."
	error={form?.error ?? null}
>
	<form method="POST" use:enhance class="stack">
		<label class="field">
			<span>Usuário</span>
			<input
				class="input input--lg"
				name="username"
				type="text"
				autocomplete="username"
				placeholder="Ex: joao.silva"
				value={form?.username ?? ''}
				required
			/>
		</label>

		<label class="field">
			<span>Senha</span>
			<input
				class="input input--lg"
				name="password"
				type="password"
				autocomplete="new-password"
				minlength={6}
				required
			/>
		</label>

		<label class="field">
			<span>Confirmar senha</span>
			<input
				class="input input--lg"
				name="confirmPassword"
				type="password"
				autocomplete="new-password"
				minlength={6}
				required
			/>
		</label>

		<button class="btn btn--filled btn--lg" type="submit">Criar conta</button>
	</form>

	{#snippet footer()}
		Já tem conta? <a class="inline-link" href="/login">Entrar</a>
	{/snippet}
</AuthCard>
