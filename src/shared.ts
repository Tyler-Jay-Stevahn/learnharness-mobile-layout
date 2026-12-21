/** Shared types, defaults, and pure Mobile/Desktop site detection logic for Mobile Layout. */

export type MobileLayoutMode = "auto" | "desktop" | "mobile";

export interface MobileLayoutSettings {
	/** "auto" follows the browser's Mobile site vs Desktop site mode; "desktop" forces off; "mobile" forces on. */
	mode: MobileLayoutMode;
	/** Viewport width threshold (px) below which auto mode activates mobile layout (default 768). */
	breakpointPx: number;
	/** Automatically collapse the slide-over sidebar drawer after tapping a chat or navigation link. */
	autoCloseSidebarOnSelect: boolean;
	/** Apply comfortable 40-44px touch target sizing on mobile controls and quiz options. */
	largerTouchTargets: boolean;
	/** Whether the learner has already dismissed the first-time sidebar discovery tip on the Graph screen. */
	firstTimeTipDismissed: boolean;
}

export const MOBILE_BREAKPOINT_MIN = 480;
export const MOBILE_BREAKPOINT_MAX = 1024;

export const DEFAULT_MOBILE_LAYOUT_SETTINGS: MobileLayoutSettings = {
	mode: "auto",
	breakpointPx: 768,
	autoCloseSidebarOnSelect: true,
	largerTouchTargets: true,
	firstTimeTipDismissed: false,
};

export interface ViewportEnv {
	innerWidth: number;
	innerHeight: number;
	userAgent: string;
	/** Chromium navigator.userAgentData?.mobile (true on Android Mobile site, false when "Desktop site" is checked). */
	userAgentDataMobile?: boolean;
}

export type DetectionReason =
	| "forced-mobile"
	| "forced-desktop"
	| "mobile-site"
	| "mobile-landscape"
	| "narrow-viewport"
	| "desktop-site";

export interface MobileDetectionResult {
	active: boolean;
	reason: DetectionReason;
	isMobileBrowser: boolean;
	viewportWidth: number;
	viewportHeight: number;
}

export function isMobileLayoutMode(value: unknown): value is MobileLayoutMode {
	return value === "auto" || value === "desktop" || value === "mobile";
}

export function clampBreakpointPx(value: unknown): number | undefined {
	if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
	const rounded = Math.round(value);
	if (rounded < MOBILE_BREAKPOINT_MIN) return MOBILE_BREAKPOINT_MIN;
	if (rounded > MOBILE_BREAKPOINT_MAX) return MOBILE_BREAKPOINT_MAX;
	return rounded;
}

export function sanitizeMobileLayoutSettings(raw: unknown): MobileLayoutSettings {
	const rec = raw && typeof raw === "object" && !Array.isArray(raw)
		? (raw as Record<string, unknown>)
		: {};
	return {
		mode: isMobileLayoutMode(rec.mode) ? rec.mode : DEFAULT_MOBILE_LAYOUT_SETTINGS.mode,
		breakpointPx: clampBreakpointPx(rec.breakpointPx) ?? DEFAULT_MOBILE_LAYOUT_SETTINGS.breakpointPx,
		autoCloseSidebarOnSelect:
			typeof rec.autoCloseSidebarOnSelect === "boolean"
				? rec.autoCloseSidebarOnSelect
				: DEFAULT_MOBILE_LAYOUT_SETTINGS.autoCloseSidebarOnSelect,
		largerTouchTargets:
			typeof rec.largerTouchTargets === "boolean"
				? rec.largerTouchTargets
				: DEFAULT_MOBILE_LAYOUT_SETTINGS.largerTouchTargets,
		firstTimeTipDismissed:
			typeof rec.firstTimeTipDismissed === "boolean"
				? rec.firstTimeTipDismissed
				: DEFAULT_MOBILE_LAYOUT_SETTINGS.firstTimeTipDismissed,
	};
}

/** Detect whether the browser is currently presenting a mobile site or desktop site. */
export function isMobileUserAgent(userAgent: string, userAgentDataMobile?: boolean): boolean {
	if (typeof userAgentDataMobile === "boolean") {
		return userAgentDataMobile;
	}
	return /Android.*Mobile|iPhone|iPod|Windows Phone|Mobile Safari|Mobile\//i.test(userAgent);
}

/**
 * Determine whether Mobile Layout should be active for the current browser viewport and mode.
 *
 * Respects Android/iOS "Desktop site" toggles automatically:
 * - Android Mobile site (portrait ~390x844 or landscape ~844x390) => active: true
 * - Android "Desktop site" checked (~980x1900, desktop UA, mobile=false) => active: false
 * - Desktop PC browser at normal width => active: false
 * - Desktop PC narrow window (<= breakpointPx) => active: true
 */
export function detectMobileLayout(
	env: ViewportEnv,
	settings: MobileLayoutSettings,
): MobileDetectionResult {
	const width = Math.max(0, Math.round(env.innerWidth));
	const height = Math.max(0, Math.round(env.innerHeight));
	const mobileBrowser = isMobileUserAgent(env.userAgent, env.userAgentDataMobile);

	if (settings.mode === "desktop") {
		return {
			active: false,
			reason: "forced-desktop",
			isMobileBrowser: mobileBrowser,
			viewportWidth: width,
			viewportHeight: height,
		};
	}
	if (settings.mode === "mobile") {
		return {
			active: true,
			reason: "forced-mobile",
			isMobileBrowser: mobileBrowser,
			viewportWidth: width,
			viewportHeight: height,
		};
	}

	if (width <= settings.breakpointPx) {
		return {
			active: true,
			reason: mobileBrowser ? "mobile-site" : "narrow-viewport",
			isMobileBrowser: mobileBrowser,
			viewportWidth: width,
			viewportHeight: height,
		};
	}

	// Phone rotated to landscape while still in Mobile site mode (e.g. 844x390).
	if (mobileBrowser && height > 0 && Math.min(width, height) <= 520) {
		return {
			active: true,
			reason: "mobile-landscape",
			isMobileBrowser: true,
			viewportWidth: width,
			viewportHeight: height,
		};
	}

	return {
		active: false,
		reason: "desktop-site",
		isMobileBrowser: mobileBrowser,
		viewportWidth: width,
		viewportHeight: height,
	};
}

export function describeDetectionReason(result: MobileDetectionResult): string {
	switch (result.reason) {
		case "forced-mobile":
			return `Forced mobile preview (${result.viewportWidth}×${result.viewportHeight}px)`;
		case "forced-desktop":
			return `Forced desktop layout (${result.viewportWidth}×${result.viewportHeight}px)`;
		case "mobile-site":
			return `Mobile site detected (${result.viewportWidth}×${result.viewportHeight}px)`;
		case "mobile-landscape":
			return `Mobile site landscape detected (${result.viewportWidth}×${result.viewportHeight}px)`;
		case "narrow-viewport":
			return `Narrow browser window (${result.viewportWidth}×${result.viewportHeight}px)`;
		case "desktop-site":
			return `Desktop site detected (${result.viewportWidth}×${result.viewportHeight}px)`;
	}
}

/**
 * Pure gesture decision for the mobile question-card drag handle.
 * - Expanded card: drag downward (>= 36px, or quick downward flick >= 16px) => minimize.
 * - Minimized card: deliberate upward drag (<= -56px, or strong upward flick <= -30px) => restore.
 * - Simple taps / light brushes never toggle state.
 */
export function evaluateDockDragDecision(
	currentlyMinimized: boolean,
	deltaY: number,
	durationMs: number,
): boolean {
	const safeMs = Math.max(1, durationMs);
	const velocity = deltaY / safeMs; // px per ms
	if (!currentlyMinimized) {
		if (deltaY >= 36) return true;
		if (deltaY >= 16 && velocity >= 0.35) return true;
		return false;
	}
	if (deltaY <= -56) return false;
	if (deltaY <= -30 && velocity <= -0.45) return false;
	return true;
}

/**
 * Pure threshold check for "keep swiping down at the bottom of the chat to bring up the question".
 * Requires the learner to ALREADY be at the bottom of the transcript (distanceFromBottom <= 12px)
 * and then pull deliberately upward (finger moving up => pullDistance >= 90px) so casual reading
 * of the last explanation never accidentally pops the question card open.
 */
export const BOTTOM_OVERSCROLL_TRIGGER_PX = 90;

export function evaluateBottomOverscrollPull(
	distanceFromBottomPx: number,
	pullDistancePx: number,
): boolean {
	if (distanceFromBottomPx > 12) return false;
	return pullDistancePx >= BOTTOM_OVERSCROLL_TRIGGER_PX;
}

export const MINIMIZED_DOCK_CLEARANCE_PX = 64;
export const MINIMIZED_DOCK_SPACER_MIN_PX = 160;

/**
 * Compute the bottom transcript spacer height while the mobile question/practice
 * dock is minimized so the final explanation and its bottom-aligned inline buttons
 * (such as Read Aloud and Side Question) can always scroll completely clear of the
 * minimized bar, optional ReadingThinkingField, and wrapping StatsBar.
 */
export function computeMinimizedDockSpacerPx(dockBlockHeightPx: number): number {
	const safeBlock = Number.isFinite(dockBlockHeightPx) && dockBlockHeightPx > 0
		? Math.ceil(dockBlockHeightPx)
		: 0;
	return Math.max(MINIMIZED_DOCK_SPACER_MIN_PX, safeBlock + MINIMIZED_DOCK_CLEARANCE_PX);
}
