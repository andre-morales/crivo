<script lang="ts">
	import { enhance } from '$app/forms';
	import AssetProjectionCard from '#lib/components/AssetProjectionCard.svelte';
	import ConfirmDialog from '#lib/components/ConfirmDialog.svelte';
	import DateInput from '#lib/components/DateInput.svelte';
	import FixedIncomeAssetForm from '#lib/components/FixedIncomeAssetForm.svelte';
	import HelpTooltip from '#lib/components/HelpTooltip.svelte';
	import NonRfAssetForm from '#lib/components/NonRfAssetForm.svelte';
	import NonRfPositionView from '#lib/components/NonRfPositionView.svelte';
	import TransactionForm from '#lib/components/TransactionForm.svelte';
	import {
		ASSET_CLASS_LABELS,
		RF_TYPE_LABELS,
		TAX_REGIME_LABELS,
		TRANSACTION_TYPE_LABELS
	} from '#lib/finance/labels';
	import type { SerializedTransactionRow } from '#lib/server/portfolio/fixed-income';
	import { isoToBrDate } from '#lib/utils/date';
	import type { ActionData, PageData } from './$types';

	const { data, form }: { data: PageData; form: ActionData } = $props();

	let showEditAsset = $state(false);
	const isEditOpen = $derived(showEditAsset || Boolean(form?.editError));
	let editingTx = $state<SerializedTransactionRow | null>(null);
	let showDeleteDialog = $state(false);
	let deleteAssetFormEl = $state<HTMLFormElement | null>(null);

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
					ratePercentInput: data.terms.ratePercentInput,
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
				<span class="badge badge--accent">{data.terms.rateFormatted}</span>
				{#if data.terms.maturityDate}
					<span class="badge">Venc.: {isoToBrDate(data.terms.maturityDate)}</span>
				{/if}
			{:else}
				<span class="badge badge--accent">{ASSET_CLASS_LABELS[data.asset.assetClass]}</span>
				{#if data.asset.ticker}
					<span class="badge">{data.asset.ticker}</span>
				{/if}
			{/if}
		</div>
		{#if metaItems.length > 0}
			<dl class="meta-grid">
				{#each metaItems as item (item.label)}
					<div class="meta-item">
						<dt>{item.label}</dt>
						<dd>{item.value}</dd>
					</div>
				{/each}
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

		<button
			class="btn btn--outlined"
			type="button"
			onclick={() => (showEditAsset = !showEditAsset)}
		>
			{isEditOpen ? 'Fechar edição' : 'Editar ativo'}
		</button>
	</div>
</section>

{#if form?.editSuccess && !isEditOpen}
	<p class="alert alert--success">{form.editSuccess}</p>
{/if}

{#if isEditOpen}
	<section class="card edit-card">
		<h2>Editar Ativo</h2>
		<p class="muted">
			Altere qualquer característica do ativo sem perder seus lançamentos ou marcações.
		</p>
		{#if data.kind === 'RENDA_FIXA' && rfEditInitial}
			<FixedIncomeAssetForm
				action="?/updateAsset"
				submitLabel="Salvar alterações"
				brokers={data.brokers}
				initial={rfEditInitial}
				error={form?.editError ?? null}
				success={form?.editSuccess ?? null}
				onSuccess={() => (showEditAsset = false)}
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
				onSuccess={() => (showEditAsset = false)}
			/>
		{/if}
	</section>
{/if}

{#if data.evaluationError}
	<p class="alert alert--error">Erro ao calcular posição: {data.evaluationError}</p>
{/if}

{#if data.kind === 'RENDA_FIXA'}
	{#if data.position?.isEstimated}
		<p class="alert alert--warning">
			<strong>Curva estimada:</strong> o cache do BCB está disponível até
			<span class="num">
				{data.position.dataAvailableUntil
					? isoToBrDate(data.position.dataAvailableUntil)
					: 'sem histórico'}
			</span>. Os dias faltantes usaram a última taxa conhecida ou premissas globais.
			<a href="/settings" class="inline-link">Sincronizar índices BCB →</a>
		</p>
	{/if}

	{#if data.position}
		<!-- KPI Grid: Curva vs Mercado & Amortization-safe Returns -->
		<section class="kpi-grid">
			<article class="card kpi">
				<span class="kpi__label">Principal Restante</span>
				<strong class="kpi__value num">{data.position.remainingCostBasisFormatted}</strong>
				<span class="kpi__sub muted">
					Investido: <span class="num">{data.position.totalInvestedFormatted}</span> · Qtd:
					<span class="num">{data.position.openQuantity}</span>
				</span>
			</article>

			<article class="card kpi">
				<span class="kpi__label">
					Marcação na Curva (Bruto)
					<HelpTooltip label="Como é calculada a Marcação na Curva">
						Evolui cada lote pela taxa contratada em dias úteis ANBIMA (252 d.u./ano) e deduz o
						valor integral de cupons e amortizações na data do pagamento (método TIR/fluxo
						descontado).
						<br /><br />
						Em títulos com amortização, e que foram comprados no secundário, algumas corretoras abatem
						o saldo proporcionalmente ou pelo % do PU Par, gerando pequenas diferenças no cálculo.
					</HelpTooltip>
					{#if data.position.isEstimated}
						<span class="badge badge--warning">Estimado</span>
					{/if}
				</span>
				<strong class="kpi__value num">{data.position.curveValueFormatted}</strong>
				<span class="kpi__sub">
					<span class="muted">Líquido:</span>
					<strong class="num">{data.position.netCurveValueFormatted}</strong>
					<span class="muted">· IR est.:</span>
					<span class="num">{data.position.estimatedIrCurveFormatted}</span>
				</span>
				<span class="kpi__sub">
					{#if data.position.curveUnitPriceFormatted}
						<span class="muted">PU:</span>
						<span class="num">{data.position.curveUnitPriceFormatted}</span> ·
					{/if}
					<span class="muted">Em aberto:</span>
					<span
						class="num"
						class:positive={data.position.unrealizedGainCurveSign > 0}
						class:negative={data.position.unrealizedGainCurveSign < 0}
					>
						{data.position.unrealizedGainCurveFormatted}
					</span>
				</span>
			</article>

			<article class="card kpi">
				<span class="kpi__label">Marcação a Mercado (Bruto)</span>
				{#if data.position.market}
					<strong class="kpi__value num">{data.position.market.totalValueFormatted}</strong>
					<span class="kpi__sub">
						<span class="muted">Líquido:</span>
						<strong class="num">{data.position.market.netValueFormatted}</strong>
						<span class="muted">· IR est.:</span>
						<span class="num">{data.position.market.estimatedIrFormatted}</span>
					</span>
					<span class="kpi__sub">
						<span class="muted">PU ({isoToBrDate(data.position.market.date)}):</span>
						<span class="num">{data.position.market.unitPriceFormatted}</span>
					</span>
					<span class="kpi__sub">
						<span class="muted">vs. Curva:</span>
						<span
							class="num"
							class:positive={data.position.market.deltaVsCurveSign > 0}
							class:negative={data.position.market.deltaVsCurveSign < 0}
						>
							{data.position.market.deltaVsCurveFormatted}
							{#if data.position.market.deltaPercentVsCurveFormatted}
								({data.position.market.deltaPercentVsCurveFormatted})
							{/if}
						</span>
					</span>
				{:else}
					<strong class="kpi__value muted">—</strong>
					<span class="kpi__sub muted">
						Nenhuma marcação registrada até {isoToBrDate(data.asOfDate)}.
					</span>
				{/if}
			</article>

			<article class="card kpi">
				<span class="kpi__label">Caixa Recebido (Líquido)</span>
				<strong class="kpi__value num">{data.position.totalCashReceivedNetFormatted}</strong>
				<span class="kpi__sub muted">
					Cupons: <span class="num">{data.position.totalCouponsNetFormatted}</span> · Amortiz.:
					<span class="num">{data.position.totalAmortizationsNetFormatted}</span>
				</span>
			</article>

			<article class="card kpi">
				<span class="kpi__label">Lucro Total (Curva)</span>
				<strong
					class="kpi__value num"
					class:positive={data.position.totalReturnCurveSign > 0}
					class:negative={data.position.totalReturnCurveSign < 0}
				>
					{data.position.totalReturnCurveFormatted}
				</strong>
				<span class="kpi__sub">
					{#if data.position.totalReturnPercentCurveFormatted}
						<span
							class="num"
							class:positive={data.position.totalReturnCurveSign > 0}
							class:negative={data.position.totalReturnCurveSign < 0}
						>
							{data.position.totalReturnPercentCurveFormatted}
						</span>
						<span class="muted">bruto · Líq.:</span>
					{:else}
						<span class="muted">Líquido:</span>
					{/if}
					<span
						class="num"
						class:positive={data.position.netTotalReturnCurveSign > 0}
						class:negative={data.position.netTotalReturnCurveSign < 0}
					>
						{data.position.netTotalReturnCurveFormatted}
						{#if data.position.netTotalReturnPercentCurveFormatted}
							({data.position.netTotalReturnPercentCurveFormatted})
						{/if}
					</span>
				</span>
				{#if data.position.market}
					<span class="kpi__sub">
						<span class="muted">A Mercado:</span>
						<span
							class="num"
							class:positive={data.position.market.totalReturnSign > 0}
							class:negative={data.position.market.totalReturnSign < 0}
						>
							{data.position.market.totalReturnFormatted}
						</span>
						<span class="muted">· Líq.:</span>
						<span
							class="num"
							class:positive={data.position.market.netTotalReturnSign > 0}
							class:negative={data.position.market.netTotalReturnSign < 0}
						>
							{data.position.market.netTotalReturnFormatted}
						</span>
					</span>
				{/if}
			</article>

			<article class="card kpi">
				<span class="kpi__label">
					TIR (XIRR) — Curva
					<HelpTooltip label="O que é a TIR (XIRR)">
						Taxa Interna de Retorno anualizada (base 365 dias corridos) considerando as datas e
						valores exatos de cada compra, cupom, amortização, venda e saldo atual.
					</HelpTooltip>
				</span>
				{#if data.position.xirrCurveGrossFormatted}
					<strong
						class="kpi__value num"
						class:positive={(data.position.xirrCurveGrossSign ?? 0) > 0}
						class:negative={(data.position.xirrCurveGrossSign ?? 0) < 0}
					>
						{data.position.xirrCurveGrossFormatted} a.a.
					</strong>
					<span class="kpi__sub">
						<span class="muted">Líquido:</span>
						<span
							class="num"
							class:positive={(data.position.xirrCurveNetSign ?? 0) > 0}
							class:negative={(data.position.xirrCurveNetSign ?? 0) < 0}
						>
							{data.position.xirrCurveNetFormatted} a.a.
						</span>
					</span>
					{#if data.position.market?.xirrGrossFormatted}
						<span class="kpi__sub">
							<span class="muted">A Mercado:</span>
							<span
								class="num"
								class:positive={(data.position.market.xirrGrossSign ?? 0) > 0}
								class:negative={(data.position.market.xirrGrossSign ?? 0) < 0}
							>
								{data.position.market.xirrGrossFormatted}
							</span>
							<span class="muted">· Líq.:</span>
							<span
								class="num"
								class:positive={(data.position.market.xirrNetSign ?? 0) > 0}
								class:negative={(data.position.market.xirrNetSign ?? 0) < 0}
							>
								{data.position.market.xirrNetFormatted}
							</span>
						</span>
					{/if}
				{:else}
					<strong class="kpi__value muted">—</strong>
					<span class="kpi__sub muted">
						Necessário ao menos 1 dia corrido entre os fluxos de caixa.
					</span>
				{/if}
			</article>
		</section>
	{/if}
{:else if data.position}
	<NonRfPositionView kind={data.kind} position={data.position} />
{/if}

<div class="stack">
	{#if data.kind === 'RENDA_FIXA' && data.position && data.position.lots.length > 0}
		<section class="card">
			<h2>Lotes em Aberto (FIFO)</h2>
			<div class="table-wrap">
				<table class="table">
					<thead>
						<tr>
							<th>Data Compra</th>
							<th class="num-right">Qtd</th>
							<th>Taxa do Lote</th>
							<th class="num-right">IR (Prazo)</th>
							<th class="num-right">Custo Restante</th>
							<th class="num-right">PU Custo</th>
							<th class="num-right">Curva (Bruto / Líq.)</th>
							<th class="num-right">Em Aberto (Curva)</th>
							<th class="num-right">Mercado (Bruto / Líq.)</th>
							<th class="num-right">Δ Mercado</th>
						</tr>
					</thead>
					<tbody>
						{#each data.position.lots as lot (lot.txId)}
							<tr>
								<td class="num">{isoToBrDate(lot.date)}</td>
								<td class="num num-right">{lot.quantity}</td>
								<td class="num">{lot.rateFormatted}</td>
								<td class="num num-right">
									<div>{lot.irRateFormatted}</div>
									<div class="sub muted">{lot.daysHeld}d</div>
								</td>
								<td class="num num-right">{lot.costBasisFormatted}</td>
								<td class="num num-right">{lot.unitCostFormatted}</td>
								<td class="num num-right">
									<div>{lot.curveValueFormatted}</div>
									<div class="sub muted">Líq.: {lot.netCurveValueFormatted}</div>
								</td>
								<td
									class="num num-right"
									class:positive={lot.unrealizedGainCurveSign > 0}
									class:negative={lot.unrealizedGainCurveSign < 0}
								>
									{lot.unrealizedGainCurveFormatted}
								</td>
								<td class="num num-right">
									{#if lot.marketValueFormatted}
										<div>{lot.marketValueFormatted}</div>
										<div class="sub muted">Líq.: {lot.netMarketValueFormatted}</div>
									{:else}
										—
									{/if}
								</td>
								<td
									class="num num-right"
									class:positive={(lot.marketDeltaSign ?? 0) > 0}
									class:negative={(lot.marketDeltaSign ?? 0) < 0}
								>
									{lot.marketDeltaFormatted ?? '—'}
								</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		</section>

		<AssetProjectionCard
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
			<h2>{data.kind === 'RENDA_FIXA' ? 'Marcação a Mercado (PU)' : 'Cotação / Valor da Cota'}</h2>
			<p class="muted">
				{data.kind === 'RENDA_FIXA'
					? 'Informe o PU de mercado exibido na corretora ou Tesouro Direto para comparar com a Curva.'
					: 'Informe a cotação de fechamento ou o valor da cota para atualizar o saldo a mercado.'}
			</p>

			{#if form?.valError}
				<p class="alert alert--error">{form.valError}</p>
			{/if}
			{#if form?.valSuccess}
				<p class="alert alert--success">{form.valSuccess}</p>
			{/if}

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

			{#if data.valuations.length > 0}
				<div class="val-history">
					<h3>Histórico de Marcações</h3>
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
										<td class="num num-right">{val.unitPriceFormatted}</td>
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
									{tx.type === 'SPLIT' ? (tx.splitRatioFormatted ?? '—') : (tx.quantity ?? '—')}
								</td>
								<td class="num num-right">{tx.unitPriceFormatted ?? '—'}</td>
								<td class="num num-right">{tx.grossAmountFormatted}</td>
								<td class="num num-right muted">{tx.taxAmountFormatted}</td>
								<td class="num num-right muted">{tx.feeAmountFormatted}</td>
								{#if data.kind === 'RENDA_FIXA'}
									<td class="num muted">{tx.contractedRateFormatted ?? '—'}</td>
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

	.inline-link {
		text-decoration: underline;
		font-weight: 600;
		margin-left: 0.35rem;
	}

	.kpi-grid {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
		gap: 0.9rem;
		margin-bottom: 1.25rem;
	}

	.kpi {
		display: flex;
		flex-direction: column;
		gap: 0.3rem;
		padding: 1rem 1.1rem;
	}

	.kpi__label {
		font-size: 0.8rem;
		font-weight: 600;
		color: var(--text-muted);
		text-transform: uppercase;
		letter-spacing: 0.03em;
		display: flex;
		align-items: center;
		gap: 0.4rem;
		flex-wrap: wrap;
	}

	.kpi__value {
		font-size: 1.3rem;
		line-height: 1.25;
	}

	.kpi__sub {
		font-size: 0.82rem;
	}

	.stack {
		display: flex;
		flex-direction: column;
		gap: 1.25rem;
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
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 0.75rem;
		margin-bottom: 1rem;
	}

	.span-2 {
		grid-column: span 2;
	}

	.val-history {
		border-top: 1px solid var(--border);
		margin-top: 1.25rem;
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
		.span-2 {
			grid-column: span 1;
		}
	}
</style>
