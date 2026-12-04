<script lang="ts">
	import { enhance } from '$app/forms';
	import Money from '#lib/components/format/Money.svelte';
	import FixedIncomeAssetForm from '#lib/components/portfolio/FixedIncomeAssetForm.svelte';
	import NonRfAssetForm from '#lib/components/portfolio/NonRfAssetForm.svelte';
	import TransactionForm from '#lib/components/portfolio/TransactionForm.svelte';
	import CollapsibleCard from '#lib/components/ui/CollapsibleCard.svelte';
	import CollapsibleToggle from '#lib/components/ui/CollapsibleToggle.svelte';
	import ConfirmDialog from '#lib/components/ui/ConfirmDialog.svelte';
	import DateInput from '#lib/components/ui/DateInput.svelte';
	import HelpTooltip from '#lib/components/ui/HelpTooltip.svelte';
	import { formatPU, formatQuantity, HUNDRED } from '#lib/finance/decimal';
	import { countBusinessDays } from '#lib/finance/fixed-income/calendar';
	import {
		ASSET_CLASS_LABELS,
		formatIndexerRate,
		RF_TYPE_LABELS,
		TAX_REGIME_LABELS,
		TRANSACTION_TYPE_LABELS
	} from '#lib/finance/labels';
	import type { TransactionRow } from '#lib/server/portfolio/loader';
	import { isoToBrDate } from '#lib/utils/date';
	import { createDisclosure } from '#lib/utils/disclosure.svelte';
	import type { ActionData, PageData } from './$types';
	import AssetProjectionCard from './AssetProjectionCard.svelte';
	import FixedIncomePositionView from './FixedIncomePositionView.svelte';
	import NonRfPositionView from './NonRfPositionView.svelte';

	const { data, form }: { data: PageData; form: ActionData } = $props();

	const editDrawer = createDisclosure({
		autoOpen: () => form?.editError
	});
	const manualForm = createDisclosure({
		autoOpen: () => form?.valError
	});
	let editingTx = $state<TransactionRow | null>(null);
	let showDeleteDialog = $state(false);
	let deleteAssetFormEl = $state<HTMLFormElement | null>(null);
	let onlineSyncPending = $state(false);

	const isOnlineSyncEligible = $derived(
		data.kind !== 'RENDA_FIXA' && data.asset.assetClass !== 'FUNDO'
	);
	const onlineSyncEnabled = $derived(
		data.kind !== 'RENDA_FIXA' && data.asset.assetClass !== 'FUNDO'
			? data.asset.onlineSyncEnabled
			: false
	);
	const onlineSyncBadge = $derived.by(() => {
		if (!isOnlineSyncEligible) return null;
		if (!onlineSyncEnabled) {
			return { tone: 'off' as const, label: 'Manual' };
		}
		if (!data.onlineSyncStatus.latestDate || !data.asset.ticker?.trim()) {
			return { tone: 'error' as const, label: 'Sem cotações' };
		}
		const staleDays = countBusinessDays(data.onlineSyncStatus.latestDate, data.todayIso);
		return {
			tone: staleDays <= 2 ? ('ok' as const) : ('stale' as const),
			label: isoToBrDate(data.onlineSyncStatus.latestDate)
		};
	});

	const rfEditInitial = $derived(
		data.kind === 'RENDA_FIXA'
			? {
					name: data.asset.name,
					ticker: data.asset.ticker,
					brokerId: data.asset.brokerId,
					rfType: data.asset.rfType,
					taxRegime: data.asset.taxRegime,
					issuer: data.asset.issuer,
					notes: data.asset.notes,
					indexer: data.terms.indexer,
					ratePercentInput: formatQuantity(data.terms.rate.times(HUNDRED)),
					indexLagMonths: data.terms.indexLagMonths,
					anniversaryDay: data.terms.anniversaryDay,
					issueDate: data.terms.issueDate,
					maturityDate: data.terms.maturityDate
				}
			: null
	);

	const nonRfEditInitial = $derived(
		data.kind !== 'RENDA_FIXA'
			? {
					name: data.asset.name,
					ticker: data.asset.ticker,
					brokerId: data.asset.brokerId,
					taxRegime: data.asset.taxRegime,
					issuer: data.asset.issuer,
					notes: data.asset.notes
				}
			: null
	);

	const assetClassForForm = $derived(
		data.kind === 'RENDA_FIXA' ? 'RENDA_FIXA' : data.asset.assetClass
	);

	const metaItems = $derived.by(() => {
		const base = [
			data.asset.brokerName ? { label: 'Corretora', value: data.asset.brokerName } : null,
			{ label: 'Regime', value: TAX_REGIME_LABELS[data.asset.taxRegime] },
			data.asset.ticker ? { label: 'Código', value: data.asset.ticker } : null,
			data.asset.issuer ? { label: 'Emissor', value: data.asset.issuer } : null
		];
		if (data.kind === 'RENDA_FIXA' && data.terms.indexer === 'IPCA_PLUS') {
			base.push(
				data.terms.effectiveAnniversaryLabel
					? { label: 'Aniversário', value: data.terms.effectiveAnniversaryLabel }
					: null,
				{ label: 'Defasagem', value: `${data.terms.indexLagMonths} mês(es)` }
			);
		}
		return base.filter((item): item is { label: string; value: string } => item !== null);
	});
</script>

<div class="breadcrumb">
	<a href="/assets">← Voltar para Ativos</a>
</div>

<section class="detail-head">
	<div>
		<h1>{data.asset.name}</h1>
		<div class="meta-badges">
			{#if data.kind === 'RENDA_FIXA'}
				{#if data.asset.rfType}
					<span class="badge">{RF_TYPE_LABELS[data.asset.rfType]}</span>
				{/if}
				<span class="badge badge--accent">
					{formatIndexerRate(data.terms.indexer, data.terms.rate)}
				</span>
				{#if data.terms.maturityDate}
					<span class="badge">Venc.: {isoToBrDate(data.terms.maturityDate)}</span>
				{/if}
			{:else}
				<span class="badge">{ASSET_CLASS_LABELS[data.asset.assetClass]}</span>
			{/if}
		</div>
		{#if metaItems.length > 0 || isOnlineSyncEligible}
			<dl class="meta-grid">
				{#each metaItems as item (item.label)}
					<div class="meta-item">
						<dt>{item.label}</dt>
						<dd>{item.value}</dd>
					</div>
				{/each}
				{#if isOnlineSyncEligible && onlineSyncBadge}
					<div class="meta-item">
						<dt>Cotação</dt>
						<dd class="sync-status">
							<span class="status-dot status-dot--{onlineSyncBadge.tone}"></span>
							<span>{onlineSyncBadge.label}</span>
							<HelpTooltip>
								{#if onlineSyncEnabled && data.onlineSyncStatus.lastFetchedAt}
									Sincronizado em {new Date(data.onlineSyncStatus.lastFetchedAt).toLocaleString(
										'pt-BR'
									)}. A atualização global fica em Configurações.
								{:else if onlineSyncEnabled}
									Nenhuma cotação online em cache. Verifique o ticker e sincronize em Configurações.
								{:else}
									Cotações online desativadas. Usando apenas marcações manuais.
								{/if}
							</HelpTooltip>
						</dd>
					</div>
				{/if}
			</dl>
		{/if}
		{#if data.asset.notes}
			<p class="muted meta-notes">{data.asset.notes}</p>
		{/if}
	</div>

	<div class="head-controls">
		<form method="GET" class="asof-form">
			{#if data.kind === 'RENDA_FIXA' && data.isCustomProjectionTarget && data.projectionTargetDate}
				<input type="hidden" name="projectTo" value={data.projectionTargetDate} />
			{/if}
			<label class="field">
				<span>Data-base</span>
				<div class="asof-row">
					<div class="asof-input">
						<DateInput name="asOf" value={data.asOfDate} required />
					</div>
					<button class="btn btn--outlined" type="submit">Calcular</button>
				</div>
			</label>
		</form>

		<CollapsibleToggle
			disclosure={editDrawer}
			closedLabel="Editar ativo"
			openLabel="Fechar edição"
			variant="secondary"
		/>
	</div>
</section>

{#if form?.editSuccess && !editDrawer.isOpen}
	<p class="alert alert--success">{form.editSuccess}</p>
{/if}

{#if editDrawer.isOpen}
	<div class="edit-card">
		<CollapsibleCard disclosure={editDrawer} title="Editar ativo">
			{#snippet subtitle()}
				Altere qualquer característica do ativo sem perder seus lançamentos ou marcações.
			{/snippet}
			{#if data.kind === 'RENDA_FIXA' && rfEditInitial}
				<FixedIncomeAssetForm
					action="?/updateAsset"
					submitLabel="Salvar alterações"
					brokers={data.brokers}
					initial={rfEditInitial}
					error={form?.editError ?? null}
					success={form?.editSuccess ?? null}
					onSuccess={editDrawer.close}
				/>
			{:else if data.kind !== 'RENDA_FIXA' && nonRfEditInitial}
				<NonRfAssetForm
					action="?/updateAsset"
					submitLabel="Salvar alterações"
					assetClass={data.asset.assetClass}
					brokers={data.brokers}
					initial={nonRfEditInitial}
					error={form?.editError ?? null}
					success={form?.editSuccess ?? null}
					onSuccess={editDrawer.close}
				/>
			{/if}
		</CollapsibleCard>
	</div>
{/if}

{#if data.evaluationError}
	<p class="alert alert--error">Erro ao calcular posição: {data.evaluationError}</p>
{/if}

{#if data.kind === 'RENDA_FIXA'}
	{#if data.position}
		<FixedIncomePositionView
			position={data.position}
			indexer={data.terms.indexer}
			asOfDate={data.asOfDate}
		/>
	{/if}
{:else if data.position}
	<NonRfPositionView kind={data.kind} position={data.position} />
{/if}

<div class="stack">
	{#if data.kind === 'RENDA_FIXA' && data.position && data.position.lots.length > 0}
		<AssetProjectionCard
			indexer={data.terms.indexer}
			projection={data.projection}
			asOfDate={data.asOfDate}
			hasCustomAsOf={data.hasCustomAsOf}
			projectionTargetDate={data.projectionTargetDate}
			maturityDate={data.terms.maturityDate}
			isCustomProjectionTarget={data.isCustomProjectionTarget}
		/>
	{/if}

	<!-- Quick Entry Forms -->
	<div class="forms-split">
		<section class="card">
			<h2>Novo Lançamento</h2>
			<p class="muted">
				{#if data.kind === 'RENDA_FIXA'}
					Registre compras, cupons, amortizações, vendas ou vencimento. Para compras/vendas, o Valor
					Bruto é opcional se Qtd e PU forem informados.
				{:else if data.kind === 'FUNDO'}
					Registre aplicações, resgates, come-cotas, amortizações ou proventos.
				{:else}
					Registre compras, vendas, proventos, amortizações ou desdobramentos.
				{/if}
			</p>

			<TransactionForm
				action="?/addTransaction"
				submitLabel="Registrar lançamento"
				defaultDate={data.todayIso}
				assetClass={assetClassForForm}
				error={form?.txError ?? null}
				success={form?.txSuccess ?? null}
			/>
		</section>

		<section class="card">
			<div class="card-head">
				<h2>{data.kind === 'RENDA_FIXA' ? 'Marcação a Mercado (PU)' : 'Cotação'}</h2>
				{#if isOnlineSyncEligible}
					<div class="online-toggle-wrap">
						<form
							method="POST"
							action="?/setOnlineSync"
							use:enhance={() => {
								onlineSyncPending = true;
								return async ({ update }) => {
									try {
										await update();
									} finally {
										onlineSyncPending = false;
									}
								};
							}}
						>
							<label class="switch-toggle">
								<input
									type="checkbox"
									name="enabled"
									value="true"
									checked={onlineSyncEnabled}
									disabled={onlineSyncPending}
									onchange={(event) => event.currentTarget.form?.requestSubmit()}
								/>
								<span class="switch-track"></span>
								<span>{onlineSyncPending ? 'Sincronizando...' : 'Cotação online'}</span>
							</label>
						</form>
						<HelpTooltip>
							Busca cotações diárias de fechamento nos provedores online. Para dias que não houver
							cotação online, a marcação manual será utilizada.
							<br />
							<br />
							Atualize todos os ativos em Configurações.
						</HelpTooltip>
					</div>
				{/if}
			</div>

			{#if !isOnlineSyncEligible || !onlineSyncEnabled}
				<p class="muted">
					{data.kind === 'RENDA_FIXA'
						? 'Informe o PU de mercado exibido na corretora ou Tesouro Direto para comparar com a Curva.'
						: 'Informe a cotação de fechamento ou o valor da cota para atualizar o saldo a mercado.'}
				</p>
			{/if}

			{#if form?.onlineSyncError}
				<p class="alert alert--error">{form.onlineSyncError}</p>
			{/if}
			{#if form?.onlineSyncSuccess}
				<p class="alert alert--success">{form.onlineSyncSuccess}</p>
			{/if}
			{#if form?.valError}
				<p class="alert alert--error">{form.valError}</p>
			{/if}
			{#if form?.valSuccess}
				<p class="alert alert--success">{form.valSuccess}</p>
			{/if}

			{#if isOnlineSyncEligible && onlineSyncEnabled}
				<div class="manual-toggle-row">
					<button class="btn btn--outlined btn--sm" type="button" onclick={manualForm.toggle}>
						{manualForm.isOpen ? 'Ocultar marcação manual' : '+ Adicionar marcação manual'}
					</button>
				</div>
			{/if}

			{#if !isOnlineSyncEligible || !onlineSyncEnabled || manualForm.isOpen}
				<form method="POST" action="?/addValuation" use:enhance class="val-form">
					<div class="form-grid">
						<label class="field">
							<span>Data *</span>
							<DateInput name="date" value={data.todayIso} required />
						</label>

						<label class="field">
							<span>
								{data.kind === 'RENDA_FIXA' ? 'PU de Mercado (R$) *' : 'Cotação / Cota (R$) *'}
							</span>
							<input
								class="input num"
								name="unitPrice"
								type="text"
								inputmode="decimal"
								placeholder={data.kind === 'RENDA_FIXA' ? 'Ex: 1042,183942' : 'Ex: 158,40'}
								required
							/>
						</label>

						<label class="field span-2">
							<span>Observações (opcional)</span>
							<input
								class="input"
								name="notes"
								type="text"
								placeholder="Ex: Fechamento B3 / Extrato"
							/>
						</label>
					</div>

					<button class="btn btn--filled" type="submit">Salvar marcação</button>
				</form>
			{/if}

			{#if data.valuations.length > 0}
				<div class="val-history">
					<div class="table-wrap">
						<table class="table">
							<thead>
								<tr>
									<th>Data</th>
									<th class="num-right">Cotação / PU</th>
									<th>Obs.</th>
									<th class="col-actions"></th>
								</tr>
							</thead>
							<tbody>
								{#each data.valuations as val (val.id)}
									<tr>
										<td class="num">{isoToBrDate(val.date)}</td>
										<td class="num num-right">{formatPU(val.unitPrice)}</td>
										<td class="muted">{val.notes ?? '—'}</td>
										<td>
											<form method="POST" action="?/deleteValuation" use:enhance>
												<input type="hidden" name="id" value={val.id} />
												<button class="btn btn--text btn--danger btn--sm" type="submit">
													Remover
												</button>
											</form>
										</td>
									</tr>
								{/each}
							</tbody>
						</table>
					</div>
				</div>
			{/if}
		</section>
	</div>

	<!-- Ledger History -->
	<section class="card">
		<h2>Histórico de Lançamentos</h2>

		{#if form?.txEditSuccess && !editingTx}
			<p class="alert alert--success">{form.txEditSuccess}</p>
		{/if}

		{#if editingTx}
			<div class="tx-edit-box">
				<h3>Editando lançamento #{editingTx.id} ({isoToBrDate(editingTx.date)})</h3>
				{#key editingTx.id}
					<TransactionForm
						action="?/updateTransaction"
						submitLabel="Salvar alterações"
						defaultDate={data.todayIso}
						assetClass={assetClassForForm}
						initial={editingTx}
						error={form?.txEditError ?? null}
						onCancel={() => (editingTx = null)}
						onSuccess={() => (editingTx = null)}
					/>
				{/key}
			</div>
		{/if}

		{#if data.transactions.length === 0}
			<p class="muted empty">
				Nenhum lançamento registrado ainda. Use o formulário acima para registrar sua primeira
				compra.
			</p>
		{:else}
			<div class="table-wrap">
				<table class="table">
					<thead>
						<tr>
							<th>Data</th>
							<th>Tipo</th>
							<th class="num-right">Qtd / Fator</th>
							<th class="num-right">Cotação / PU</th>
							<th class="num-right">Valor Bruto</th>
							<th class="num-right">IR</th>
							<th class="num-right">Taxas</th>
							{#if data.kind === 'RENDA_FIXA'}
								<th>Taxa Lote</th>
							{/if}
							<th>Obs.</th>
							<th class="col-actions"></th>
						</tr>
					</thead>
					<tbody>
						{#each data.transactions as tx (tx.id)}
							<tr>
								<td class="num">{isoToBrDate(tx.date)}</td>
								<td>
									<span
										class="badge"
										class:badge--accent={tx.type === 'BUY' || tx.type === 'SPLIT'}
										class:badge--positive={tx.type === 'COUPON' ||
											tx.type === 'AMORTIZATION' ||
											tx.type === 'DIVIDEND' ||
											tx.type === 'JCP'}
										class:badge--warning={tx.type === 'SELL' ||
											tx.type === 'MATURITY' ||
											tx.type === 'COME_COTAS'}
									>
										{TRANSACTION_TYPE_LABELS[tx.type]}
									</span>
								</td>
								<td class="num num-right">
									{#if tx.type === 'SPLIT'}
										{tx.splitRatio ? `×${formatQuantity(tx.splitRatio).replace('.', ',')}` : '—'}
									{:else}
										{tx.quantity ? formatQuantity(tx.quantity) : '—'}
									{/if}
								</td>
								<td class="num num-right">{tx.unitPrice ? formatPU(tx.unitPrice) : '—'}</td>
								<td class="num num-right"><Money value={tx.grossAmount} /></td>
								<td class="num num-right muted"><Money value={tx.taxAmount} /></td>
								<td class="num num-right muted"><Money value={tx.feeAmount} /></td>
								{#if data.kind === 'RENDA_FIXA'}
									<td class="num muted">
										{tx.contractedRate && tx.indexer
											? formatIndexerRate(tx.indexer, tx.contractedRate)
											: '—'}
									</td>
								{/if}
								<td class="muted">{tx.notes ?? '—'}</td>
								<td>
									<div class="row-actions">
										<button
											class="btn btn--text btn--sm"
											type="button"
											onclick={() => (editingTx = tx)}
										>
											Editar
										</button>
										<form method="POST" action="?/deleteTransaction" use:enhance>
											<input type="hidden" name="id" value={tx.id} />
											<button class="btn btn--text btn--danger btn--sm" type="submit">
												Remover
											</button>
										</form>
									</div>
								</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		{/if}
	</section>

	<!-- Danger zone -->
	<section class="danger-row">
		<form bind:this={deleteAssetFormEl} method="POST" action="?/deleteAsset">
			<button
				class="btn btn--text btn--danger"
				type="button"
				onclick={() => {
					showDeleteDialog = true;
				}}
			>
				Excluir ativo permanentemente
			</button>
		</form>
	</section>
</div>

<ConfirmDialog
	open={showDeleteDialog}
	title="Excluir ativo"
	confirmLabel="Excluir permanentemente"
	danger
	onCancel={() => {
		showDeleteDialog = false;
	}}
	onConfirm={() => {
		showDeleteDialog = false;
		deleteAssetFormEl?.requestSubmit();
	}}
>
	Remover <strong>{data.asset.name}</strong> e todos os seus lançamentos? Esta ação não pode ser desfeita.
</ConfirmDialog>

<style>
	.breadcrumb {
		margin-bottom: 0.75rem;
		font-size: 0.88rem;
		color: var(--text-muted);
	}

	.breadcrumb a:hover {
		color: var(--accent);
	}

	.detail-head {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 1rem;
		flex-wrap: wrap;
		margin-bottom: 1.25rem;
	}

	.detail-head h1 {
		margin: 0 0 0.45rem;
		font-size: 1.5rem;
	}

	.meta-badges {
		display: flex;
		flex-wrap: wrap;
		gap: 0.4rem;
	}

	.meta-grid {
		margin: 0.6rem 0 0;
		display: flex;
		flex-wrap: wrap;
		gap: 0.35rem 1.25rem;
		font-size: 0.86rem;
	}

	.meta-item {
		display: inline-flex;
		align-items: baseline;
		gap: 0.35rem;
	}

	.meta-item dt {
		color: var(--text-muted);
	}

	.meta-item dt::after {
		content: ':';
	}

	.meta-item dd {
		margin: 0;
		font-weight: 500;
		color: var(--text);
	}

	.meta-notes {
		margin: 0.35rem 0 0;
		font-size: 0.86rem;
	}

	.head-controls {
		display: flex;
		align-items: flex-end;
		gap: 0.65rem;
		flex-wrap: wrap;
	}

	.asof-row {
		display: flex;
		gap: 0.5rem;
		align-items: center;
	}

	.asof-input {
		width: 145px;
	}

	.edit-card {
		margin-bottom: 1.25rem;
	}

	h2 {
		margin: 0 0 0.3rem;
		font-size: 1.1rem;
	}

	h3 {
		margin: 1.25rem 0 0.5rem;
		font-size: 0.95rem;
		color: var(--text-muted);
	}

	section > p.muted {
		margin: 0 0 1rem;
		font-size: 0.9rem;
	}

	.forms-split {
		display: grid;
		grid-template-columns: minmax(0, 1.35fr) minmax(0, 1fr);
		gap: 1.25rem;
		align-items: start;
	}

	.form-grid {
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 0.75rem;
	}

	.val-history {
		border-top: 1px solid var(--border);
		margin-top: 1.25rem;
	}

	.card-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.75rem;
		flex-wrap: wrap;
		margin-bottom: 0.3rem;
	}

	.card-head h2 {
		margin: 0;
	}

	.online-toggle-wrap {
		display: inline-flex;
		align-items: center;
		gap: 0.25rem;
	}

	.switch-toggle {
		display: inline-flex;
		align-items: center;
		gap: 0.45rem;
		font-size: 0.84rem;
		font-weight: 500;
		color: var(--text-muted);
		cursor: pointer;
	}

	.switch-toggle input {
		position: absolute;
		opacity: 0;
		width: 0;
		height: 0;
	}

	.switch-track {
		position: relative;
		width: 2rem;
		height: 1.125rem;
		border-radius: 999px;
		background: var(--border);
		transition: background 0.15s ease;
		flex-shrink: 0;
	}

	.switch-track::after {
		content: '';
		position: absolute;
		top: 2px;
		left: 2px;
		width: calc(1.125rem - 4px);
		height: calc(1.125rem - 4px);
		border-radius: 50%;
		background: var(--surface);
		transition: transform 0.15s ease;
	}

	.switch-toggle input:checked + .switch-track {
		background: var(--accent);
	}

	.switch-toggle input:checked + .switch-track::after {
		transform: translateX(0.875rem);
	}

	.switch-toggle input:disabled + .switch-track {
		opacity: 0.6;
	}

	.sync-status {
		display: inline-flex;
		align-items: center;
		gap: 0.35rem;
	}

	.status-dot {
		width: 0.5rem;
		height: 0.5rem;
		border-radius: 50%;
		flex-shrink: 0;
	}

	.status-dot--ok {
		background: var(--positive);
	}

	.status-dot--stale {
		background: var(--warning);
	}

	.status-dot--error {
		background: var(--negative);
	}

	.status-dot--off {
		background: var(--text-muted);
	}

	.manual-toggle-row {
		margin-top: 0.5rem;
		margin-bottom: 0.75rem;
	}

	.tx-edit-box {
		margin: 0.75rem 0 1.25rem;
		padding: 1rem;
		border: 1px solid var(--accent);
		border-radius: var(--radius);
		background: var(--accent-soft);
	}

	.tx-edit-box h3 {
		margin: 0 0 0.75rem;
		color: var(--accent);
	}

	.row-actions {
		display: flex;
		align-items: center;
		gap: 0.25rem;
	}

	.empty {
		margin: 0.5rem 0 0;
	}

	.danger-row {
		display: flex;
		justify-content: flex-end;
	}

	@media (max-width: 860px) {
		.forms-split {
			grid-template-columns: 1fr;
		}
	}

	@media (max-width: 560px) {
		.form-grid {
			grid-template-columns: 1fr;
		}
	}
</style>
