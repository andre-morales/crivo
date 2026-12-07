<script lang="ts">
	import { enhance } from '$app/forms';
	import Callout from '#lib/components/ui/Callout.svelte';
	import ModalDialog from '#lib/components/ui/ModalDialog.svelte';
	import type { MarketBenchmarkId } from '#lib/finance/interfaces';

	interface Props {
		open: boolean;
		onClose: () => void;
		marketBenchmarks: MarketBenchmarkId[];
	}

	const { open, marketBenchmarks, onClose }: Props = $props();

	let addingBenchmark = $state(false);
	let addError = $state<string | null>(null);
	let deletingSymbol = $state<MarketBenchmarkId | null>(null);

	// Depends on `open`: clears any stale inline add-benchmark error when the dialog closes.
	$effect(() => {
		if (!open) addError = null;
	});
</script>

<ModalDialog title="Benchmarks de mercado" {open} {onClose}>
	{#snippet subtitle()}
		Adicione tickers de índices ou ETFs. As cotações são baixadas automaticamente ao cadastrar e
		podem ser atualizadas em lote em
		<a href="/settings" class="inline-link">Configurações</a>.
	{/snippet}

	{#if addError}
		<Callout variant="error">{addError}</Callout>
	{/if}

	<form
		method="POST"
		action="?/addBenchmark"
		class="benchmark-form"
		use:enhance={() => {
			addingBenchmark = true;
			addError = null;
			return async ({ result, update }) => {
				await update();
				addingBenchmark = false;
				if (open && result.type === 'failure' && typeof result.data?.addError === 'string') {
					addError = result.data.addError;
				}
			};
		}}
	>
		<label class="field">
			<span>Ticker</span>
			<input
				class="input num"
				name="symbol"
				type="text"
				placeholder="Ex: IMAB11.SA, B5P211.SA, ^GSPC"
				required
			/>
		</label>

		<button class="btn btn--filled" type="submit" disabled={addingBenchmark}>
			{addingBenchmark ? 'Sincronizando...' : 'Adicionar e sincronizar'}
		</button>
	</form>

	<div class="benchmark-section">
		<h3 class="benchmark-section__title">
			Benchmarks cadastrados ({marketBenchmarks.length})
		</h3>
		{#if marketBenchmarks.length === 0}
			<p class="muted empty-benchmarks">Nenhum benchmark de mercado cadastrado.</p>
		{:else}
			<div class="benchmark-list">
				{#each marketBenchmarks as symbol (symbol)}
					<div class="benchmark-chip">
						<span class="num"><strong>{symbol}</strong></span>
						<form
							method="POST"
							action="?/deleteBenchmark"
							use:enhance={() => {
								deletingSymbol = symbol;
								return async ({ update }) => {
									await update();
									deletingSymbol = null;
								};
							}}
						>
							<input type="hidden" name="symbol" value={symbol} />
							<button
								class="btn btn--text btn--danger btn--sm"
								type="submit"
								disabled={deletingSymbol === symbol}
							>
								Remover
							</button>
						</form>
					</div>
				{/each}
			</div>
		{/if}
	</div>
</ModalDialog>

<style lang="scss">
	@use 'tokens' as *;

	.benchmark-form {
		display: flex;
		align-items: flex-end;
		gap: 0.65rem;
		flex-wrap: wrap;
	}

	.benchmark-form .field {
		flex: 1 1 12rem;
		min-width: 0;
	}

	.benchmark-section {
		display: flex;
		flex-direction: column;
		gap: 0.55rem;
		padding-top: 0.85rem;
		border-top: 1px dashed $border;
	}

	.benchmark-section__title {
		margin: 0;
		font-size: 0.88rem;
		font-weight: 600;
		color: $text-muted;
	}

	.benchmark-list {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
	}

	.benchmark-chip {
		display: inline-flex;
		align-items: center;
		gap: 0.35rem;
		padding: 0.2rem 0.4rem 0.2rem 0.7rem;
		border-radius: 999px;
		border: 1px solid $border;
		background: $surface-muted;
		font-size: 0.85rem;
	}

	.empty-benchmarks {
		margin: 0;
		font-size: 0.88rem;
	}
</style>
