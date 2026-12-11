/**
 * Viewport-aware auto-placement geometry for floating `<HelpTooltip>` bubbles.
 */

interface TooltipRect {
	readonly top: number;
	readonly bottom: number;
	readonly left: number;
	readonly right: number;
	readonly width: number;
	readonly height: number;
}

interface TooltipSize {
	readonly width: number;
	readonly height: number;
}

interface TooltipViewport {
	readonly width: number;
	readonly height: number;
}

interface TooltipPosition {
	readonly x: number;
	readonly y: number;
	readonly placement: 'top' | 'bottom';
}

const TOOLTIP_GAP_PX = 7;
const TOOLTIP_VIEWPORT_PADDING_PX = 8;

/**
 * Compute fixed viewport coordinates for a tooltip bubble anchored to `trigger`.
 * Prefers placing the bubble centered above the trigger, flips below when there is not
 * enough room above, and clamps both axes inside the padded viewport.
 */
export function computeTooltipPosition(
	trigger: TooltipRect,
	bubble: TooltipSize,
	viewport: TooltipViewport
): TooltipPosition {
	const spaceAbove = trigger.top - TOOLTIP_VIEWPORT_PADDING_PX;
	const spaceBelow = viewport.height - trigger.bottom - TOOLTIP_VIEWPORT_PADDING_PX;
	const neededHeight = bubble.height + TOOLTIP_GAP_PX;

	let placement: 'top' | 'bottom';
	if (spaceAbove >= neededHeight) {
		placement = 'top';
	} else if (spaceBelow >= neededHeight) {
		placement = 'bottom';
	} else {
		placement = spaceBelow > spaceAbove ? 'bottom' : 'top';
	}

	const rawY =
		placement === 'top'
			? trigger.top - TOOLTIP_GAP_PX - bubble.height
			: trigger.bottom + TOOLTIP_GAP_PX;
	const maxY = Math.max(
		TOOLTIP_VIEWPORT_PADDING_PX,
		viewport.height - TOOLTIP_VIEWPORT_PADDING_PX - bubble.height
	);
	const y = Math.round(clamp(rawY, TOOLTIP_VIEWPORT_PADDING_PX, maxY));

	const rawX = trigger.left + trigger.width / 2 - bubble.width / 2;
	const maxX = Math.max(
		TOOLTIP_VIEWPORT_PADDING_PX,
		viewport.width - TOOLTIP_VIEWPORT_PADDING_PX - bubble.width
	);
	const x = Math.round(clamp(rawX, TOOLTIP_VIEWPORT_PADDING_PX, maxX));

	return { x, y, placement };
}

/**
 * Return `true` when the trigger rect is completely outside the visible viewport.
 */
export function isTriggerOutsideViewport(trigger: TooltipRect, viewport: TooltipViewport): boolean {
	return (
		trigger.bottom < 0 ||
		trigger.top > viewport.height ||
		trigger.right < 0 ||
		trigger.left > viewport.width
	);
}

function clamp(value: number, min: number, max: number): number {
	return Math.min(Math.max(value, min), max);
}
