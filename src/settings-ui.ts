/** Plugin Settings page for Mobile Layout (100% native ctx.ui controls). */
import type { PluginBadgeProps, PluginUi } from "learnharness-plugin-api";
import {
	clampBreakpointPx,
	describeDetectionReason,
	isMobileLayoutMode,
	MOBILE_BREAKPOINT_MAX,
	MOBILE_BREAKPOINT_MIN,
	type MobileDetectionResult,
	type MobileLayoutSettings,
} from "./shared.ts";

const PLUGIN_VERSION = "0.3.7";
const TESTED_LEARNHARNESS_BUILD = "LearnHarness v0.9.1 (d283aa11)";

export interface SettingsViewDeps {
	ui: PluginUi;
	getSettings: () => Promise<MobileLayoutSettings>;
	saveSettings: (patch: Partial<MobileLayoutSettings>) => Promise<MobileLayoutSettings>;
	getDetection: () => MobileDetectionResult;
	subscribeSettings: (listener: (settings: MobileLayoutSettings) => void) => () => void;
	subscribeDetection: (listener: (result: MobileDetectionResult) => void) => () => void;
	resetLocalTip: () => void;
}

export function mountSettingsView(container: HTMLElement, signal: AbortSignal, deps: SettingsViewDeps): () => void {
	const { ui } = deps;
	let settings: MobileLayoutSettings | null = null;
	let detection: MobileDetectionResult = deps.getDetection();
	let saving = false;
	let errorText: string | null = null;
	let bpDraft = "768";
	let bpDirty = false;

	const root = document.createElement("div");
	root.className = "lh-ml-settings";
	container.appendChild(root);

	// ─── Plain-English intro ───
	const intro = document.createElement("p");
	intro.className = "lh-ml-intro";
	intro.textContent = "Adapts LearnHarness for phone browsers (slide-over full-width sidebar drawer, two-screen Settings menu, touch-friendly controls). Automatically follows your phone browser's Mobile site vs. Desktop site setting so desktop PCs stay untouched.";

	// ─── Row 1: Live display status ───
	const statusRow = document.createElement("div");
	statusRow.className = "lh-ml-row";
	const statusLabelWrap = document.createElement("div");
	statusLabelWrap.className = "lh-ml-row-label";
	const statusTitle = document.createElement("span");
	statusTitle.textContent = "Current layout";
	const statusHint = document.createElement("span");
	statusHint.className = "lh-ml-hint";
	statusLabelWrap.append(statusTitle, statusHint);
	const statusBadgeSlot = document.createElement("span");
	statusRow.append(statusLabelWrap, statusBadgeSlot);

	// ─── Row 2: Layout mode ───
	const modeRow = document.createElement("div");
	modeRow.className = "lh-ml-row";
	const modeLabelWrap = document.createElement("div");
	modeLabelWrap.className = "lh-ml-row-label";
	const modeTitle = document.createElement("span");
	modeTitle.textContent = "Display mode";
	const modeHint = document.createElement("span");
	modeHint.className = "lh-ml-hint";
	modeHint.textContent = "Auto switches between Mobile and Desktop layout whenever you toggle Desktop site in your phone browser";
	modeLabelWrap.append(modeTitle, modeHint);
	const modeSlot = document.createElement("span");
	modeRow.append(modeLabelWrap, modeSlot);

	// ─── Row 3: Screen width threshold ───
	const bpRow = document.createElement("div");
	bpRow.className = "lh-ml-row";
	const bpLabelWrap = document.createElement("div");
	bpLabelWrap.className = "lh-ml-row-label";
	const bpTitle = document.createElement("span");
	bpTitle.textContent = "Mobile width threshold (px)";
	const bpHint = document.createElement("span");
	bpHint.className = "lh-ml-hint";
	bpHint.textContent = `Auto mode activates mobile layout at or below this width (${MOBILE_BREAKPOINT_MIN}–${MOBILE_BREAKPOINT_MAX} px)`;
	bpLabelWrap.append(bpTitle, bpHint);
	const bpControls = document.createElement("div");
	bpControls.className = "lh-ml-row-controls";
	const bpInputSlot = document.createElement("div");
	bpInputSlot.className = "lh-ml-number-slot";
	const bpSaveSlot = document.createElement("span");
	bpControls.append(bpInputSlot, bpSaveSlot);
	bpRow.append(bpLabelWrap, bpControls);

	// ─── Row 4: Auto-close sidebar ───
	const autoCloseRow = document.createElement("div");
	autoCloseRow.className = "lh-ml-row";
	const autoCloseLabelWrap = document.createElement("div");
	autoCloseLabelWrap.className = "lh-ml-row-label";
	const autoCloseTitle = document.createElement("span");
	autoCloseTitle.textContent = "Auto-close sidebar on tap";
	const autoCloseHint = document.createElement("span");
	autoCloseHint.className = "lh-ml-hint";
	autoCloseHint.textContent = "Collapse the slide-over sidebar drawer right after tapping a chat or Settings";
	autoCloseLabelWrap.append(autoCloseTitle, autoCloseHint);
	const autoCloseSlot = document.createElement("span");
	autoCloseRow.append(autoCloseLabelWrap, autoCloseSlot);

	// ─── Row 5: Larger touch targets ───
	const touchRow = document.createElement("div");
	touchRow.className = "lh-ml-row";
	const touchLabelWrap = document.createElement("div");
	touchLabelWrap.className = "lh-ml-row-label";
	const touchTitle = document.createElement("span");
	touchTitle.textContent = "Larger touch targets";
	const touchHint = document.createElement("span");
	touchHint.className = "lh-ml-hint";
	touchHint.textContent = "Make buttons, menu rows, and quiz options easier to tap on a touchscreen";
	touchLabelWrap.append(touchTitle, touchHint);
	const touchSlot = document.createElement("span");
	touchRow.append(touchLabelWrap, touchSlot);

	// ─── Row 6: First-time Graph tip ───
	const tipRow = document.createElement("div");
	tipRow.className = "lh-ml-row";
	const tipLabelWrap = document.createElement("div");
	tipLabelWrap.className = "lh-ml-row-label";
	const tipTitle = document.createElement("span");
	tipTitle.textContent = "First-time sidebar tip";
	const tipHint = document.createElement("span");
	tipHint.className = "lh-ml-hint";
	tipHint.textContent = "Shows a one-time hint on the Graph screen pointing to the sidebar button";
	tipLabelWrap.append(tipTitle, tipHint);
	const tipBtnSlot = document.createElement("span");
	tipRow.append(tipLabelWrap, tipBtnSlot);

	// ─── Error & version footer ───
	const errorBanner = document.createElement("p");
	errorBanner.className = "lh-ml-error";
	errorBanner.setAttribute("role", "alert");
	errorBanner.hidden = true;

	const versionNote = document.createElement("p");
	versionNote.className = "lh-ml-footnote";
	versionNote.textContent = `Mobile Layout v${PLUGIN_VERSION} · Built and verified for ${TESTED_LEARNHARNESS_BUILD}.`;

	root.append(intro, statusRow, modeRow, bpRow, autoCloseRow, touchRow, tipRow, errorBanner, versionNote);

	async function commitPatch(patch: Partial<MobileLayoutSettings>) {
		if (saving) return;
		saving = true;
		errorText = null;
		render();
		try {
			settings = await deps.saveSettings(patch);
			if (patch.breakpointPx !== undefined) {
				bpDraft = String(settings.breakpointPx);
				bpDirty = false;
			}
		} catch (error) {
			errorText = error instanceof Error ? error.message : "Could not save mobile layout settings";
		} finally {
			saving = false;
			render();
		}
	}

	const statusBadge = ui.mountBadge(statusBadgeSlot, { text: "Checking…" }, { signal });

	const modeSelect = ui.mountSelect(
		modeSlot,
		{
			label: "Display mode",
			value: "auto",
			options: [
				{ value: "auto", label: "Auto (Mobile / Desktop site)" },
				{ value: "desktop", label: "Always Desktop (off)" },
				{ value: "mobile", label: "Always Mobile (preview)" },
			],
			disabled: true,
			onChange(val) {
				if (isMobileLayoutMode(val)) {
					void commitPatch({ mode: val });
				}
			},
		},
		{ signal },
	);

	const bpInput = ui.mountInput(
		bpInputSlot,
		{
			label: "Mobile width threshold in pixels",
			type: "number",
			min: MOBILE_BREAKPOINT_MIN,
			max: MOBILE_BREAKPOINT_MAX,
			step: 10,
			value: bpDraft,
			disabled: true,
			onChange(val) {
				bpDraft = val;
				bpDirty = true;
				render();
			},
		},
		{ signal },
	);

	const bpSaveBtn = ui.mountButton(
		bpSaveSlot,
		{
			label: "Save",
			variant: "outline",
			size: "sm",
			disabled: true,
			onClick() {
				const clamped = clampBreakpointPx(Number(bpDraft.trim()));
				if (clamped === undefined) {
					bpDraft = String(settings?.breakpointPx ?? 768);
					bpDirty = false;
					render();
					return;
				}
				bpDraft = String(clamped);
				bpDirty = false;
				void commitPatch({ breakpointPx: clamped });
			},
		},
		{ signal },
	);

	const autoCloseToggle = ui.mountToggle(
		autoCloseSlot,
		{
			label: "Auto-close sidebar on tap",
			checked: true,
			disabled: true,
			onChange(checked) {
				void commitPatch({ autoCloseSidebarOnSelect: checked });
			},
		},
		{ signal },
	);

	const touchToggle = ui.mountToggle(
		touchSlot,
		{
			label: "Larger touch targets",
			checked: true,
			disabled: true,
			onChange(checked) {
				void commitPatch({ largerTouchTargets: checked });
			},
		},
		{ signal },
	);

	const tipResetBtn = ui.mountButton(
		tipBtnSlot,
		{
			label: "Show tip again",
			variant: "outline",
			size: "sm",
			disabled: true,
			onClick() {
				deps.resetLocalTip();
				void commitPatch({ firstTimeTipDismissed: false });
			},
		},
		{ signal },
	);

	function render() {
		if (signal.aborted) return;
		const controlsDisabled = saving || !settings;

		statusHint.textContent = describeDetectionReason(detection);
		statusBadge.update(
			(detection.active
				? { text: "Mobile active", color: "#16a34a" }
				: { text: "Desktop active", color: undefined }) satisfies Partial<PluginBadgeProps>,
		);

		const currentMode = settings?.mode ?? "auto";
		modeSelect.update({
			value: currentMode,
			disabled: controlsDisabled,
		});

		const savedBp = settings?.breakpointPx ?? 768;
		if (!bpDirty) {
			bpDraft = String(savedBp);
		}
		const isAuto = currentMode === "auto";
		const parsedBp = bpDraft.trim() ? clampBreakpointPx(Number(bpDraft.trim())) : undefined;
		bpRow.classList.toggle("is-dimmed", !isAuto);
		bpInput.update({
			value: bpDraft,
			disabled: controlsDisabled || !isAuto,
		});
		bpSaveBtn.update({
			disabled: controlsDisabled || !isAuto || parsedBp === undefined || parsedBp === savedBp,
		});

		autoCloseToggle.update({
			checked: settings?.autoCloseSidebarOnSelect ?? true,
			disabled: controlsDisabled,
		});

		touchToggle.update({
			checked: settings?.largerTouchTargets ?? true,
			disabled: controlsDisabled,
		});

		tipResetBtn.update({
			disabled: controlsDisabled || !(settings?.firstTimeTipDismissed ?? false),
			label: settings?.firstTimeTipDismissed ? "Show tip again" : "Tip ready",
		});

		if (errorText) {
			errorBanner.textContent = errorText;
			errorBanner.hidden = false;
		} else {
			errorBanner.hidden = true;
		}
	}

	const unsubSettings = deps.subscribeSettings((next) => {
		settings = next;
		render();
	});
	const unsubDetection = deps.subscribeDetection((next) => {
		detection = next;
		render();
	});

	render();
	void deps.getSettings().then((initial) => {
		if (signal.aborted) return;
		settings = initial;
		render();
	}).catch((error) => {
		if (signal.aborted) return;
		errorText = error instanceof Error ? error.message : "Could not load mobile layout settings";
		render();
	});

	return () => {
		statusBadge.dispose();
		modeSelect.dispose();
		bpInput.dispose();
		bpSaveBtn.dispose();
		autoCloseToggle.dispose();
		touchToggle.dispose();
		tipResetBtn.dispose();
		unsubSettings();
		unsubDetection();
		root.remove();
	};
}
