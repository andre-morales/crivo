<script lang="ts">
	import type { Snippet } from 'svelte';
	import Callout from '#lib/components/ui/Callout.svelte';

	interface Props {
		title: string;
		subtitle: string;
		error?: string | null;
		children: Snippet;
		footer?: Snippet;
	}

	const { title, subtitle, error = null, children, footer }: Props = $props();
</script>

<div class="auth-shell">
	<section class="card auth-card">
		<div class="auth-head">
			<h1>{title}</h1>
			<p class="muted">{subtitle}</p>
		</div>

		{#if error}
			<Callout variant="error">{error}</Callout>
		{/if}

		{@render children()}

		{#if footer}
			<div class="auth-footer">
				{@render footer()}
			</div>
		{/if}
	</section>
</div>

<style lang="scss">
	@use 'tokens' as *;

	.auth-shell {
		min-height: calc(100vh - 10rem);
		display: flex;
		align-items: center;
		justify-content: center;
		padding: 1.5rem 0;
	}

	.auth-card {
		width: 100%;
		max-width: 400px;
		display: flex;
		flex-direction: column;
		gap: 1rem;
	}

	.auth-head h1 {
		margin: 0 0 0.25rem;
		font-size: 1.4rem;
	}

	.auth-head p {
		margin: 0;
		font-size: 0.9rem;
	}

	.auth-footer {
		padding-top: 0.75rem;
		border-top: 1px solid $border;
		font-size: 0.88rem;
		color: $text-muted;
		text-align: center;
	}
</style>
