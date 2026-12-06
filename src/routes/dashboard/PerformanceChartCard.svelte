<script lang="ts">
	import type { ChartData, ChartDataset, ChartOptions } from 'chart.js';
	import type Decimal from 'decimal.js';
	import BenchmarkFootnotes from '#lib/components/charts/BenchmarkFootnotes.svelte';
	import TimeframeSelector from '#lib/components/charts/TimeframeSelector.svelte';
	import Percent from '#lib/components/format/Percent.svelte';
	import ChartCanvas from '#lib/components/ui/ChartCanvas.svelte';
	import HelpTooltip from '#lib/components/ui/HelpTooltip.svelte';
	import SegmentedControl from '#lib/components/ui/SegmentedControl.svelte';
	import type { AvailableBenchmarkId } from '#lib/finance/benchmarks';
	import { formatPercent, HUNDRED } from '#lib/finance/decimal';
	import type { PortfolioPerformanceSeries } from '#lib/finance/portfolio/types';
	import { getPerformanceSeriesColor } from '#lib/utils/chart';
	import { calendarDaysBetween, type IsoDate, isoToBrDate } from '#lib/utils/date';
	import {
		BENCHMARK_DASHES,
		buildPerformanceChartOptions,
		formatAxisDate,
		rebaseToPeriodReturns,
		resolveWindowStartIndex,
		selectValuationTrack,
		TAX_BASIS_OPTIONS,
		type TaxBasis,
		type Timeframe,
		type ValuationMode
	} from '#lib/utils/performance-chart';

	interface Props {
		performance: PortfolioPerformanceSeries | null;
		valuationMode: ValuationMode;
		asOfDate: IsoDate;
	}

	const { performance, valuationMode, asOfDate }: Props = $props();

	let taxBasis = $state<TaxBasis>('GROSS');
	let timeframe = $state<Timeframe>('ALL');
	const enabledBenchmarks = $state<Partial<Record<AvailableBenchmarkId, boolean>>>({
		CDI: true,
		IPCA: true
	});

	const isEmpty = $derived(!performance || performance.dates.length < 2);
	const isMissingMarket = $derived(
		valuationMode === 'MARKET' && Boolean(performance) && !performance!.hasMarketData
	);

	const windowed = $derived.by(() => {
		if (!performance || performance.dates.length < 2) return null;

		const startIdx = resolveWindowStartIndex(performance.dates, timeframe);
		const dates = performance.dates.slice(startIdx);
		const spanDays = calendarDaysBetween(dates[0], dates[dates.length - 1]);
		const longSpan = spanDays > 365;

		const rawLevels = selectValuationTrack(performance.levels, valuationMode, taxBasis);
		const portfolioReturns = rebaseToPeriodReturns(rawLevels, startIdx);
		const benchmarks = performance.benchmarks.map((bench) => {
			if (!bench.hasData || bench.levels.length === 0) {
				return {
					...bench,
					returns: [] as Decimal[],
					finalReturn: null as Decimal | null
				};
			}
			const returns = rebaseToPeriodReturns(bench.levels, startIdx);
			return {
				...bench,
				returns,
				finalReturn: returns[returns.length - 1]
			};
		});

		const cdiBench = benchmarks.find((b) => b.id === 'CDI') ?? null;
		const portfolioFinal = portfolioReturns[portfolioReturns.length - 1];
		const pctOfCdi = cdiBench?.finalReturn?.gt('0.0001')
			? portfolioFinal.div(cdiBench.finalReturn)
			: null;

		return {
			dates,
			labels: dates.map((dt) => formatAxisDate(dt, longSpan)),
			portfolioReturns,
			portfolioFinal,
			benchmarks,
			cdiReturns: cdiBench?.hasData ? cdiBench.returns : null,
			pctOfCdi
		};
	});

	const activeBenchmarks = $derived(
		windowed?.benchmarks.filter((b) => b.hasData && Boolean(enabledBenchmarks[b.id])) ?? []
	);

	const chartData = $derived.by<ChartData<'line'>>(() => {
		const w = windowed;
		if (!w) {
			return { labels: [], datasets: [] };
		}

		const datasets: Array<ChartDataset<'line', number[]>> = [
			{
				label: 'Carteira',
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
				borderColor: getPerformanceSeriesColor(bench.id),
				borderWidth: 1.8,
				borderDash: BENCHMARK_DASHES[bench.id] ?? [],
				fill: false,
				tension: 0.12,
				pointRadius: 0,
				pointHoverRadius: 3,
				hidden: !enabledBenchmarks[bench.id]
			});
		}

		return {
			labels: w.labels,
			datasets
		};
	});

	const chartOptions = $derived.by<ChartOptions<'line'>>(() => {
		const w = windowed;
		if (!w) return {};

		return buildPerformanceChartOptions({
			dates: w.dates,
			unit: 'PERCENT',
			afterBody: (idx) => {
				if (!w.cdiReturns) return [];
				const cdiAtIdx = w.cdiReturns[idx];
				if (!cdiAtIdx.gt('0.0001')) return [];
				const portAtIdx = w.portfolioReturns[idx];
				return [` % do CDI: ${formatPercent(portAtIdx.div(cdiAtIdx), 2)}`];
			}
		});
	});

	/**
	 * Update tax basis (`GROSS` or `NET`).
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
	 * Toggle visibility of a benchmark line in the chart.
	 */
	function toggleBenchmark(id: AvailableBenchmarkId): void {
		enabledBenchmarks[id] = !enabledBenchmarks[id];
	}
</script>

<section class="card chart-card">
	<div class="chart-card__head">
		<div class="chart-card__title">
			<h2>Rentabilidade vs. Benchmarks</h2>
			<HelpTooltip>
				Retorno acumulado ponderado pelo tempo (<strong>TWR / Cota da Carteira</strong>), incluindo
				proventos, cupons e amortizações. Aportes e resgates ajustam a cota sem distorcer o
				percentual.
				<br /><br />
				No modo <strong>Líquido</strong>, títulos com IR regressivo podem apresentar pequenos
				degraus positivos nos dias 181, 361 e 721 pela redução automática da alíquota de IR.
			</HelpTooltip>
		</div>

		<div class="chart-card__controls">
			<SegmentedControl
				size="sm"
				options={TAX_BASIS_OPTIONS}
				value={taxBasis}
				onChange={handleTaxBasisChange}
			/>
			<TimeframeSelector size="sm" value={timeframe} onChange={handleTimeframeChange} />
		</div>
	</div>

	{#if isEmpty}
		<p class="muted chart-card__empty">
			Necessário ao menos 2 dias de histórico de lançamentos até {isoToBrDate(asOfDate)} para exibir a
			evolução.
		</p>
	{:else if isMissingMarket}
		<p class="muted chart-card__empty">
			Nenhuma marcação a mercado registrada até {isoToBrDate(asOfDate)}.
		</p>
	{:else if windowed}
		<div class="chart-card__legend-row">
			<div class="chart-card__legend-strip">
				<div class="legend-chip legend-chip--sm legend-chip--static">
					<svg class="dot" viewBox="0 0 10 10" width="9" height="9">
						<circle cx="5" cy="5" r="5" fill={getPerformanceSeriesColor('PORTFOLIO')} />
					</svg>
					<span class="legend-chip__label">Carteira</span>
					<strong class="num"><Percent value={windowed.portfolioFinal} signed /></strong>
				</div>

				{#each windowed.benchmarks as bench (bench.id)}
					<button
						type="button"
						class="legend-chip legend-chip--sm"
						class:legend-chip--active={bench.hasData && Boolean(enabledBenchmarks[bench.id])}
						class:legend-chip--disabled={!bench.hasData}
						disabled={!bench.hasData}
						title={bench.hasData ? undefined : 'Sem dados em cache — sincronize em Configurações'}
						onclick={() => {
							toggleBenchmark(bench.id);
						}}
					>
						<svg class="dot" viewBox="0 0 10 10" width="9" height="9">
							<circle cx="5" cy="5" r="5" fill={getPerformanceSeriesColor(bench.id)} />
						</svg>
						<span class="legend-chip__label">{bench.label}</span>
						{#if bench.finalReturn}
							<strong class="num"><Percent value={bench.finalReturn} signed /></strong>
							{#if bench.isEstimated}
								<span class="estimated-mark" title="Inclui estimativa para dias sem histórico">
									~
								</span>
							{/if}
						{:else}
							<span class="muted">Sem dados</span>
						{/if}
					</button>
				{/each}
			</div>

			{#if windowed.pctOfCdi}
				<span class="badge cdi-ratio num">{formatPercent(windowed.pctOfCdi, 2)} do CDI</span>
			{/if}
		</div>

		<div class="chart-card__canvas">
			<ChartCanvas type="line" data={chartData} options={chartOptions} />
		</div>

		<BenchmarkFootnotes benchmarks={activeBenchmarks} />
	{/if}
</section>

<style>
	.cdi-ratio {
		margin-left: auto;
		font-size: 0.8rem;
	}
</style>
