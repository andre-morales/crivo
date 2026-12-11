<script lang="ts">
	import { Eye, EyeOff, RefreshCw } from '@lucide/svelte';
	import { enhance } from '$app/forms';
	import Callout from '#lib/components/ui/Callout.svelte';
	import Combobox, { type ComboboxOption } from '#lib/components/ui/Combobox.svelte';
	import type { GeminiModelOption } from '#lib/server/ai/drivers/gemini/models';
	import type { ActionData, PageData } from './$types';

	const { data, form }: { data: PageData; form: ActionData } = $props();

	let apiKey = $derived(data.gemini.apiKey);
	let selectedModel = $derived(data.gemini.model);
	let models = $derived<GeminiModelOption[]>(data.models);
	let modelsError = $derived<string | null>(data.modelsError);

	let showApiKey = $state(false);
	let loadingModels = $state(false);
	let saving = $state(false);

	const modelOptions = $derived<ComboboxOption[]>(
		models.map((m) => ({
			value: m.id,
			label: m.displayName,
			description: m.description
		}))
	);

	async function handleRefreshModels() {
		loadingModels = true;
		modelsError = null;
		try {
			const response = await fetch('/api/settings/gemini-models', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ apiKey })
			});
			const payload = (await response.json()) as {
				ok: boolean;
				models?: GeminiModelOption[];
				error?: string;
			};
			if (!payload.ok) {
				modelsError = payload.error ?? 'Erro ao carregar modelos do Gemini.';
				return;
			}
			models = payload.models ?? [];
		} catch {
			modelsError = 'Não foi possível conectar aos servidores do Gemini.';
		} finally {
			loadingModels = false;
		}
	}
</script>

<section class="header">
	<h1>Configurações</h1>
	<p class="muted">Preferências gerais da conta e integrações.</p>
</section>

<div class="stack">
	<section class="card panel">
		<div class="head">
			<div>
				<h2>Gemini (Google AI)</h2>
				<p class="muted">
					Chave de API e modelo padrão compatível com chamadas de ferramentas e leitura de
					documentos.
				</p>
			</div>
		</div>

		{#if form?.geminiError}
			<div class="alert">
				<Callout variant="error">{form.geminiError}</Callout>
			</div>
		{/if}

		{#if modelsError}
			<div class="alert">
				<Callout variant="warning">{modelsError}</Callout>
			</div>
		{/if}

		<form
			method="POST"
			action="?/saveGemini"
			class="form"
			use:enhance={() => {
				saving = true;
				return async ({ update }) => {
					try {
						await update({ reset: false });
					} finally {
						saving = false;
					}
				};
			}}
		>
			<div class="field">
				<label for="gemini-api-key">Chave de API do Gemini</label>
				<div class="row">
					<input
						id="gemini-api-key"
						name="geminiApiKey"
						type={showApiKey ? 'text' : 'password'}
						class="input grow"
						autocomplete="off"
						placeholder="AIza..."
						bind:value={apiKey}
					/>
					<button
						type="button"
						class="btn btn--outlined btn--md"
						title={showApiKey ? 'Ocultar chave' : 'Mostrar chave'}
						onclick={() => (showApiKey = !showApiKey)}
					>
						{#if showApiKey}
							<EyeOff size={16} />
						{:else}
							<Eye size={16} />
						{/if}
					</button>
				</div>
			</div>

			<div class="field">
				<label for="gemini-model">Modelo Gemini</label>
				<div class="row">
					<div class="grow">
						<Combobox
							id="gemini-model"
							name="geminiModel"
							options={modelOptions}
							value={selectedModel}
							onChange={(next: string) => {
								selectedModel = next;
							}}
							placeholder="Ex.: gemini-2.5-flash"
							emptyMessage={apiKey.trim()
								? 'Nenhum modelo compatível encontrado.'
								: 'Informe a chave de API e clique em Buscar modelos.'}
						/>
					</div>
					<button
						type="button"
						class="btn btn--outlined btn--md"
						disabled={loadingModels || !apiKey.trim()}
						onclick={handleRefreshModels}
					>
						<RefreshCw size={15} class={loadingModels ? 'spin' : undefined} />
						{loadingModels ? 'Buscando...' : 'Buscar modelos'}
					</button>
				</div>
				{#if models.length > 0}
					<span class="hint muted">
						{models.length} modelos compatíveis com ferramentas e documentos carregados em tempo real.
					</span>
				{/if}
			</div>

			<div class="actions">
				<button type="submit" class="btn btn--filled btn--lg" disabled={saving}>
					{saving ? 'Salvando...' : 'Salvar preferências'}
				</button>
			</div>
		</form>
	</section>
</div>

<style lang="scss">
	@use 'tokens' as *;

	.header {
		margin-bottom: 1.5rem;

		h1 {
			margin: 0 0 0.25rem;
			font-size: 1.45rem;
		}

		p {
			margin: 0;
		}
	}

	.stack {
		display: flex;
		flex-direction: column;
		gap: 1.25rem;
	}

	.panel {
		max-width: 680px;

		.head {
			margin-bottom: 1rem;

			h2 {
				margin: 0 0 0.25rem;
				font-size: 1.1rem;
			}

			p {
				margin: 0;
				font-size: 0.88rem;
			}
		}

		.alert {
			margin-bottom: 1rem;
		}

		.form {
			display: flex;
			flex-direction: column;
			gap: 1rem;
		}

		.row {
			display: flex;
			align-items: center;
			gap: 0.5rem;

			.grow {
				flex: 1;
				min-width: 0;
			}
		}

		.hint {
			font-size: 0.8rem;
			font-weight: 400;
		}

		.actions {
			display: flex;
			justify-content: flex-start;
			padding-top: 0.25rem;
		}
	}

	:global(.spin) {
		animation: spin 0.9s linear infinite;
	}

	@keyframes spin {
		from {
			transform: rotate(0deg);
		}
		to {
			transform: rotate(360deg);
		}
	}
</style>
