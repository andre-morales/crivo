<script lang="ts">
	import type { ChartConfiguration, ChartDataset, TooltipItem } from 'chart.js';
	import type Decimal from 'decimal.js';
	import ChartCanvas from '#lib/components/ChartCanvas.svelte';
	import HelpTooltip from '#lib/components/HelpTooltip.svelte';
	import Percent from '#lib/components/Percent.svelte';
	import type { AvailableBenchmarkId } from '#lib/finance/benchmarks';
	import { d, formatPercent, HUNDRED, ONE } from '#lib/finance/decimal';
	import type { PortfolioPerformanceSeries } from '#lib/finance/performance';
	import { getPerformanceSeriesColor } from '#lib/utils/chart';
	import {
		addMonths,
		calendarDaysBetween,
		formatIsoDate,
		isoToBrDate,
		parseIsoDate
	} from '#lib/utils/date';

	type Timeframe = '1M' | '3M' | '6M' | 'YTD' | '1A' | 'ALL';
	type TaxBasis = 'GROSS' | 'NET';

	interface Props {
		performance: PortfolioPerformanceSeries | null;
		valuationMode: 'CURVE' | 'MARKET';
		asOfDate: string;
	}

	const TIMEFRAME_OPTIONS: ReadonlyArray<{ id: Timeframe; label: string }> = [
		{ id: '1M', label: '1M' },
		{ id: '3M', label: '3M' },
		{ id: '6M', label: '6M' },
		{ id: 'YTD', label: 'YTD' },
		{ id: '1A', label: '1A' },
		{ id: 'ALL', label: 'Tudo' }
	];

	const BENCHMARK_DASHES: Record<AvailableBenchmarkId, number[]> = {
		CDI: [],
		IPCA: [4, 3],
		SELIC: [6, 4],
		IBOV: [],
		IFIX: [],
		IVVB11: []
	};

	const { performance, valuationMode, asOfDate }: Props = $props();

	let taxBasis = $state<TaxBasis>('GROSS');
	let timeframe = $state<Timeframe>('ALL');
	const enabledBenchmarks = $state<Record<AvailableBenchmarkId, boolean>>({
		CDI: true,
		IPCA: true,
		SELIC: false,
		IBOV: false,
		IFIX: false,
		IVVB11: false
	});

	const TIMEFRAME_MONTHS: Partial<Record<Timeframe, number>> = {
		'1M': 1,
		'3M': 3,
		'6M': 6,
		'1A': 12
	};

	/**
	 * Resolve the inclusive start index in `dates` for the selected timeframe.
	 */
	function resolveWindowStartIndex(dates: readonly string[], tf: Timeframe): number {
		if (tf === 'ALL' || dates.length <= 2) return 0;

		const endIso = dates[dates.length - 1];
		const { year, month, day } = parseIsoDate(endIso);
		let targetIso: string;

		if (tf === 'YTD') {
			targetIso = formatIsoDate(year, 1, 1);
		} else {
			const monthsBack = TIMEFRAME_MONTHS[tf] ?? 12;
			const shifted = addMonths(year, month, -monthsBack);
			const lastDay = new Date(Date.UTC(shifted.year, shifted.month, 0)).getUTCDate();
			targetIso = formatIsoDate(shifted.year, shifted.month, Math.min(day, lastDay));
		}

		const idx = dates.findIndex((dt) => dt >= targetIso);
		if (idx <= 0) return 0;
		return Math.min(idx, dates.length - 2);
	}

	/**
	 * Rebase a wealth-index slice `[startIdx..end]` to period cumulative returns starting at 0.
	 */
	function rebaseToPeriodReturns(levels: readonly Decimal[], startIdx: number): Decimal[] {
		const base = levels[startIdx];
		return levels.slice(startIdx).map((lvl) => lvl.div(base).minus(ONE));
	}

	/**
	 * Format an ISO date compactly for the X-axis depending on window span.
	 */
	function formatAxisDate(iso: string, longSpan: boolean): string {
		const { year, month, day } = parseIsoDate(iso);
		if (longSpan) {
			return `${String(month).padStart(2, '0')}/${String(year).slice(-2)}`;
		}
		return `${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}`;
	}

	/**
	 * Format an ISO YYYY-MM-01 date as MM/YYYY for benchmark freshness footnotes.
	 */
	function formatMonthYear(iso: string): string {
		const { year, month } = parseIsoDate(iso);
		return `${String(month).padStart(2, '0')}/${year}`;
	}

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

		let rawLevels: Decimal[];
		if (valuationMode === 'MARKET') {
			rawLevels = taxBasis === 'NET' ? performance.marketNetLevels : performance.marketGrossLevels;
		} else {
			rawLevels = taxBasis === 'NET' ? performance.curveNetLevels : performance.curveGrossLevels;
		}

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

	const ipcaBench = $derived(
		windowed?.benchmarks.find((b) => b.id === 'IPCA' && enabledBenchmarks.IPCA) ?? null
	);

	const chartAriaLabel = $derived.by(() => {
		if (!windowed) return 'Gráfico de rentabilidade comparada aos benchmarks';
		return `Rentabilidade da carteira no período: ${formatPercent(windowed.portfolioFinal, 2)}`;
	});

	const config = $derived.by<ChartConfiguration<'line'>>(() => {
		const w = windowed;
		if (!w) {
			return { type: 'line', data: { labels: [], datasets: [] } };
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
			if (!bench.hasData || !enabledBenchmarks[bench.id]) continue;
			datasets.push({
				label: bench.label,
				data: bench.returns.map((v) => v.times(HUNDRED).toDecimalPlaces(2).toNumber()),
				borderColor: getPerformanceSeriesColor(bench.id),
				borderWidth: 1.8,
				borderDash: BENCHMARK_DASHES[bench.id],
				fill: false,
				tension: 0.12,
				pointRadius: 0,
				pointHoverRadius: 3
			});
		}

		return {
			type: 'line',
			data: {
				labels: w.labels,
				datasets
			},
			options: {
				responsive: true,
				maintainAspectRatio: false,
				animation: {
					duration: 220
				},
				interaction: {
					mode: 'index',
					intersect: false
				},
				plugins: {
					legend: {
						display: false
					},
					tooltip: {
						padding: 10,
						cornerRadius: 6,
						callbacks: {
							title: (items: Array<TooltipItem<'line'>>) => {
								if (items.length === 0) return '';
								return isoToBrDate(w.dates[items[0].dataIndex]);
							},
							label: (ctx: TooltipItem<'line'>) => {
								const rawPct = ctx.parsed.y ?? 0;
								const sign = rawPct > 0 ? '+' : '';
								return ` ${ctx.dataset.label ?? ''}: ${sign}${formatPercent(d(rawPct).div(HUNDRED), 2)}`;
							},
							afterBody: (items: Array<TooltipItem<'line'>>) => {
								if (items.length === 0 || !w.cdiReturns) return [];
								const idx = items[0].dataIndex;
								const cdiAtIdx = w.cdiReturns[idx];
								if (!cdiAtIdx.gt('0.0001')) return [];
								const portAtIdx = w.portfolioReturns[idx];
								const ratio = portAtIdx.div(cdiAtIdx);
								return [` % do CDI: ${formatPercent(ratio, 2)}`];
							}
						}
					}
				},
				scales: {
					x: {
						grid: {
							display: false
						},
						ticks: {
							maxRotation: 0,
							autoSkip: true,
							maxTicksLimit: 8,
							color: '#64748b',
							font: {
								size: 11
							}
						}
					},
					y: {
						grid: {
							color: '#e2e8f0'
						},
						ticks: {
							color: '#64748b',
							font: {
								size: 11
							},
							callback: (value: string | number) => {
								const num = typeof value === 'number' ? value : Number(value);
								const prefix = num > 0 ? '+' : '';
								return `${prefix}${num.toFixed(1).replace('.', ',')}%`;
							}
						}
					}
				}
			}
		};
	});

	/**
	 * Toggle visibility of a benchmark line in the chart.
	 */
	function toggleBenchmark(id: AvailableBenchmarkId): void {
		enabledBenchmarks[id] = !enabledBenchmarks[id];
	}
</script>

<section class="card perf-card">
	<div class="perf-head">
		<div class="perf-title">
			<h2>Rentabilidade vs. Benchmarks</h2>
			<HelpTooltip label="Como é calculada a rentabilidade comparada">
				Retorno acumulado ponderado pelo tempo (<strong>TWR / Cota da Carteira</strong>), incluindo
				proventos, cupons e amortizações. Aportes e resgates ajustam a cota sem distorcer o
				percentual.
				<br /><br />
				No modo <strong>Líquido</strong>, títulos com IR regressivo podem apresentar pequenos
				degraus positivos nos dias 181, 361 e 721 pela redução automática da alíquota de IR.
			</HelpTooltip>
		</div>

		<div class="perf-controls">
			<div class="seg-toggle" role="group" aria-label="Base tributária do gráfico">
				<button
					type="button"
					class="seg-toggle__btn"
					class:seg-toggle__btn--active={taxBasis === 'GROSS'}
					aria-pressed={taxBasis === 'GROSS'}
					onclick={() => (taxBasis = 'GROSS')}
				>
					Bruto
				</button>
				<button
					type="button"
					class="seg-toggle__btn"
					class:seg-toggle__btn--active={taxBasis === 'NET'}
					aria-pressed={taxBasis === 'NET'}
					onclick={() => (taxBasis = 'NET')}
				>
					Líquido
				</button>
			</div>

			<div class="tf-pills" role="group" aria-label="Janela de tempo">
				{#each TIMEFRAME_OPTIONS as opt (opt.id)}
					<button
						type="button"
						class="tf-pill"
						class:tf-pill--active={timeframe === opt.id}
						aria-pressed={timeframe === opt.id}
						onclick={() => (timeframe = opt.id)}
					>
						{opt.label}
					</button>
				{/each}
			</div>
		</div>
	</div>

	{#if isEmpty}
		<p class="muted empty">
			Necessário ao menos 2 dias de histórico de lançamentos até {isoToBrDate(asOfDate)} para exibir a
			evolução.
		</p>
	{:else if isMissingMarket}
		<p class="muted empty">
			Nenhuma marcação a mercado registrada até {isoToBrDate(asOfDate)}.
		</p>
	{:else if windowed}
		<div class="legend-row">
			<div class="legend-strip">
				<div class="legend-chip legend-chip--static">
					<span class="dot dot--PORTFOLIO" aria-hidden="true"></span>
					<span class="legend-chip__label">Carteira</span>
					<strong class="num"><Percent value={windowed.portfolioFinal} signed /></strong>
				</div>

				{#each windowed.benchmarks as bench (bench.id)}
					<button
						type="button"
						class="legend-chip"
						class:legend-chip--active={bench.hasData && enabledBenchmarks[bench.id]}
						class:legend-chip--disabled={!bench.hasData}
						disabled={!bench.hasData}
						aria-pressed={bench.hasData && enabledBenchmarks[bench.id]}
						title={bench.hasData ? undefined : 'Sem dados em cache — sincronize em Configurações'}
						onclick={() => {
							toggleBenchmark(bench.id);
						}}
					>
						<span class="dot dot--{bench.id}" aria-hidden="true"></span>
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

		<div class="perf-chart-wrap">
			<ChartCanvas {config} ariaLabel={chartAriaLabel} />
		</div>

		{#if ipcaBench?.isEstimated}
			<p class="perf-footnote muted">
				<span class="estimated-mark">~</span>
				{ipcaBench.dataAvailableUntil
					? `IPCA oficial até ${formatMonthYear(ipcaBench.dataAvailableUntil)}; período seguinte extrapolado pela premissa em `
					: 'IPCA extrapolado pela premissa em '}
				<a href="/settings" class="inline-link">Configurações</a>.
			</p>
		{/if}
	{/if}
</section>

<style>
	.perf-card {
		display: flex;
		flex-direction: column;
		gap: 0.85rem;
		margin-bottom: 1.25rem;
	}

	.perf-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.75rem 1rem;
		flex-wrap: wrap;
	}

	.perf-title {
		display: flex;
		align-items: center;
		gap: 0.45rem;
	}

	.perf-title h2 {
		margin: 0;
		font-size: 1.1rem;
	}

	.perf-controls {
		display: flex;
		align-items: center;
		gap: 0.65rem;
		flex-wrap: wrap;
	}

	.seg-toggle {
		display: inline-flex;
		padding: 0.18rem;
		border-radius: 7px;
		border: 1px solid var(--border);
		background: var(--surface-muted);
		gap: 0.18rem;
	}

	.seg-toggle__btn {
		padding: 0.25rem 0.65rem;
		border: none;
		border-radius: 5px;
		background: transparent;
		color: var(--text-muted);
		font-size: 0.8rem;
		font-weight: 600;
		cursor: pointer;
		transition:
			background-color 0.12s ease,
			color 0.12s ease;
	}

	.seg-toggle__btn:hover {
		color: var(--text);
	}

	.seg-toggle__btn--active {
		background: var(--surface);
		color: var(--accent);
		box-shadow: 0 1px 2px rgba(15, 23, 42, 0.08);
	}

	.tf-pills {
		display: inline-flex;
		gap: 0.25rem;
		flex-wrap: wrap;
	}

	.tf-pill {
		padding: 0.25rem 0.55rem;
		border-radius: 6px;
		border: 1px solid var(--border);
		background: var(--surface);
		color: var(--text-muted);
		font-size: 0.78rem;
		font-weight: 600;
		cursor: pointer;
		transition:
			background-color 0.12s ease,
			border-color 0.12s ease,
			color 0.12s ease;
	}

	.tf-pill:hover {
		border-color: var(--accent);
		color: var(--text);
	}

	.tf-pill--active {
		background: var(--accent-soft);
		border-color: var(--accent);
		color: var(--accent);
	}

	.legend-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem 1rem;
		flex-wrap: wrap;
	}

	.legend-strip {
		display: flex;
		flex-wrap: wrap;
		gap: 0.45rem;
		align-items: center;
	}

	.cdi-ratio {
		margin-left: auto;
		font-size: 0.8rem;
	}

	.legend-chip {
		display: inline-flex;
		align-items: center;
		gap: 0.4rem;
		padding: 0.3rem 0.65rem;
		border-radius: 999px;
		border: 1px solid var(--border);
		background: var(--surface);
		color: var(--text-muted);
		font-size: 0.82rem;
		cursor: pointer;
		opacity: 0.62;
		transition:
			opacity 0.12s ease,
			border-color 0.12s ease,
			background-color 0.12s ease;
	}

	.legend-chip:hover {
		opacity: 0.9;
		border-color: var(--accent);
	}

	.legend-chip--active,
	.legend-chip--static {
		opacity: 1;
		color: var(--text);
		background: var(--surface-muted);
	}

	.legend-chip--static {
		cursor: default;
	}

	.legend-chip--disabled {
		opacity: 0.42;
		cursor: not-allowed;
		border-style: dashed;
	}

	.legend-chip--disabled:hover {
		opacity: 0.42;
		border-color: var(--border);
	}

	.legend-chip__label {
		font-weight: 600;
	}

	.dot {
		width: 9px;
		height: 9px;
		border-radius: 999px;
		flex-shrink: 0;
	}

	.dot--PORTFOLIO {
		background-color: #1d4ed8;
	}

	.dot--CDI {
		background-color: #0d9488;
	}

	.dot--IPCA {
		background-color: #d97706;
	}

	.dot--SELIC {
		background-color: #0284c7;
	}

	.dot--IBOV {
		background-color: #7c3aed;
	}

	.dot--IFIX {
		background-color: #db2777;
	}

	.dot--IVVB11 {
		background-color: #475569;
	}

	.perf-chart-wrap {
		position: relative;
		width: 100%;
		height: 280px;
	}

	.perf-footnote {
		margin: 0;
		font-size: 0.8rem;
	}

	.estimated-mark {
		color: var(--warning);
		font-weight: 700;
	}

	.inline-link {
		color: var(--accent);
		text-decoration: underline;
		font-weight: 600;
	}

	.empty {
		margin: 0;
		font-size: 0.88rem;
	}
</style>
