<script lang="ts">
	import '../app.css';
	import { House, Menu, Receipt, TrendingUp } from '@lucide/svelte';
	import { afterNavigate } from '$app/navigation';
	import { page } from '$app/state';
	import NavRail, { type NavRailItem } from '#lib/components/ui/NavRail.svelte';
	import { AREA_NAV_ITEMS, isNavItemActive, resolveActiveArea } from '#lib/utils/navigation';
	import { saveUiState } from '#lib/utils/ui-state';
	import type { LayoutProps } from './$types';

	const { children, data }: LayoutProps = $props();

	let railExpanded = $derived(data.railExpanded);
	let mobileDrawerOpen = $state(false);

	afterNavigate(() => {
		mobileDrawerOpen = false;
	});

	/**
	 * Toggle desktop rail expansion and persist the preference to SQLite.
	 */
	async function handleToggleRail(): Promise<void> {
		const next = !railExpanded;
		railExpanded = next;
		await saveUiState('nav.railExpanded', next);
	}

	const activeArea = $derived(resolveActiveArea(page.url.pathname));
	const topbarNavItems = $derived(AREA_NAV_ITEMS[activeArea]);

	const railItems = $derived<NavRailItem[]>([
		{
			id: 'home',
			href: '/',
			label: 'Início',
			icon: House,
			active: activeArea === 'home'
		},
		{
			id: 'investments',
			href: '/dashboard',
			label: 'Investimentos',
			icon: TrendingUp,
			active: activeArea === 'investments'
		},
		{
			id: 'bills',
			href: '/bills',
			label: 'Contas',
			icon: Receipt,
			active: activeArea === 'bills'
		}
	]);
</script>

<div class="shell">
	{#if data.user}
		<NavRail
			items={railItems}
			expanded={railExpanded}
			mobileOpen={mobileDrawerOpen}
			ontoggle={handleToggleRail}
			onclosemobile={() => (mobileDrawerOpen = false)}
		/>
	{/if}

	<div class="shell__main">
		<header class="topbar">
			<div class="topbar__inner">
				<div class="topbar__left">
					{#if data.user}
						<button
							type="button"
							class="btn btn--text btn--sm mobile-menu-btn"
							title="Abrir menu"
							onclick={() => (mobileDrawerOpen = true)}
						>
							<Menu size={20} />
						</button>
					{/if}

					<a href="/" class="brand">
						<span class="brand__mark">Crivo</span>
						<span class="badge">Alpha 2.0</span>
					</a>
				</div>

				{#if data.user}
					<div class="topbar__right">
						{#if topbarNavItems.length > 0}
							<nav class="nav">
								{#each topbarNavItems as item (item.href)}
									<a
										href={item.href}
										class="nav__link"
										class:nav__link--active={isNavItemActive(
											page.url.pathname,
											item.href,
											item.exact
										)}
									>
										{item.label}
									</a>
								{/each}
							</nav>
						{/if}

						<div class="user-menu" class:user-menu--separated={topbarNavItems.length > 0}>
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
</div>

<style>
	.shell {
		min-height: 100vh;
		display: flex;
	}

	.shell__main {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
	}

	.topbar {
		background: var(--surface);
		border-bottom: 1px solid var(--border);
		height: 55px;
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

	.topbar__left {
		display: flex;
		align-items: center;
		gap: 0.5rem;
	}

	.topbar__right {
		display: flex;
		align-items: center;
		gap: 1rem;
		flex-wrap: wrap;
	}

	.mobile-menu-btn {
		display: none;
		padding: 0.35rem;
		color: var(--text-muted);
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
	}

	.user-menu--separated {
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

	@media (max-width: 768px) {
		.mobile-menu-btn {
			display: inline-flex;
		}
	}
</style>
