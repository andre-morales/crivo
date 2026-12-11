import { describe, expect, it } from 'vitest';
import { computeTooltipPosition, isTriggerOutsideViewport } from './tooltip-position';

function rect(left: number, top: number, width = 18, height = 18) {
	return { left, top, width, height, right: left + width, bottom: top + height };
}

describe('computeTooltipPosition', () => {
	const viewport = { width: 1000, height: 800 };
	const bubble = { width: 200, height: 60 };

	it('places centered above the trigger when space permits', () => {
		const trigger = rect(400, 200);
		const pos = computeTooltipPosition(trigger, bubble, viewport);

		expect(pos).toEqual({
			placement: 'top',
			x: 309,
			y: 133
		});
	});

	it('flips below the trigger when there is not enough room above', () => {
		const trigger = rect(400, 40);
		const pos = computeTooltipPosition(trigger, bubble, viewport);

		expect(pos).toEqual({
			placement: 'bottom',
			x: 309,
			y: 65
		});
	});

	it('clamps horizontally near the left and right viewport edges', () => {
		const leftPos = computeTooltipPosition(rect(12, 200), bubble, viewport);
		expect(leftPos.x).toBe(8);
		expect(leftPos.placement).toBe('top');

		const rightPos = computeTooltipPosition(rect(970, 200), bubble, viewport);
		expect(rightPos.x).toBe(792);
		expect(rightPos.placement).toBe('top');
	});

	it('picks the side with more space and clamps vertically when neither side fits fully', () => {
		const tinyViewport = { width: 320, height: 110 };
		const pos = computeTooltipPosition(rect(150, 28), bubble, tinyViewport);

		expect(pos.placement).toBe('bottom');
		expect(pos.y).toBe(42);
	});

	it('stays at viewport padding when the bubble is larger than the viewport', () => {
		const cramped = { width: 160, height: 50 };
		const pos = computeTooltipPosition(rect(80, 20), bubble, cramped);

		expect(pos.x).toBe(8);
		expect(pos.y).toBe(8);
	});
});

describe('isTriggerOutsideViewport', () => {
	const viewport = { width: 1000, height: 800 };

	it('returns false when trigger intersects the viewport', () => {
		expect(isTriggerOutsideViewport(rect(500, 400), viewport)).toBe(false);
		expect(isTriggerOutsideViewport(rect(-10, 0), viewport)).toBe(false);
	});

	it('returns true when trigger is completely outside any viewport edge', () => {
		expect(isTriggerOutsideViewport(rect(500, -30), viewport)).toBe(true);
		expect(isTriggerOutsideViewport(rect(500, 810), viewport)).toBe(true);
		expect(isTriggerOutsideViewport(rect(-30, 400), viewport)).toBe(true);
		expect(isTriggerOutsideViewport(rect(1010, 400), viewport)).toBe(true);
	});
});
