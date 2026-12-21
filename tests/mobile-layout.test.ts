import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createSettingsStore } from "../src/settings-store.ts";
import {
	clampBreakpointPx,
	computeMinimizedDockSpacerPx,
	DEFAULT_MOBILE_LAYOUT_SETTINGS,
	describeDetectionReason,
	detectMobileLayout,
	evaluateBottomOverscrollPull,
	evaluateDockDragDecision,
	isMobileUserAgent,
	MINIMIZED_DOCK_CLEARANCE_PX,
	MINIMIZED_DOCK_SPACER_MIN_PX,
	sanitizeMobileLayoutSettings,
} from "../src/shared.ts";

const ANDROID_MOBILE_UA = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36";
const ANDROID_DESKTOP_SITE_UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";

test("detectMobileLayout activates on Android portrait and landscape Mobile site", () => {
	const portrait = detectMobileLayout(
		{ innerWidth: 390, innerHeight: 844, userAgent: ANDROID_MOBILE_UA, userAgentDataMobile: true },
		DEFAULT_MOBILE_LAYOUT_SETTINGS,
	);
	assert.equal(portrait.active, true);
	assert.equal(portrait.reason, "mobile-site");

	const landscape = detectMobileLayout(
		{ innerWidth: 844, innerHeight: 390, userAgent: ANDROID_MOBILE_UA, userAgentDataMobile: true },
		DEFAULT_MOBILE_LAYOUT_SETTINGS,
	);
	assert.equal(landscape.active, true);
	assert.equal(landscape.reason, "mobile-landscape");
});

test("detectMobileLayout switches off when user selects Desktop site on Android", () => {
	const desktopSite = detectMobileLayout(
		{ innerWidth: 980, innerHeight: 1920, userAgent: ANDROID_DESKTOP_SITE_UA, userAgentDataMobile: false },
		DEFAULT_MOBILE_LAYOUT_SETTINGS,
	);
	assert.equal(desktopSite.active, false);
	assert.equal(desktopSite.reason, "desktop-site");
	assert.ok(describeDetectionReason(desktopSite).includes("Desktop site"));
});

test("detectMobileLayout stays off on desktop PC and honors forced overrides", () => {
	const pc = detectMobileLayout(
		{ innerWidth: 1440, innerHeight: 900, userAgent: ANDROID_DESKTOP_SITE_UA, userAgentDataMobile: false },
		DEFAULT_MOBILE_LAYOUT_SETTINGS,
	);
	assert.equal(pc.active, false);
	assert.equal(pc.reason, "desktop-site");

	const forcedMobile = detectMobileLayout(
		{ innerWidth: 1440, innerHeight: 900, userAgent: ANDROID_DESKTOP_SITE_UA, userAgentDataMobile: false },
		{ ...DEFAULT_MOBILE_LAYOUT_SETTINGS, mode: "mobile" },
	);
	assert.equal(forcedMobile.active, true);
	assert.equal(forcedMobile.reason, "forced-mobile");

	const forcedDesktop = detectMobileLayout(
		{ innerWidth: 390, innerHeight: 844, userAgent: ANDROID_MOBILE_UA, userAgentDataMobile: true },
		{ ...DEFAULT_MOBILE_LAYOUT_SETTINGS, mode: "desktop" },
	);
	assert.equal(forcedDesktop.active, false);
	assert.equal(forcedDesktop.reason, "forced-desktop");
});

test("isMobileUserAgent falls back cleanly when userAgentData is absent (Firefox Android)", () => {
	assert.equal(isMobileUserAgent(ANDROID_MOBILE_UA), true);
	assert.equal(isMobileUserAgent(ANDROID_DESKTOP_SITE_UA), false);
	assert.equal(isMobileUserAgent(ANDROID_MOBILE_UA, false), false);
});

test("settings sanitization, clamping, and atomic persistence work cleanly", () => {
	assert.equal(clampBreakpointPx(300), 480);
	assert.equal(clampBreakpointPx(2000), 1024);
	assert.equal(clampBreakpointPx(Number.NaN), undefined);

	assert.deepEqual(
		sanitizeMobileLayoutSettings({ mode: "invalid", breakpointPx: 50, autoCloseSidebarOnSelect: "nope" }),
		{
			mode: "auto",
			breakpointPx: 480,
			autoCloseSidebarOnSelect: true,
			largerTouchTargets: true,
			firstTimeTipDismissed: false,
		},
	);

	const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "lh-ml-test-"));
	try {
		const store = createSettingsStore(tmpDir);
		assert.deepEqual(store.read(), DEFAULT_MOBILE_LAYOUT_SETTINGS);
		const updated = store.patch({ mode: "mobile", breakpointPx: 820, firstTimeTipDismissed: true });
		assert.equal(updated.mode, "mobile");
		assert.equal(updated.breakpointPx, 820);
		assert.equal(updated.firstTimeTipDismissed, true);
		assert.deepEqual(store.read(), updated);
	} finally {
		fs.rmSync(tmpDir, { recursive: true, force: true });
	}
});

test("evaluateDockDragDecision requires real drag or flick and ignores taps", () => {
	// Expanded: simple tap / jitter does not minimize
	assert.equal(evaluateDockDragDecision(false, 0, 80), false);
	assert.equal(evaluateDockDragDecision(false, 10, 120), false);
	// Expanded: drag down past 36px minimizes
	assert.equal(evaluateDockDragDecision(false, 42, 300), true);
	// Expanded: quick downward flick >= 16px minimizes
	assert.equal(evaluateDockDragDecision(false, 20, 40), true);

	// Minimized: simple tap / small upward drag does not expand (harder to accidentally trigger)
	assert.equal(evaluateDockDragDecision(true, 0, 80), true);
	assert.equal(evaluateDockDragDecision(true, -35, 300), true);
	// Minimized: deliberate upward drag past -56px restores
	assert.equal(evaluateDockDragDecision(true, -60, 300), false);
	// Minimized: strong upward flick <= -30px restores
	assert.equal(evaluateDockDragDecision(true, -32, 45), false);
});

test("evaluateBottomOverscrollPull only triggers when already at bottom with deliberate pull", () => {
	// Not at bottom yet => never triggers even on long swipe
	assert.equal(evaluateBottomOverscrollPull(40, 150), false);
	// At bottom, casual scroll / short pull => does not trigger
	assert.equal(evaluateBottomOverscrollPull(0, 60), false);
	// At bottom, deliberate >= 90px pull => triggers restore
	assert.equal(evaluateBottomOverscrollPull(4, 92), true);
});

test("computeMinimizedDockSpacerPx reserves full dock block height plus clearance", () => {
	assert.equal(computeMinimizedDockSpacerPx(0), MINIMIZED_DOCK_SPACER_MIN_PX);
	assert.equal(computeMinimizedDockSpacerPx(Number.NaN), MINIMIZED_DOCK_SPACER_MIN_PX);
	assert.equal(computeMinimizedDockSpacerPx(80), MINIMIZED_DOCK_SPACER_MIN_PX);
	assert.equal(computeMinimizedDockSpacerPx(120), 120 + MINIMIZED_DOCK_CLEARANCE_PX);
	assert.equal(computeMinimizedDockSpacerPx(210.4), 211 + MINIMIZED_DOCK_CLEARANCE_PX);
});
