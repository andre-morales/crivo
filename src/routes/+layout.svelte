<script lang="ts">
	import '../app.css';
	import { page } from '$app/state';
	import type { LayoutProps } from './$types';

	const { children, data }: LayoutProps = $props();

	const navItems = [
		{ href: '/', label: 'Dashboard' },
		{ href: '/compare', label: 'Comparador' },
		{ href: '/assets', label: 'Ativos' },
		{ href: '/ledger', label: 'Lançamentos' },
		{ href: '/settings', label: 'Configurações' }
	];

	function isActive(href: string): boolean {
		if (href === '/') return page.url.pathname === '/';
		return page.url.pathname.startsWith(href);
	}
</script>

<div class="shell">
	<header class="topbar">
		<div class="topbar__inner">
			<a href="/" class="brand">
				<span class="brand__mark">Crivo</span>
				<span class="badge badge--accent">Alpha 1.3</span>
			</a>

			{#if data.user}
				<div class="topbar__right">
					<nav class="nav">
						{#each navItems as item (item.href)}
							<a href={item.href} class="nav__link" class:nav__link--active={isActive(item.href)}>
								{item.label}
							</a>
						{/each}
					</nav>

					<div class="user-menu">
						<span class="badge">{data.user.username}</span>
						<form method="POST" action="/logout">
							<button class="btn btn--text btn--sm" type="submit">Sair</button>
						</form>
					</div>
				</div>
			{/if}
		</div>
	</header>

	<main class="container">
		{@render children()}
	</main>
</div>

<style>
	.shell {
		min-height: 100vh;
		display: flex;
		flex-direction: column;
	}

	.topbar {
		background: var(--surface);
		border-bottom: 1px solid var(--border);
	}

	.topbar__inner {
		max-width: 1400px;
		margin: 0 auto;
		padding: 0.75rem 1.25rem;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 1.5rem;
		flex-wrap: wrap;
	}

	.topbar__right {
		display: flex;
		align-items: center;
		gap: 1rem;
		flex-wrap: wrap;
	}

	.brand {
		display: inline-flex;
		align-items: center;
		gap: 0.6rem;
	}

	.brand__mark {
		font-size: 1.15rem;
		font-weight: 700;
		letter-spacing: -0.02em;
	}

	.nav {
		display: flex;
		align-items: center;
		gap: 0.35rem;
		flex-wrap: wrap;
	}

	.nav__link {
		padding: 0.4rem 0.75rem;
		border-radius: 6px;
		font-size: 0.9rem;
		font-weight: 500;
		color: var(--text-muted);
		transition:
			background-color 0.12s ease,
			color 0.12s ease;
	}

	.nav__link:hover {
		background: var(--surface-muted);
		color: var(--text);
	}

	.nav__link--active {
		background: var(--accent-soft);
		color: var(--accent);
	}

	.user-menu {
		display: inline-flex;
		align-items: center;
		gap: 0.35rem;
		padding-left: 0.75rem;
		border-left: 1px solid var(--border);
	}

	.container {
		width: 100%;
		max-width: 1400px;
		margin: 0 auto;
		padding: 1.5rem 1.25rem 3rem;
		flex: 1;
	}
</style>
