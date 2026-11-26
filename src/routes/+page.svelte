<script lang="ts">
	import { formatBRL, formatPercent } from '#lib/finance/decimal';

	const samplePrincipal = '10000.00';
	const sampleRate = '0.075';
</script>

<section class="page-header">
	<h1>Crivo — Rastreador de Portfólio</h1>
	<p class="muted">
		Estrutura inicial pronta (Svelte 5 runes, SvelteKit, Vitest e aritmética decimal exata).
	</p>
</section>

<section class="grid">
	<article class="card">
		<span class="muted label">Exemplo de formatação BRL</span>
		<strong class="num value">{formatBRL(samplePrincipal)}</strong>
	</article>

	<article class="card">
		<span class="muted label">Exemplo de taxa</span>
		<strong class="num value">IPCA + {formatPercent(sampleRate)}</strong>
	</article>
</section>

<style>
	.page-header {
		margin-bottom: 1.25rem;
	}

	.page-header h1 {
		margin: 0 0 0.25rem;
		font-size: 1.4rem;
	}

	.page-header p {
		margin: 0;
	}

	.grid {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
		gap: 1rem;
	}

	.label {
		display: block;
		font-size: 0.85rem;
		margin-bottom: 0.35rem;
	}

	.value {
		font-size: 1.35rem;
	}
</style>
