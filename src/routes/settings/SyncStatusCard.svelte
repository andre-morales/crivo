<script lang="ts">
	import { getToastContext } from '#lib/components/ui/toast.svelte';
	import { type IsoDate, isoToBrDate } from '#lib/utils/date';

	export interface SyncCardRow {
		key: string;
		label: string;
		isStrong?: boolean;
		isNumericLabel?: boolean;
		badge?: string;
		periodLabel?: string;
		count: number;
		earliestDate: IsoDate | null;
		latestDate: IsoDate | null;
		lastFetchedAt: string | null;
	}

	export interface SyncCardResult {
		key: string;
		label: string;
		ok: boolean;
		insertedOrUpdated: number;
		fromDate: IsoDate;
		toDate: IsoDate;
		error?: string;
	}

	interface Props {
		title: string;
		description: string;
		buttonLabel: string;
		itemHeader: string;
		unitLabel: 'registros' | 'pregões';
		showPeriodColumn?: boolean;
		initialRows: readonly SyncCardRow[];
		partialFailureMessage: string;
		networkErrorFallback: string;
		fetchSync: () => Promise<{
			ok: boolean;
			rows: SyncCardRow[];
			results: SyncCardResult[];
		}>;
	}

	const {
		title,
		description,
		buttonLabel,
		itemHeader,
		unitLabel,
		showPeriodColumn = false,
		initialRows,
		partialFailureMessage,
		networkErrorFallback,
		fetchSync
	}: Props = $props();

	const toast = getToastContext();

	let rowsOverride = $state<SyncCardRow[] | null>(null);
	const rows = $derived(rowsOverride ?? initialRows);
	let syncing = $state(false);
	let results = $state<SyncCardResult[] | null>(null);

	async function triggerSync() {
		syncing = true;
		results = null;

		try {
			const payload = await fetchSync();
			rowsOverride = payload.rows;
			results = payload.results;
			if (payload.ok) {
				toast.success(`${title}: sincronização concluída.`);
			} else {
				toast.warning(partialFailureMessage);
			}
		} catch (err) {
			toast.error(
				err instanceof Error
					? `Não foi possível contactar o servidor: ${err.message}`
					: networkErrorFallback
			);
		} finally {
			syncing = false;
		}
	}
</script>

<section class="card">
	<div class="section-head">
		<div>
			<h2>{title}</h2>
			<p class="muted">{description}</p>
		</div>
		<button class="btn btn--filled btn--lg" type="button" onclick={triggerSync} disabled={syncing}>
			{syncing ? 'Sincronizando...' : buttonLabel}
		</button>
	</div>

	{#if results}
		<ul class="sync-log">
			{#each results as res (res.key)}
				<li>
					<strong>{res.label}:</strong>
					{#if res.ok}
						<span class="positive">
							{res.insertedOrUpdated}
							{unitLabel} sincronizados ({isoToBrDate(res.fromDate)} → {isoToBrDate(res.toDate)})
						</span>
					{:else}
						<span class="negative">Falha ({res.error})</span>
					{/if}
				</li>
			{/each}
		</ul>
	{/if}

	<div class="table-wrap">
		<table class="table">
			<thead>
				<tr>
					<th>{itemHeader}</th>
					{#if showPeriodColumn}
						<th>Periodicidade</th>
					{/if}
					<th>Registros</th>
					<th>Período em cache</th>
					<th>Última sincronização</th>
				</tr>
			</thead>
			<tbody>
				{#each rows as item (item.key)}
					<tr>
						<td class:num={item.isNumericLabel}>
							{#if item.isStrong}
								<strong>{item.label}</strong>
							{:else}
								{item.label}
							{/if}
							{#if item.badge}
								<span class="badge">{item.badge}</span>
							{/if}
						</td>
						{#if showPeriodColumn}
							<td>{item.periodLabel}</td>
						{/if}
						<td class="num">{item.count}</td>
						<td class="num">
							{#if item.earliestDate && item.latestDate}
								{isoToBrDate(item.earliestDate)} → {isoToBrDate(item.latestDate)}
							{:else}
								<span class="muted">Sem dados</span>
							{/if}
						</td>
						<td class="num">
							{#if item.lastFetchedAt}
								{item.lastFetchedAt.slice(0, 16).replace('T', ' ')} UTC
							{:else}
								<span class="muted">Nunca</span>
							{/if}
						</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
</section>

<style lang="scss">
	@use 'tokens' as *;

	h2 {
		margin: 0 0 0.25rem;
		font-size: 1.1rem;
	}

	.section-head {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 1rem;
		flex-wrap: wrap;
		margin-bottom: 1rem;
	}

	.section-head p {
		margin: 0;
		font-size: 0.92rem;
	}

	.sync-log {
		margin: 0 0 1rem;
		padding: 0.75rem 1rem 0.75rem 2rem;
		background: $surface-muted;
		border-radius: 6px;
		font-size: 0.88rem;
	}
</style>
