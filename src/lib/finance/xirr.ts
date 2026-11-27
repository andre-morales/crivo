/**
 * Annualized internal rate of return (XIRR) engine on a 365-day calendar basis.
 *
 * Maps ledger events (and optional terminal position value) into dated cash flows and
 * solves NPV(r) = 0 in exact Decimal arithmetic using damped Newton-Raphson with a
 * bracketed bisection fallback for steep or non-conventional cash-flow series.
 */
import Decimal from 'decimal.js';
import { calendarDaysBetween } from '#lib/utils/date';
import { d, type DecimalInput, dOrZero, ONE, ZERO } from './decimal';
import type { LedgerTransaction } from './ledger/core';

const DAYS_PER_YEAR = new Decimal(365);
const MIN_RATE = new Decimal('-0.999999');
const MAX_RATE = new Decimal('1000');
const NPV_TOLERANCE = new Decimal('1e-11');
const STEP_TOLERANCE = new Decimal('1e-12');
const RELAXED_NPV_TOLERANCE = new Decimal('1e-8');
const FINAL_NPV_TOLERANCE = new Decimal('1e-7');
const MIN_DERIVATIVE = new Decimal('1e-18');
const MIN_ONE_PLUS_RATE = new Decimal('1e-6');

const NEWTON_INITIAL_GUESSES = [new Decimal('0.1'), ZERO, new Decimal('-0.5'), new Decimal('0.5')];
const BISECTION_GRID = [
	'-0.9999',
	'-0.999',
	'-0.99',
	'-0.95',
	'-0.9',
	'-0.75',
	'-0.5',
	'-0.25',
	'-0.1',
	'0',
	'0.05',
	'0.1',
	'0.2',
	'0.4',
	'0.75',
	'1.5',
	'3',
	'10',
	'50',
	'200',
	'1000'
].map((v) => new Decimal(v));

export interface CashFlow {
	date: string; // YYYY-MM-DD
	amount: DecimalInput;
}

interface NormalizedFlow {
	amount: Decimal;
	years: Decimal;
}

/**
 * Compute the annualized internal rate of return (XIRR, 365-day calendar basis)
 * across exact dated cash flows (negative = outflow, positive = inflow).
 * Returns null when cash flows do not bracket a valid return (e.g. single date,
 * all outflows/inflows, or non-convergent series).
 */
export function calculateXirr(cashFlows: readonly CashFlow[]): Decimal | null {
	const prepared = prepareNormalizedFlows(cashFlows);
	if (!prepared) return null;

	for (const guess of NEWTON_INITIAL_GUESSES) {
		const root = solveWithNewton(prepared, guess);
		if (root !== null) return root;
	}

	return solveWithBisection(prepared);
}

/**
 * Compute gross and net annualized XIRR for a position as of `asOfDate`,
 * reusing `xirrGross` when `estimatedIr` is zero.
 */
export function calculateGrossAndNetXirr(
	transactions: readonly LedgerTransaction[],
	asOfDate: string,
	grossValue: Decimal,
	netValue: Decimal,
	estimatedIr: Decimal
): { xirrGross: Decimal | null; xirrNet: Decimal | null } {
	const xirrGross = calculateXirr(buildLedgerCashFlows(transactions, asOfDate, grossValue));
	const xirrNet = estimatedIr.isZero()
		? xirrGross
		: calculateXirr(buildLedgerCashFlows(transactions, asOfDate, netValue));
	return { xirrGross, xirrNet };
}

/**
 * Build chronological investor cash flows from a transaction ledger up to `asOfDate`,
 * optionally appending a positive `terminalValue` (e.g. current curve or market value)
 * on `asOfDate`.
 */
export function buildLedgerCashFlows(
	transactions: readonly LedgerTransaction[],
	asOfDate: string,
	terminalValue?: DecimalInput | null
): CashFlow[] {
	const flows: CashFlow[] = [];

	for (const tx of transactions) {
		if (tx.date > asOfDate) continue;

		const gross = d(tx.grossAmount);
		const tax = dOrZero(tx.taxAmount);
		const fee = dOrZero(tx.feeAmount);

		switch (tx.type) {
			case 'BUY':
				flows.push({ date: tx.date, amount: gross.plus(fee).negated() });
				break;
			case 'SELL':
			case 'MATURITY':
			case 'COUPON':
			case 'AMORTIZATION':
			case 'DIVIDEND':
			case 'JCP':
				flows.push({ date: tx.date, amount: gross.minus(tax).minus(fee) });
				break;
			case 'SPLIT':
			case 'COME_COTAS':
				break;
		}
	}

	if (terminalValue !== null && terminalValue !== undefined) {
		const terminal = d(terminalValue);
		if (terminal.gt(ZERO)) {
			flows.push({ date: asOfDate, amount: terminal });
		}
	}

	return flows;
}

/**
 * Aggregate cash flows by date, validate sign changes and span > 0 days,
 * and scale amounts by max(|amount|) for scale-independent solver tolerances.
 */
function prepareNormalizedFlows(cashFlows: readonly CashFlow[]): NormalizedFlow[] | null {
	const byDate = new Map<string, Decimal>();
	for (const cf of cashFlows) {
		const amount = d(cf.amount);
		if (amount.isZero()) continue;
		const existing = byDate.get(cf.date);
		byDate.set(cf.date, existing ? existing.plus(amount) : amount);
	}

	const entries = [...byDate.entries()]
		.filter(([, amount]) => !amount.isZero())
		.sort(([a], [b]) => a.localeCompare(b));

	if (entries.length < 2) return null;

	let hasPositive = false;
	let hasNegative = false;
	let maxAbs = ZERO;
	for (const [, amount] of entries) {
		if (amount.gt(ZERO)) hasPositive = true;
		if (amount.lt(ZERO)) hasNegative = true;
		const abs = amount.abs();
		if (abs.gt(maxAbs)) maxAbs = abs;
	}

	if (!hasPositive || !hasNegative || maxAbs.isZero()) return null;

	const t0 = entries[0][0];
	const tLast = entries[entries.length - 1][0];
	if (calendarDaysBetween(t0, tLast) <= 0) return null;

	return entries.map(([date, amount]) => ({
		amount: amount.div(maxAbs),
		years: new Decimal(calendarDaysBetween(t0, date)).div(DAYS_PER_YEAR)
	}));
}

/**
 * Attempt to find a root of NPV(r) = 0 using damped Newton-Raphson from `initialGuess`.
 */
function solveWithNewton(flows: readonly NormalizedFlow[], initialGuess: Decimal): Decimal | null {
	let rate = initialGuess;

	for (let iter = 0; iter < 60; iter++) {
		const { npv, derivative } = evaluateNpvAndDerivative(flows, rate);
		if (npv.abs().lte(NPV_TOLERANCE)) {
			return rate;
		}
		if (derivative.abs().lt(MIN_DERIVATIVE)) {
			return null;
		}

		let step = npv.div(derivative);
		let nextRate = rate.minus(step);

		// Dampen steps that would cross the r = -1 singularity or exceed MAX_RATE
		if (ONE.plus(nextRate).lte(MIN_ONE_PLUS_RATE)) {
			nextRate = rate.plus(MIN_RATE).div(2);
			step = rate.minus(nextRate);
		} else if (nextRate.gt(MAX_RATE)) {
			nextRate = MAX_RATE;
			step = rate.minus(nextRate);
		}

		if (step.abs().lte(STEP_TOLERANCE)) {
			const check = evaluateNpvAndDerivative(flows, nextRate);
			return check.npv.abs().lte(RELAXED_NPV_TOLERANCE) ? nextRate : null;
		}

		rate = nextRate;
	}

	const finalCheck = evaluateNpvAndDerivative(flows, rate);
	return finalCheck.npv.abs().lte(FINAL_NPV_TOLERANCE) ? rate : null;
}

/**
 * Scan a bracket grid for sign changes in NPV(r) and refine a bracketing interval
 * via bisection. When non-conventional cash flows produce multiple roots, selects
 * the bracket closest to 10% a.a.
 */
function solveWithBisection(flows: readonly NormalizedFlow[]): Decimal | null {
	const gridValues = BISECTION_GRID.map((r) => ({
		rate: r,
		npv: evaluateNpvOnly(flows, r)
	}));

	for (const point of gridValues) {
		if (point.npv.abs().lte(NPV_TOLERANCE)) {
			return point.rate;
		}
	}

	const brackets: Array<{ lo: Decimal; hi: Decimal; loNpv: Decimal }> = [];
	for (let i = 0; i < gridValues.length - 1; i++) {
		const a = gridValues[i];
		const b = gridValues[i + 1];
		if ((a.npv.gt(ZERO) && b.npv.lt(ZERO)) || (a.npv.lt(ZERO) && b.npv.gt(ZERO))) {
			brackets.push({ lo: a.rate, hi: b.rate, loNpv: a.npv });
		}
	}

	if (brackets.length === 0) return null;

	// Tie-breaker only when cash flows flip sign multiple times and produce more than 1 root:
	// prefer the bracket closest to 10% a.a. (Excel's default XIRR guess) rather than picking
	// an arbitrary extreme root from scanning left-to-right.
	const targetPreference = new Decimal('0.1');
	brackets.sort((a, b) => {
		const distA = a.lo.plus(a.hi).div(2).minus(targetPreference).abs();
		const distB = b.lo.plus(b.hi).div(2).minus(targetPreference).abs();
		return distA.comparedTo(distB);
	});

	let { lo, hi, loNpv } = brackets[0];
	for (let iter = 0; iter < 100; iter++) {
		const mid = lo.plus(hi).div(2);
		const midNpv = evaluateNpvOnly(flows, mid);
		if (midNpv.abs().lte(NPV_TOLERANCE) || hi.minus(lo).lte(STEP_TOLERANCE)) {
			return midNpv.abs().lte(FINAL_NPV_TOLERANCE) ? mid : null;
		}

		const sameSignAsLo = (loNpv.gt(ZERO) && midNpv.gt(ZERO)) || (loNpv.lt(ZERO) && midNpv.lt(ZERO));
		if (sameSignAsLo) {
			lo = mid;
			loNpv = midNpv;
		} else {
			hi = mid;
		}
	}

	const finalMid = lo.plus(hi).div(2);
	return evaluateNpvOnly(flows, finalMid).abs().lte(FINAL_NPV_TOLERANCE) ? finalMid : null;
}

/**
 * Evaluate discounted NPV(r) and its derivative f'(r) at rate `r`.
 */
function evaluateNpvAndDerivative(
	flows: readonly NormalizedFlow[],
	rate: Decimal
): { npv: Decimal; derivative: Decimal } {
	const onePlusRate = ONE.plus(rate);
	let npv = ZERO;
	let derivative = ZERO;

	for (const cf of flows) {
		if (cf.years.isZero()) {
			npv = npv.plus(cf.amount);
			continue;
		}
		const discount = onePlusRate.pow(cf.years.negated());
		npv = npv.plus(cf.amount.times(discount));
		derivative = derivative.minus(cf.years.times(cf.amount).times(discount).div(onePlusRate));
	}

	return { npv, derivative };
}

/**
 * Evaluate discounted NPV(r) at rate `r`.
 */
function evaluateNpvOnly(flows: readonly NormalizedFlow[], rate: Decimal): Decimal {
	const onePlusRate = ONE.plus(rate);
	let npv = ZERO;

	for (const cf of flows) {
		if (cf.years.isZero()) {
			npv = npv.plus(cf.amount);
			continue;
		}
		npv = npv.plus(cf.amount.times(onePlusRate.pow(cf.years.negated())));
	}

	return npv;
}
