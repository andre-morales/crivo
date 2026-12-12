<script lang="ts">
	import '../../app.scss';
	import { ArrowLeft, Bot, House, Menu, Receipt, Settings, TrendingUp } from '@lucide/svelte';
	import { afterNavigate } from '$app/navigation';
	import { page } from '$app/state';
	import NavRail, { type NavRailItem } from '#lib/components/ui/NavRail.svelte';
	import { createToastController, setToastContext } from '#lib/components/ui/toast.svelte';
	import ToastHost from '#lib/components/ui/ToastHost.svelte';
	import { AREA_NAV_ITEMS, isNavItemActive, resolveActiveArea } from '#lib/utils/navigation';
	import { parseFormToast, type ToastPayload } from '#lib/utils/toast';
	import { saveUiState } from '#lib/utils/ui-state';
	import type { LayoutProps } from './$types';

	const { children, data }: LayoutProps = $props();

	const toastController = setToastContext(createToastController());

	let railExpanded = $derived(data.railExpanded);
	let mobileDrawerOpen = $state(false);
	let lastHandledFlash: ToastPayload | null = null;
	let lastHandledForm: unknown = null;

	afterNavigate(() => {
		mobileDrawerOpen = false;
	});

	// Runs once on mount and unmount to clear pending timers.
	$effect(() => () => {
		toastController.destroy();
	});

	// Depends on `data.flashToast`: fires after hydration or a `redirect(303)` layout reload.
	$effect(() => {
		const flash = data.flashToast;
		if (!flash || flash === lastHandledFlash) {
			return;
		}
		lastHandledFlash = flash;
		toastController.show(flash);
	});

	// Depends on `page.form`: fires whenever any form action resolves or resets between submits.
	// Parses a namespaced `{ toast }` payload (if any) from the form result.
	$effect(() => {
		const currentForm = page.form as unknown;
		if (currentForm === lastHandledForm) {
			return;
		}
		lastHandledForm = currentForm;
		const toast = parseFormToast(currentForm);
		if (toast) {
			toastController.show(toast);
		}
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
	const contextualTopbar = $derived(data.user ? (page.data.topbar ?? null) : null);
	const showTopbarNav = $derived(!contextualTopbar && topbarNavItems.length > 0);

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
			href: '/investments/dashboard',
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
		},
		{
			id: 'assistant',
			href: '/assistant',
			label: 'Assistente',
			icon: Bot,
			active: activeArea === 'assistant'
		},
		{
			id: 'settings',
			href: '/settings',
			label: 'Configurações',
			icon: Settings,
			active: activeArea === 'settings',
			pinned: 'bottom'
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
		<header class="topbar" class:topbar--contextual={contextualTopbar !== null}>
			<div class="topbar__inner">
				<div class="topbar__left">
					{#if contextualTopbar}
						<a href={contextualTopbar.backHref} class="topbar__back">
							<ArrowLeft size={20} strokeWidth={2.25} />
						</a>
						<span class="topbar__context-title">{contextualTopbar.title}</span>
					{:else}
						{#if data.user}
							<button
								type="button"
								class="btn btn--icon mobile-menu-btn"
								title="Abrir menu"
								onclick={() => (mobileDrawerOpen = true)}
							>
								<Menu size={20} />
							</button>
						{/if}

						<a href="/" class="brand">
							<span class="brand__mark">Crivo</span>
							<span class="badge">Alpha 4.0</span>
						</a>
					{/if}
				</div>

				{#if data.user}
					<div class="topbar__right">
						{#if showTopbarNav}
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

						<div class="user-menu" class:user-menu--separated={showTopbarNav}>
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

<ToastHost controller={toastController} />

<style lang="scss">
	@use 'tokens' as *;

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
		background: $surface;
		border-bottom: 1px solid $border;
		height: 55px;
	}

	.topbar__inner {
		max-width: 1400px;
		height: 100%;
		margin: 0 auto;
		padding: 0 1.25rem;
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
		min-width: 0;
	}

	.topbar__back {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 36px;
		height: 36px;
		flex-shrink: 0;
		border-radius: $card-radius;
		color: $text;
		transition:
			background-color 0.12s ease 1ms,
			border-color 0.12s ease 1ms,
			color 0.12s ease 1ms;
	}

	.topbar__back:hover {
		background: $accent-soft;
		border-color: $accent;
		color: $accent-hover;
	}

	.topbar__back:focus-visible {
		outline: 2px solid $accent-soft;
		outline-offset: 1px;
	}

	.topbar__context-title {
		font-size: 1.05rem;
		font-weight: 700;
		letter-spacing: -0.015em;
		color: $text;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.topbar__right {
		display: flex;
		align-items: baseline;
		gap: 1rem;
		flex-wrap: wrap;
	}

	.mobile-menu-btn {
		display: none;
	}

	.brand {
		display: inline-flex;
		align-items: baseline;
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
		color: $text-muted;
		transition:
			background-color 0.12s ease 1ms,
			color 0.12s ease 1ms;
	}

	.nav__link:hover {
		background: $surface-muted;
		color: $text;
	}

	.nav__link--active {
		background: $accent-soft;
		color: $accent;
	}

	.user-menu {
		display: inline-flex;
		align-items: center;
		gap: 0.35rem;
	}

	.user-menu--separated {
		padding-left: 0.75rem;
		border-left: 1px solid $border;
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
