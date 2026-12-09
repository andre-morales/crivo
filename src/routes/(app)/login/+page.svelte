<script lang="ts">
	import { enhance } from '$app/forms';
	import AuthCard from '#lib/components/auth/AuthCard.svelte';
	import type { ActionData } from './$types';

	const { form }: { form: ActionData } = $props();
</script>

<AuthCard title="Entrar" subtitle="Acesse sua carteira no Crivo." error={form?.error ?? null}>
	<form method="POST" use:enhance class="stack">
		<label class="field">
			<span>Usuário</span>
			<input
				class="input input--lg"
				name="username"
				type="text"
				autocomplete="username"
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
				autocomplete="current-password"
				required
			/>
		</label>

		<button class="btn btn--filled btn--lg" type="submit">Entrar</button>
	</form>

	{#snippet footer()}
		Não tem conta? <a class="inline-link" href="/register">Criar conta</a>
	{/snippet}
</AuthCard>
