<script lang="ts">
	import { enhance } from '$app/forms';
	import HelpTooltip from '#lib/components/HelpTooltip.svelte';
	import {
		IPCA_ANNIVERSARY_HELP,
		IPCA_LAG_HELP,
		RF_TRANSACTION_TYPES,
		RF_TYPE_LABELS,
		TAX_REGIME_LABELS,
		TRANSACTION_TYPE_LABELS,
		type RfTransactionType
	} from '#lib/finance/labels';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	let txType = $state<RfTransactionType>('BUY');

	let showQuantityFields = $derived(txType === 'BUY' || txType === 'SELL' || txType === 'MATURITY');
	let showTaxField = $derived(txType !== 'BUY');
	let showContractedRateField = $derived(txType === 'BUY');
	let quantityRequired = $derived(txType === 'BUY' || txType === 'SELL');
</script>

<div class="breadcrumb">
	<a href="/assets">← Voltar para Ativos</a>
</div>

<section class="detail-head">
	<div>
		<h1>{data.asset.name}</h1>
		<div class="meta-badges">
			{#if data.asset.rfType}
				<span class="badge">{RF_TYPE_LABELS[data.asset.rfType]}</span>
			{/if}
			<span class="badge badge--accent num">{data.terms.rateFormatted}</span>
			<span class="badge">{TAX_REGIME_LABELS[data.asset.taxRegime]}</span>
			{#if data.terms.indexer === 'IPCA_PLUS'}
				<span class="badge">
					{data.terms.anniversaryDay
						? `Aniversário: dia ${data.terms.anniversaryDay}`
						: 'Ciclo: mês civil'}
				</span>
				<span class="badge">Defasagem: {data.terms.indexLagMonths} mês(es)</span>
			{/if}
			{#if data.terms.maturityDate}
				<span class="badge num">Venc.: {data.terms.maturityDate}</span>
			{/if}
		</div>
		{#if data.asset.ticker || data.asset.issuer || data.asset.notes}
			<p class="muted meta-line">
				{[data.asset.ticker, data.asset.issuer, data.asset.notes].filter(Boolean).join(' · ')}
			</p>
		{/if}
	</div>

	<form method="GET" class="asof-form">
		<label class="field">
			<span>Data-base</span>
			<div class="asof-row">
				<input class="input num" type="date" name="asOf" value={data.asOfDate} />
				<button class="btn" type="submit">Calcular</button>
			</div>
		</label>
	</form>
</section>

{#if data.evaluationError}
	<p class="alert alert--error">Erro ao calcular posição: {data.evaluationError}</p>
{/if}

{#if data.position?.isEstimated}
	<p class="alert alert--warning">
		<strong>Curva estimada:</strong> o cache do BCB está disponível até
		<span class="num">{data.position.dataAvailableUntil ?? 'sem histórico'}</span>. Os dias
		faltantes usaram a última taxa conhecida ou premissas globais.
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
				{#if data.position.isEstimated}
					<span class="badge badge--warning">Estimado</span>
				{/if}
			</span>
			<strong class="kpi__value num">{data.position.curveValueFormatted}</strong>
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
					<span class="muted">PU ({data.position.market.date}):</span>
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
				<span class="kpi__sub muted">Nenhuma marcação registrada até {data.asOfDate}.</span>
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
					<span class="muted">sobre investido</span>
				{/if}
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
						{#if data.position.market.totalReturnPercentFormatted}
							({data.position.market.totalReturnPercentFormatted})
						{/if}
					</span>
				</span>
			{/if}
		</article>
	</section>
{/if}

<div class="stack">
	{#if data.terms.indexer === 'IPCA_PLUS'}
		<section class="card ipca-config">
			<div class="ipca-config__head">
				<div>
					<h2>Parâmetros de Apropriação do IPCA</h2>
					<p class="muted">
						Ajuste o dia de aniversário e a defasagem conforme a escritura do título (ex: dia 15 +
						defasagem 0 para NTN-B/CRA, ou dia da compra + defasagem 0 para CDB IPCA+).
					</p>
				</div>
			</div>

			{#if form?.ipcaError}
				<p class="alert alert--error">{form.ipcaError}</p>
			{/if}
			{#if form?.ipcaSuccess}
				<p class="alert alert--success">{form.ipcaSuccess}</p>
			{/if}

			<form method="POST" action="?/updateIpcaTerms" use:enhance class="ipca-form">
				<label class="field">
					<span>
						Dia de aniversário (1–31)
						<HelpTooltip text={IPCA_ANNIVERSARY_HELP} label="Como funciona o dia de aniversário" />
					</span>
					<input
						class="input num"
						name="anniversaryDay"
						type="number"
						min="1"
						max="31"
						placeholder="Vazio = mês civil"
						value={data.terms.anniversaryDay ?? ''}
					/>
				</label>

				<label class="field">
					<span>
						Defasagem IPCA (meses)
						<HelpTooltip text={IPCA_LAG_HELP} label="Como funciona a defasagem de IPCA" />
					</span>
					<input
						class="input num"
						name="indexLagMonths"
						type="number"
						min="0"
						max="6"
						value={data.terms.indexLagMonths}
						required
					/>
				</label>

				<button class="btn btn--primary" type="submit">Salvar curva</button>
			</form>
		</section>
	{/if}

	<!-- Open Lots Table -->
	{#if data.position && data.position.lots.length > 0}
		<section class="card">
			<h2>Lotes em Aberto (FIFO)</h2>
			<div class="table-wrap">
				<table class="table">
					<thead>
						<tr>
							<th>Data Compra</th>
							<th>Corretora</th>
							<th class="num-right">Qtd</th>
							<th>Taxa do Lote</th>
							<th class="num-right">Custo Restante</th>
							<th class="num-right">PU Custo</th>
							<th class="num-right">Curva</th>
							<th class="num-right">Em Aberto (Curva)</th>
							<th class="num-right">Mercado</th>
							<th class="num-right">Δ Mercado</th>
						</tr>
					</thead>
					<tbody>
						{#each data.position.lots as lot (lot.txId)}
							<tr>
								<td class="num">{lot.date}</td>
								<td class="muted">{lot.brokerName ?? '—'}</td>
								<td class="num num-right">{lot.quantity}</td>
								<td class="num">{lot.rateFormatted}</td>
								<td class="num num-right">{lot.costBasisFormatted}</td>
								<td class="num num-right">{lot.unitCostFormatted}</td>
								<td class="num num-right">{lot.curveValueFormatted}</td>
								<td
									class="num num-right"
									class:positive={lot.unrealizedGainCurveSign > 0}
									class:negative={lot.unrealizedGainCurveSign < 0}
								>
									{lot.unrealizedGainCurveFormatted}
								</td>
								<td class="num num-right">{lot.marketValueFormatted ?? '—'}</td>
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
	{/if}

	<!-- Quick Entry Forms -->
	<div class="forms-split">
		<!-- Add Transaction -->
		<section class="card">
			<h2>Novo Lançamento</h2>
			<p class="muted">
				Registre compras, cupons, amortizações, vendas ou vencimento. Para compras/vendas, o Valor
				Bruto é opcional se Qtd e PU forem informados.
			</p>

			{#if form?.txError}
				<p class="alert alert--error">{form.txError}</p>
			{/if}
			{#if form?.txSuccess}
				<p class="alert alert--success">{form.txSuccess}</p>
			{/if}

			<form method="POST" action="?/addTransaction" use:enhance>
				<div class="form-grid">
					<label class="field">
						<span>Tipo *</span>
						<select class="input" name="type" bind:value={txType}>
							{#each RF_TRANSACTION_TYPES as typeOpt (typeOpt)}
								<option value={typeOpt}>{TRANSACTION_TYPE_LABELS[typeOpt]}</option>
							{/each}
						</select>
					</label>

					<label class="field">
						<span>Data *</span>
						<input class="input num" name="date" type="date" value={data.todayIso} required />
					</label>

					<label class="field">
						<span>Corretora (opcional)</span>
						<select class="input" name="brokerId">
							<option value="">Sem corretora</option>
							{#each data.brokers as broker (broker.id)}
								<option value={broker.id}>{broker.name}</option>
							{/each}
						</select>
					</label>

					{#if showQuantityFields}
						<label class="field">
							<span>Quantidade {quantityRequired ? '*' : '(vazio = tudo)'}</span>
							<input
								class="input num"
								name="quantity"
								type="text"
								inputmode="decimal"
								placeholder="Ex: 10"
								required={quantityRequired}
							/>
						</label>

						<label class="field">
							<span>PU / Preço Unitário</span>
							<input
								class="input num"
								name="unitPrice"
								type="text"
								inputmode="decimal"
								placeholder="Ex: 1024,5132"
							/>
						</label>
					{/if}

					<label class="field">
						<span>Valor Bruto (R$) {showQuantityFields ? '' : '*'}</span>
						<input
							class="input num"
							name="grossAmount"
							type="text"
							inputmode="decimal"
							placeholder="Ex: 10000,00"
							required={!showQuantityFields}
						/>
					</label>

					{#if showTaxField}
						<label class="field">
							<span>IR Retido (R$)</span>
							<input
								class="input num"
								name="taxAmount"
								type="text"
								inputmode="decimal"
								placeholder="0,00"
							/>
						</label>
					{/if}

					<label class="field">
						<span>Taxas / Corretagem (R$)</span>
						<input
							class="input num"
							name="feeAmount"
							type="text"
							inputmode="decimal"
							placeholder="0,00"
						/>
					</label>

					{#if showContractedRateField}
						<label class="field">
							<span>Taxa do lote % (opcional)</span>
							<input
								class="input num"
								name="contractedRatePercent"
								type="text"
								inputmode="decimal"
								placeholder="Sobrescreve taxa padrão"
							/>
						</label>
					{/if}

					<label class="field span-2">
						<span>Observações (opcional)</span>
						<input class="input" name="notes" type="text" placeholder="Ex: Cupom semestral" />
					</label>
				</div>

				<button class="btn btn--primary" type="submit">Registrar lançamento</button>
			</form>
		</section>

		<!-- Market Valuation -->
		<section class="card">
			<h2>Marcação a Mercado (PU)</h2>
			<p class="muted">
				Informe o PU de mercado exibido na corretora ou Tesouro Direto para comparar com a Curva.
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
						<input class="input num" name="date" type="date" value={data.todayIso} required />
					</label>

					<label class="field">
						<span>PU de Mercado (R$) *</span>
						<input
							class="input num"
							name="unitPrice"
							type="text"
							inputmode="decimal"
							placeholder="Ex: 1042,183942"
							required
						/>
					</label>

					<label class="field span-2">
						<span>Observações (opcional)</span>
						<input class="input" name="notes" type="text" placeholder="Ex: Extrato BTG" />
					</label>
				</div>

				<button class="btn btn--primary" type="submit">Salvar marcação</button>
			</form>

			{#if data.valuations.length > 0}
				<div class="val-history">
					<h3>Histórico de Marcações</h3>
					<div class="table-wrap">
						<table class="table">
							<thead>
								<tr>
									<th>Data</th>
									<th class="num-right">PU</th>
									<th>Obs.</th>
									<th style="width: 1%"></th>
								</tr>
							</thead>
							<tbody>
								{#each data.valuations as val (val.id)}
									<tr>
										<td class="num">{val.date}</td>
										<td class="num num-right">{val.unitPriceFormatted}</td>
										<td class="muted">{val.notes ?? '—'}</td>
										<td>
											<form method="POST" action="?/deleteValuation" use:enhance>
												<input type="hidden" name="id" value={val.id} />
												<button class="btn btn--danger-ghost" type="submit">Remover</button>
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
							<th>Corretora</th>
							<th class="num-right">Qtd</th>
							<th class="num-right">PU</th>
							<th class="num-right">Valor Bruto</th>
							<th class="num-right">IR</th>
							<th class="num-right">Taxas</th>
							<th>Taxa Lote</th>
							<th>Obs.</th>
							<th style="width: 1%"></th>
						</tr>
					</thead>
					<tbody>
						{#each data.transactions as tx (tx.id)}
							<tr>
								<td class="num">{tx.date}</td>
								<td>
									<span
										class="badge"
										class:badge--accent={tx.type === 'BUY'}
										class:badge--positive={tx.type === 'COUPON' || tx.type === 'AMORTIZATION'}
										class:badge--warning={tx.type === 'SELL' || tx.type === 'MATURITY'}
									>
										{TRANSACTION_TYPE_LABELS[tx.type]}
									</span>
								</td>
								<td class="muted">{tx.brokerName ?? '—'}</td>
								<td class="num num-right">{tx.quantity ?? '—'}</td>
								<td class="num num-right">{tx.unitPriceFormatted ?? '—'}</td>
								<td class="num num-right">{tx.grossAmountFormatted}</td>
								<td class="num num-right muted">{tx.taxAmountFormatted}</td>
								<td class="num num-right muted">{tx.feeAmountFormatted}</td>
								<td class="num muted">{tx.contractedRateFormatted ?? '—'}</td>
								<td class="muted">{tx.notes ?? '—'}</td>
								<td>
									<form method="POST" action="?/deleteTransaction" use:enhance>
										<input type="hidden" name="id" value={tx.id} />
										<button class="btn btn--danger-ghost" type="submit">Remover</button>
									</form>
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
		<form method="POST" action="?/deleteAsset">
			<button
				class="btn btn--danger-ghost"
				type="submit"
				onclick={(e) => {
					if (!confirm(`Remover "${data.asset.name}" e todos os seus lançamentos?`)) {
						e.preventDefault();
					}
				}}
			>
				Excluir ativo permanentemente
			</button>
		</form>
	</section>
</div>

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

	.meta-line {
		margin: 0.45rem 0 0;
		font-size: 0.9rem;
	}

	.asof-row {
		display: flex;
		gap: 0.5rem;
		align-items: center;
	}

	.inline-link {
		text-decoration: underline;
		font-weight: 600;
		margin-left: 0.35rem;
	}

	.kpi-grid {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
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

	.empty {
		margin: 0.5rem 0 0;
	}

	.danger-row {
		display: flex;
		justify-content: flex-end;
	}

	.ipca-config__head p {
		margin: 0 0 0.85rem;
		font-size: 0.88rem;
	}

	.ipca-form {
		display: grid;
		grid-template-columns: minmax(180px, 240px) minmax(180px, 240px) auto;
		gap: 0.75rem;
		align-items: end;
	}

	@media (max-width: 860px) {
		.forms-split {
			grid-template-columns: 1fr;
		}
	}

	@media (max-width: 560px) {
		.form-grid,
		.ipca-form {
			grid-template-columns: 1fr;
		}
		.span-2 {
			grid-column: span 1;
		}
	}
</style>
