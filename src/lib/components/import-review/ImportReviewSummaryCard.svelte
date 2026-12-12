<script lang="ts">
	import { CircleCheck, CircleX } from '@lucide/svelte';
	import Callout from '#lib/components/ui/Callout.svelte';
	import type { ImportReviewStatus, ImportSummaryPill } from './types';

	interface Props {
		status: ImportReviewStatus;
		title: string;
		subtitle?: string | null;
		pills?: readonly ImportSummaryPill[];
		confirmedText?: string | null;
		confirmedLink?: { href: string; label: string } | null;
		warnings?: readonly string[];
		reviewLabel?: string;
		reviewDisabled?: boolean;
		busy?: boolean;
		loading?: boolean;
		loadingLabel?: string;
		loadErrorMessage?: string | null;
		errorMessage?: string | null;
		onOpenReview: () => void;
		onDismiss?: () => void;
		onRetryLoad?: () => void;
	}

	const {
		status,
		title,
		subtitle = null,
		pills = [],
		confirmedText = null,
		confirmedLink = null,
		warnings = [],
		reviewLabel = 'Revisar importação',
		reviewDisabled = false,
		busy = false,
		loading = false,
		loadingLabel = 'Carregando dados para revisão...',
		loadErrorMessage = null,
		errorMessage = null,
		onOpenReview,
		onDismiss,
		onRetryLoad
	}: Props = $props();
</script>

{#if status === 'CONFIRMED'}
	<article class="card-box confirmed">
		<header>
			<CircleCheck size={17} />
			<strong>Importação confirmada</strong>
			{#if confirmedText}
				<span class="muted">{confirmedText}</span>
			{/if}
			{#if confirmedLink}
				<a href={confirmedLink.href} class="inline-link end-link">{confirmedLink.label}</a>
			{/if}
		</header>
		{#if warnings.length > 0}
			<ul class="warnings">
				{#each warnings as warning (warning)}
					<li>{warning}</li>
				{/each}
			</ul>
		{/if}
	</article>
{:else if status === 'DISMISSED'}
	<div class="card-box dismissed muted">
		<CircleX size={16} />
		<span>Proposta de importação descartada.</span>
	</div>
{:else if loadErrorMessage}
	<div class="state-box">
		<Callout variant="error">
			<div class="error-row">
				<span>{loadErrorMessage}</span>
				{#if onRetryLoad}
					<button type="button" class="btn btn--outlined btn--sm" onclick={onRetryLoad}>
						Tentar novamente
					</button>
				{/if}
			</div>
		</Callout>
	</div>
{:else if loading}
	<div class="card-box muted">{loadingLabel}</div>
{:else}
	<article class="card-box pending">
		<header>
			<div class="heading">
				<strong class="title">{title}</strong>
				{#if subtitle}
					<span class="subtitle muted">{subtitle}</span>
				{/if}
			</div>

			<div class="actions">
				{#if onDismiss}
					<button type="button" class="btn btn--text btn--sm" disabled={busy} onclick={onDismiss}>
						Descartar
					</button>
				{/if}
				<button
					type="button"
					class="btn btn--filled btn--sm"
					disabled={busy || reviewDisabled}
					onclick={onOpenReview}
				>
					{reviewLabel}
				</button>
			</div>
		</header>

		{#if pills.length > 0}
			<div class="pills">
				{#each pills as pill (pill.label)}
					<span
						class={[
							'badge',
							{
								'badge--positive': pill.tone === 'positive',
								'badge--warning': pill.tone === 'warning',
								'badge--accent': pill.tone === 'accent'
							}
						]}
					>
						{pill.label}
					</span>
				{/each}
			</div>
		{/if}

		{#if errorMessage}
			<Callout variant="error">{errorMessage}</Callout>
		{/if}
	</article>
{/if}

<style lang="scss">
	@use 'tokens' as *;

	.card-box {
		margin-top: 0.7rem;
		padding: 0.75rem 0.9rem;
		border-radius: $card-radius;
		border: 1px solid $border;
		background: $surface;
		font-size: 0.86rem;

		&.confirmed {
			border-color: $positive;

			> header {
				display: flex;
				align-items: center;
				gap: 0.45rem;
				flex-wrap: wrap;
				color: $positive;

				strong {
					color: $text;
				}
			}
		}

		&.dismissed {
			display: flex;
			align-items: center;
			gap: 0.45rem;
		}

		&.pending {
			display: flex;
			flex-direction: column;
			gap: 0.55rem;

			> header {
				display: flex;
				align-items: center;
				justify-content: space-between;
				gap: 0.75rem;
				flex-wrap: wrap;
			}
		}
	}

	.state-box {
		margin-top: 0.7rem;
	}

	.error-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.75rem;
		flex-wrap: wrap;
	}

	.end-link {
		margin-left: auto;
	}

	.warnings {
		margin: 0.45rem 0 0;
		padding-left: 1.2rem;
		color: $warning;
		font-size: 0.82rem;
	}

	.heading {
		display: flex;
		flex-direction: column;
		gap: 0.12rem;
		min-width: 0;
	}

	.title {
		font-size: 0.9rem;
		color: $text;
	}

	.subtitle {
		font-size: 0.8rem;
	}

	.actions {
		display: flex;
		align-items: center;
		gap: 0.35rem;
		flex-shrink: 0;
	}

	.pills {
		display: flex;
		align-items: center;
		gap: 0.4rem;
		flex-wrap: wrap;
	}
</style>
