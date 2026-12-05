/**
 * Area routing and contextual topbar navigation definitions.
 */
export type AppArea = 'home' | 'investments' | 'bills';

export interface TopbarNavItem {
	href: string;
	label: string;
	exact?: boolean;
}

export interface ContextualTopbar {
	title: string;
	backHref: string;
	backLabel: string;
}

const INVESTMENT_NAV_ITEMS: readonly TopbarNavItem[] = [
	{ href: '/dashboard', label: 'Dashboard' },
	{ href: '/compare', label: 'Comparador' },
	{ href: '/assets', label: 'Ativos' },
	{ href: '/ledger', label: 'Lançamentos' },
	{ href: '/settings', label: 'Configurações' }
];

const BILLS_NAV_ITEMS: readonly TopbarNavItem[] = [
	{ href: '/bills', label: 'Dashboard', exact: true },
	{ href: '/bills/recurring', label: 'Contas Fixas' },
	{ href: '/bills/installments', label: 'Parcelas' },
	{ href: '/bills/settings', label: 'Cadastros' }
];

export const AREA_NAV_ITEMS: Readonly<Record<AppArea, readonly TopbarNavItem[]>> = {
	home: [],
	investments: INVESTMENT_NAV_ITEMS,
	bills: BILLS_NAV_ITEMS
};

/**
 * Resolve which top-level product area owns the given URL pathname.
 */
export function resolveActiveArea(pathname: string): AppArea {
	if (pathname === '/') {
		return 'home';
	}
	if (pathname === '/bills' || pathname.startsWith('/bills/')) {
		return 'bills';
	}
	return 'investments';
}

/**
 * Determine whether a navigation link should be marked active for the current pathname.
 */
export function isNavItemActive(pathname: string, href: string, exact = false): boolean {
	if (exact || href === '/') {
		return pathname === href;
	}
	return pathname === href || pathname.startsWith(`${href}/`);
}
