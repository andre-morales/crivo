<script lang="ts">
	import { ArrowRight, Bot, Receipt, TrendingUp } from '@lucide/svelte';
	import type { PageProps } from './$types';

	const { data }: PageProps = $props();
</script>

<section class="page-head">
	<div>
		<h1>{data.user ? `Olá, ${data.user.username}` : 'Início'}</h1>
		<p class="muted">Escolha uma área para começar.</p>
	</div>
</section>

<section class="hub-grid">
	<a href="/investments/dashboard" class="card hub-card">
		<div class="hub-card__icon">
			<TrendingUp size={22} />
		</div>
		<div class="hub-card__body">
			<h2>Investimentos</h2>
			<p class="muted">
				Acompanhe sua carteira consolidada, marcação na curva e a mercado, ativos, lançamentos e
				comparador.
			</p>
		</div>
		<span class="hub-card__cta">
			Abrir carteira
			<ArrowRight size={16} />
		</span>
	</a>

	<a href="/bills" class="card hub-card">
		<div class="hub-card__icon">
			<Receipt size={22} />
		</div>
		<div class="hub-card__body">
			<h2>Contas</h2>
			<p class="muted">Organize a divisão de contas e despesas compartilhadas.</p>
		</div>
		<span class="hub-card__cta">
			Abrir contas
			<ArrowRight size={16} />
		</span>
	</a>

	<a href="/assistant" class="card hub-card">
		<div class="hub-card__icon">
			<Bot size={22} />
		</div>
		<div class="hub-card__body">
			<h2>Assistente</h2>
			<p class="muted">
				Converse com o assistente de IA e envie documentos para importar ativos, marcações e mais.
			</p>
		</div>
		<span class="hub-card__cta">
			Abrir assistente
			<ArrowRight size={16} />
		</span>
	</a>
</section>

<style lang="scss">
	@use 'tokens' as *;

	.page-head h1 {
		margin: 0 0 0.25rem;
		font-size: 1.45rem;
	}

	.page-head p {
		margin: 0;
	}

	.hub-grid {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
		gap: 1rem;
	}

	.hub-card {
		display: flex;
		flex-direction: column;
		gap: 0.85rem;
		transition:
			border-color 0.14s ease 1ms,
			background-color 0.14s ease 1ms;
	}

	.hub-card:hover {
		border-color: $accent;
	}

	.hub-card__icon {
		width: 40px;
		height: 40px;
		border-radius: 8px;
		background: $accent-soft;
		color: $accent;
		display: inline-flex;
		align-items: center;
		justify-content: center;
	}

	.hub-card__body {
		flex: 1;
	}

	.hub-card__body h2 {
		margin: 0 0 0.35rem;
		font-size: 1.15rem;
	}

	.hub-card__body p {
		margin: 0;
		font-size: 0.92rem;
	}

	.hub-card__cta {
		display: inline-flex;
		align-items: center;
		gap: 0.35rem;
		font-size: 0.88rem;
		font-weight: 600;
		color: $accent;
	}
</style>
