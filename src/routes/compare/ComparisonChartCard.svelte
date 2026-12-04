<script lang="ts">
	import type { ChartData, ChartDataset, ChartOptions } from 'chart.js';
	import type Decimal from 'decimal.js';
	import BenchmarkFootnotes from '#lib/components/charts/BenchmarkFootnotes.svelte';
	import TimeframeSelector from '#lib/components/charts/TimeframeSelector.svelte';
	import Money from '#lib/components/format/Money.svelte';
	import Percent from '#lib/components/format/Percent.svelte';
	import ChartCanvas from '#lib/components/ui/ChartCanvas.svelte';
	import HelpTooltip from '#lib/components/ui/HelpTooltip.svelte';
	import PopoverMenu from '#lib/components/ui/PopoverMenu.svelte';
	import SegmentedControl from '#lib/components/ui/SegmentedControl.svelte';
	import type { AvailableBenchmarkId } from '#lib/finance/benchmarks';
	import { formatPercent, HUNDRED } from '#lib/finance/decimal';
	import type { PortfolioComparisonSeries } from '#lib/finance/performance/types';
	import { getPerformanceSeriesColor } from '#lib/utils/chart';
	import { calendarDaysBetween, type IsoDate, isoToBrDate } from '#lib/utils/date';
	import {
		BENCHMARK_DASHES,
		buildPerformanceChartOptions,
		formatAxisDate,
		rebaseToPeriodReturns,
		resolveWindowStartIndex,
		selectTwrLevels,
		TAX_BASIS_OPTIONS,
		type TaxBasis,
		type Timeframe,
		TIMEFRAME_OPTIONS,
		TOTAL_INVESTED_DASH,
		VALUATION_MODE_OPTIONS,
		type ValuationMode
	} from '#lib/utils/performance-chart';

	type ChartMode = 'WEALTH' | 'RETURN';

	const CHART_MODE_OPTIONS: ReadonlyArray<{ value: ChartMode; label: string }> = [
		{ value: 'WEALTH', label: 'Patrimônio (R$)' },
		{ value: 'RETURN', label: 'Rentabilidade (%)' }
	];

	interface Props {
		comparison: PortfolioComparisonSeries | null;
		asOfDate: IsoDate;
		initialEnabledBenchmarks: readonly AvailableBenchmarkId[];
		onEnabledBenchmarksChange: (ids: AvailableBenchmarkId[]) => void | Promise<void>;
	}

	const { comparison, asOfDate, initialEnabledBenchmarks, onEnabledBenchmarksChange }: Props =
		$props();

	let chartMode = $state<ChartMode>('WEALTH');
	let valuationMode = $state<ValuationMode>('CURVE');
	let taxBasis = $state<TaxBasis>('GROSS');
	let timeframe = $state<Timeframe>('ALL');
	let showTotalInvested = $state(true);
	let enabledIds = $derived<AvailableBenchmarkId[]>([...initialEnabledBenchmarks]);

	const activeTimeframeLabel = $derived(
		TIMEFRAME_OPTIONS.find((opt) => opt.id === timeframe)?.label ?? 'Tudo'
	);
	const isEmpty = $derived(!comparison || comparison.dates.length < 2);
	const isMissingMarket = $derived(
		valuationMode === 'MARKET' && Boolean(comparison) && !comparison!.hasMarketData
	);

	const windowed = $derived.by(() => {
		if (!comparison || comparison.dates.length < 2) return null;

		const startIdx = resolveWindowStartIndex(comparison.dates, timeframe);
		const dates = comparison.dates.slice(startIdx);
		const spanDays = calendarDaysBetween(dates[0], dates[dates.length - 1]);
		const longSpan = spanDays > 365;

		const rawTwr = selectTwrLevels(comparison, valuationMode, taxBasis);
		const portfolioReturns = rebaseToPeriodReturns(rawTwr, startIdx);
		const portfolioFinalReturn = portfolioReturns[portfolioReturns.length - 1];

		const rawValues = selectWealthValues(comparison, valuationMode, taxBasis);
		const portfolioValues = rawValues.slice(startIdx);
		const portfolioFinalValue = portfolioValues[portfolioValues.length - 1];

		const rawInvested =
			taxBasis === 'NET' ? comparison.cumulativeInvestedNet : comparison.cumulativeInvestedGross;
		const cumulativeInvested = rawInvested.slice(startIdx);
		const finalInvested = cumulativeInvested[cumulativeInvested.length - 1];
		const portfolioProfit = portfolioFinalValue.minus(finalInvested);

		const benchmarks = comparison.benchmarks.map((bench, index) => {
			const color = getPerformanceSeriesColor(bench.id, index);
			if (!bench.hasData || bench.levels.length === 0) {
				return {
					...bench,
					color,
					returns: [] as Decimal[],
					finalReturn: null as Decimal | null,
					shadowValues: [] as Decimal[],
					shadowFinalValue: null as Decimal | null,
					shadowProfit: null as Decimal | null,
					portfolioVsBenchDiff: null as Decimal | null
				};
			}

			const returns = rebaseToPeriodReturns(bench.levels, startIdx);
			const rawShadow = taxBasis === 'NET' ? bench.shadowNetValues : bench.shadowGrossValues;
			const shadowValues = rawShadow.slice(startIdx);
			const shadowFinalValue = shadowValues[shadowValues.length - 1];
			const shadowProfit = taxBasis === 'NET' ? bench.shadowNetProfit : bench.shadowGrossProfit;

			return {
				...bench,
				color,
				returns,
				finalReturn: returns[returns.length - 1],
				shadowValues,
				shadowFinalValue,
				shadowProfit,
				portfolioVsBenchDiff: shadowProfit !== null ? portfolioProfit.minus(shadowProfit) : null
			};
		});

		const cdiBench = benchmarks.find((b) => b.id === 'CDI') ?? null;

		return {
			dates,
			labels: dates.map((dt) => formatAxisDate(dt, longSpan)),
			portfolioReturns,
			portfolioFinalReturn,
			portfolioValues,
			portfolioFinalValue,
			cumulativeInvested,
			finalInvested,
			portfolioProfit,
			benchmarks,
			cdiReturns: cdiBench?.hasData ? cdiBench.returns : null
		};
	});

	const enabledBenchmarks = $derived(
		windowed?.benchmarks.filter((b) => b.hasData && enabledIds.includes(b.id)) ?? []
	);

	const chartData = $derived.by<ChartData<'line'>>(() => {
		const w = windowed;
		if (!w) return { labels: [], datasets: [] };

		if (chartMode === 'RETURN') {
			const datasets: Array<ChartDataset<'line', number[]>> = [
				{
					label: 'Sua carteira',
					data: w.portfolioReturns.map((v) => v.times(HUNDRED).toDecimalPlaces(2).toNumber()),
					borderColor: getPerformanceSeriesColor('PORTFOLIO'),
					backgroundColor: 'rgba(29, 78, 216, 0.06)',
					borderWidth: 2.5,
					fill: true,
					tension: 0.12,
					pointRadius: 0,
					pointHoverRadius: 4
				}
			];

			for (const bench of w.benchmarks) {
				if (!bench.hasData) continue;
				datasets.push({
					label: bench.label,
					data: bench.returns.map((v) => v.times(HUNDRED).toDecimalPlaces(2).toNumber()),
					borderColor: bench.color,
					borderWidth: 1.8,
					borderDash: BENCHMARK_DASHES[bench.id] ?? [],
					fill: false,
					tension: 0.12,
					pointRadius: 0,
					pointHoverRadius: 3,
					hidden: !enabledIds.includes(bench.id)
				});
			}

			return { labels: w.labels, datasets };
		}

		const datasets: Array<ChartDataset<'line', number[]>> = [
			{
				label: 'Sua carteira',
				data: w.portfolioValues.map((v) => v.toDecimalPlaces(2).toNumber()),
				borderColor: getPerformanceSeriesColor('PORTFOLIO'),
				backgroundColor: 'rgba(29, 78, 216, 0.06)',
				borderWidth: 2.5,
				fill: true,
				tension: 0.12,
				pointRadius: 0,
				pointHoverRadius: 4
			},
			{
				label: 'Total aportado',
				data: w.cumulativeInvested.map((v) => v.toDecimalPlaces(2).toNumber()),
				borderColor: getPerformanceSeriesColor('TOTAL_INVESTED'),
				borderWidth: 1.5,
				borderDash: TOTAL_INVESTED_DASH,
				fill: false,
				tension: 0,
				pointRadius: 0,
				pointHoverRadius: 3,
				hidden: !showTotalInvested
			}
		];

		for (const bench of w.benchmarks) {
			if (!bench.hasData) continue;
			datasets.push({
				label: bench.label,
				data: bench.shadowValues.map((v) => v.toDecimalPlaces(2).toNumber()),
				borderColor: bench.color,
				borderWidth: 1.8,
				borderDash: BENCHMARK_DASHES[bench.id] ?? [],
				fill: false,
				tension: 0.12,
				pointRadius: 0,
				pointHoverRadius: 3,
				hidden: !enabledIds.includes(bench.id)
			});
		}

		return { labels: w.labels, datasets };
	});

	const chartOptions = $derived.by<ChartOptions<'line'>>(() => {
		const w = windowed;
		if (!w) return {};

		if (chartMode === 'WEALTH') {
			return buildPerformanceChartOptions({ dates: w.dates, unit: 'BRL' });
		}

		return buildPerformanceChartOptions({
			dates: w.dates,
			unit: 'PERCENT',
			afterBody: (idx) => {
				if (!w.cdiReturns) return [];
				const cdiAtIdx = w.cdiReturns[idx];
				if (!cdiAtIdx.gt('0.0001')) return [];
				return [` % do CDI: ${formatPercent(w.portfolioReturns[idx].div(cdiAtIdx), 2)}`];
			}
		});
	});

	/**
	 * Switch between `WEALTH` (R$ Shadow Portfolio) and `RETURN` (% TWR).
	 */
	function handleChartModeChange(next: ChartMode): void {
		chartMode = next;
	}

	/**
	 * Switch between `CURVE` and `MARKET` asset valuation bases.
	 */
	function handleValuationModeChange(next: ValuationMode): void {
		valuationMode = next;
	}

	/**
	 * Switch between `GROSS` and `NET` tax bases.
	 */
	function handleTaxBasisChange(next: TaxBasis): void {
		taxBasis = next;
	}

	/**
	 * Update active chart timeframe window.
	 */
	function handleTimeframeChange(next: Timeframe): void {
		timeframe = next;
	}

	/**
	 * Toggle a benchmark's visibility while pruning deleted IDs and preserving catalog order.
	 */
	async function toggleBenchmark(id: AvailableBenchmarkId): Promise<void> {
		if (!comparison) return;
		const isEnabled = enabledIds.includes(id);
		const nextIds = comparison.benchmarks
			.filter((bench) => (bench.id === id ? !isEnabled : enabledIds.includes(bench.id)))
			.map((bench) => bench.id);
		enabledIds = nextIds;
		await onEnabledBenchmarksChange(nextIds);
	}

	/**
	 * Select the R$ portfolio wealth array for the chosen valuation basis and tax regime.
	 */
	function selectWealthValues(
		series: PortfolioComparisonSeries,
		mode: ValuationMode,
		basis: TaxBasis
	): Decimal[] {
		if (mode === 'MARKET') {
			return basis === 'NET' ? series.marketNetValues : series.marketGrossValues;
		}
		return basis === 'NET' ? series.curveNetValues : series.curveGrossValues;
	}
</script>

<section class="card chart-card">
	<div class="chart-card__head">
		<div class="chart-card__title">
			<h2>Comparação de Desempenho</h2>
			<HelpTooltip>
				<strong>Patrimônio (R$):</strong> simula quanto você teria hoje se cada aporte e resgate
				real dos ativos selecionados tivesse sido aplicado no índice escolhido ("E se...").
				<br /><br />
				<strong>Rentabilidade (%):</strong> retorno acumulado ponderado pelo tempo (TWR / Cota),
				útil para comparar a eficiência independente do tamanho ou momento dos aportes.
				<br /><br />
				No modo <strong>Líquido</strong>, a carteira deduz o IR estimado e eventuais resgates
				líquidos; as simulações de benchmarks são apresentadas antes de impostos.
			</HelpTooltip>
		</div>

		<div class="chart-card__controls">
			<SegmentedControl
				options={CHART_MODE_OPTIONS}
				value={chartMode}
				onChange={handleChartModeChange}
			/>
			<SegmentedControl
				options={VALUATION_MODE_OPTIONS}
				value={valuationMode}
				onChange={handleValuationModeChange}
			/>
			<SegmentedControl
				options={TAX_BASIS_OPTIONS}
				value={taxBasis}
				onChange={handleTaxBasisChange}
			/>
			<TimeframeSelector value={timeframe} onChange={handleTimeframeChange} />
		</div>
	</div>

	{#if isEmpty}
		<p class="muted chart-card__empty">
			Necessário ao menos 2 dias de histórico de lançamentos nos ativos selecionados até {isoToBrDate(
				asOfDate
			)} para exibir a comparação.
		</p>
	{:else if isMissingMarket}
		<p class="muted chart-card__empty">
			Nenhuma marcação a mercado registrada nos ativos selecionados até {isoToBrDate(asOfDate)}.
		</p>
	{:else if windowed}
		<div class="chart-card__legend-row">
			<div class="chart-card__legend-strip">
				<div class="legend-chip legend-chip--static">
					<svg class="dot" viewBox="0 0 10 10" width="9" height="9">
						<circle cx="5" cy="5" r="5" fill={getPerformanceSeriesColor('PORTFOLIO')} />
					</svg>
					<span class="legend-chip__label">Sua carteira</span>
					<strong class="num">
						{#if chartMode === 'WEALTH'}
							<Money value={windowed.portfolioFinalValue} />
						{:else}
							<Percent value={windowed.portfolioFinalReturn} signed />
						{/if}
					</strong>
				</div>

				{#if chartMode === 'WEALTH'}
					<button
						type="button"
						class="legend-chip"
						class:legend-chip--active={showTotalInvested}
						onclick={() => (showTotalInvested = !showTotalInvested)}
					>
						<svg class="dot" viewBox="0 0 10 10" width="9" height="9">
							<circle cx="5" cy="5" r="5" fill={getPerformanceSeriesColor('TOTAL_INVESTED')} />
						</svg>
						<span class="legend-chip__label">Total aportado</span>
						<strong class="num"><Money value={windowed.finalInvested} /></strong>
					</button>
				{/if}

				<PopoverMenu align="left" active={enabledBenchmarks.length > 0}>
					{#snippet trigger()}
						<span>Benchmarks</span>
						<span class="popover-count num">
							{enabledBenchmarks.length}/{windowed.benchmarks.length}
						</span>
					{/snippet}

					<div class="popover-list">
						{#each windowed.benchmarks as bench (bench.id)}
							<label class="popover-item" class:popover-item--disabled={!bench.hasData}>
								<input
									type="checkbox"
									checked={bench.hasData && enabledIds.includes(bench.id)}
									disabled={!bench.hasData}
									onchange={async () => toggleBenchmark(bench.id)}
								/>
								<svg class="dot" viewBox="0 0 10 10" width="9" height="9">
									<circle cx="5" cy="5" r="5" fill={bench.color} />
								</svg>
								<span class="picker-label">{bench.label}</span>
								{#if !bench.hasData}
									<span class="muted picker-hint">Sem dados</span>
								{/if}
							</label>
						{/each}
					</div>
				</PopoverMenu>
			</div>
		</div>

		<div class="chart-card__canvas">
			<ChartCanvas type="line" data={chartData} options={chartOptions} />
		</div>

		<BenchmarkFootnotes benchmarks={enabledBenchmarks} showNetNote={taxBasis === 'NET'} />

		<div class="table-wrap comparison-table-wrap">
			<table class="table">
				<thead>
					<tr>
						<th>Série</th>
						<th class="num-right">Patrimônio final</th>
						<th class="num-right">Resultado (R$)</th>
						<th class="num-right">Carteira vs. Índice</th>
						<th class="num-right">Rentabilidade ({activeTimeframeLabel})</th>
					</tr>
				</thead>
				<tbody>
					<tr class="summary-portfolio-row">
						<td>
							<div class="series-cell">
								<svg class="dot" viewBox="0 0 10 10" width="9" height="9">
									<circle cx="5" cy="5" r="5" fill={getPerformanceSeriesColor('PORTFOLIO')} />
								</svg>
								<strong>Sua carteira</strong>
							</div>
						</td>
						<td class="num num-right">
							<strong><Money value={windowed.portfolioFinalValue} /></strong>
						</td>
						<td class="num num-right"><Money value={windowed.portfolioProfit} signed /></td>
						<td class="num num-right muted">—</td>
						<td class="num num-right"><Percent value={windowed.portfolioFinalReturn} signed /></td>
					</tr>

					{#each enabledBenchmarks as bench (bench.id)}
						<tr>
							<td>
								<div class="series-cell">
									<svg class="dot" viewBox="0 0 10 10" width="9" height="9">
										<circle cx="5" cy="5" r="5" fill={bench.color} />
									</svg>
									<span>{bench.label}</span>
									{#if bench.isEstimated}
										<span class="estimated-mark" title="Inclui estimativa ou cobertura parcial">
											~
										</span>
									{/if}
								</div>
							</td>
							<td class="num num-right"><Money value={bench.shadowFinalValue} /></td>
							<td class="num num-right"><Money value={bench.shadowProfit} signed /></td>
							<td class="num num-right"><Money value={bench.portfolioVsBenchDiff} signed /></td>
							<td class="num num-right"><Percent value={bench.finalReturn} signed /></td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	{/if}
</section>

<style>
	.picker-label {
		font-weight: 500;
	}

	.picker-hint {
		margin-left: auto;
		font-size: 0.76rem;
	}

	.popover-item--disabled {
		opacity: 0.55;
		cursor: not-allowed;
	}

	.comparison-table-wrap {
		margin-top: 0.25rem;
		border-top: 1px solid var(--border);
		padding-top: 0.5rem;
	}

	.summary-portfolio-row {
		background: var(--surface-muted);
	}

	.series-cell {
		display: inline-flex;
		align-items: center;
		gap: 0.45rem;
	}
</style>
