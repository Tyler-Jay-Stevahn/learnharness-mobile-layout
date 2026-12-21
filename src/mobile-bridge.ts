/**
 * Live responsive mobile DOM bridge for LearnHarness:
 * - Auto-detects Mobile site vs Desktop site (respecting Android Brave/Chrome "Desktop site")
 * - Full-width 288px slide-over sidebar drawer with dimmed backdrop & auto-close on chat tap
 * - Starts collapsed on mobile load so users land on the Graph view with a dismissible first-time tip
 * - Two-screen Master/Detail Settings navigation (Menu list -> Section detail + "<- Settings" back button)
 */
import type { PluginUi } from "learnharness-plugin-api";
import {
	BOTTOM_OVERSCROLL_TRIGGER_PX,
	computeMinimizedDockSpacerPx,
	detectMobileLayout,
	evaluateBottomOverscrollPull,
	evaluateDockDragDecision,
	MINIMIZED_DOCK_SPACER_MIN_PX,
	type MobileDetectionResult,
	type MobileLayoutSettings,
} from "./shared.ts";

const OWNED_ATTR = "data-lh-ml-owned";
const ROOT_ACTIVE_ATTR = "data-lh-mobile-layout";
const ROOT_TOUCH_ATTR = "data-lh-mobile-touch";
const ROOT_DOCK_MINIMIZED_ATTR = "data-lh-mobile-dock-minimized-global";
const ROOT_DOCK_SPACER_VAR = "--lh-ml-dock-spacer-height";
const SETTINGS_VIEW_ATTR = "data-lh-mobile-settings-view";
const DOCK_MINIMIZED_ATTR = "data-lh-mobile-dock-minimized";

export interface MobileBridgeOptions {
	ui: PluginUi;
	signal: AbortSignal;
	getSettings: () => MobileLayoutSettings;
	getPathname: () => string;
	onDismissFirstTimeTip: () => void;
	onDetectionChange?: (result: MobileDetectionResult) => void;
}

function readViewportEnv() {
	const nav = navigator as Navigator & { userAgentData?: { mobile?: boolean } };
	return {
		innerWidth: window.innerWidth,
		innerHeight: window.innerHeight,
		userAgent: navigator.userAgent || "",
		...(typeof nav.userAgentData?.mobile === "boolean"
			? { userAgentDataMobile: nav.userAgentData.mobile }
			: {}),
	};
}

function isSidebarOpen(aside: HTMLElement | null): boolean {
	if (!aside) return false;
	return aside.getAttribute("aria-hidden") === "false";
}

function closeSidebar(): void {
	const aside = document.querySelector<HTMLElement>("aside");
	if (!isSidebarOpen(aside)) return;
	const closeBtn = aside?.querySelector<HTMLButtonElement>('button[aria-label="Close sidebar"]');
	if (closeBtn) {
		closeBtn.click();
		return;
	}
	window.dispatchEvent(new Event("lh:kbd-toggle-sidebar"));
}

function isVisibleInLayout(el: HTMLElement | null): el is HTMLElement {
	if (!el || !el.isConnected) return false;
	if (el.closest("[hidden]")) return false;
	// React <Activity mode="hidden"> hides kept-alive routes with display:none,
	// leaving zero client rects even though the nodes remain in document.body.
	return el.getClientRects().length > 0;
}

function findChatScroller(): HTMLElement | null {
	const spacers = document.querySelectorAll<HTMLElement>('[data-testid="dock-spacer"]');
	for (const spacer of spacers) {
		if (!isVisibleInLayout(spacer)) continue;
		let el = spacer.parentElement;
		while (el && el !== document.body) {
			const style = window.getComputedStyle(el);
			if ((style.overflowY === "auto" || style.overflowY === "scroll") && el.scrollHeight >= el.clientHeight) {
				return el;
			}
			el = el.parentElement;
		}
	}
	return null;
}

const ACTIVE_DOCK_SELECTOR = '[data-testid="question-dock"], [data-testid="practice-dock"], [data-testid="plugin-question-dock"], [data-testid="plugin-problem-dock"]';
const NATIVE_COLLAPSED_BAR_SELECTOR = '[data-testid="question-dock-bar"], [data-testid="practice-dock-bar"], [data-testid="teach-check-reveal"]';

function findVisibleActiveDockShell(): HTMLElement | null {
	const shells = document.querySelectorAll<HTMLElement>("[data-attachment-composer]");
	for (const shell of shells) {
		if (!isVisibleInLayout(shell)) continue;
		if (shell.querySelector(ACTIVE_DOCK_SELECTOR) || shell.querySelector(NATIVE_COLLAPSED_BAR_SELECTOR)) {
			return shell;
		}
	}
	return null;
}

function findDockBlockElement(shell: HTMLElement): HTMLElement | null {
	const overlay = shell.closest<HTMLElement>(".lh-chat-dock-overlay");
	if (overlay?.lastElementChild instanceof HTMLElement) {
		return overlay.lastElementChild;
	}
	return shell.parentElement;
}

function distanceFromBottom(scroller: HTMLElement): number {
	return Math.max(0, scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop);
}

export function createMobileBridge(options: MobileBridgeOptions) {
	let disposed = false;
	let rafHandle: number | null = null;
	let hasCollapsedOnInitialLoad = false;
	let lastDetection: MobileDetectionResult = detectMobileLayout(readViewportEnv(), options.getSettings());
	const initializedDialogs = new WeakSet<HTMLElement>();
	const attachedDialogs = new WeakSet<HTMLElement>();
	let currentSectionTestId: string | null = null;
	let dockMinimized = false;
	let lastDockQuestionSignature: string | null = null;
	let restoringUntil = 0;
	let isDockDragging = false;
	let observedDockBlock: HTMLElement | null = null;

	const dockBlockObserver = typeof ResizeObserver === "function"
		? new ResizeObserver(() => {
			if (!disposed && lastDetection.active && dockMinimized) {
				updateMinimizedDockSpacer();
			}
		})
		: null;

	// Dimmed backdrop behind the full-width 288px slide-over sidebar drawer.
	const backdrop = document.createElement("div");
	backdrop.className = "lh-ml-backdrop";
	backdrop.setAttribute(OWNED_ATTR, "true");
	backdrop.setAttribute("aria-hidden", "true");
	backdrop.hidden = true;
	backdrop.addEventListener("click", (event) => {
		event.preventDefault();
		event.stopPropagation();
		closeSidebar();
	});

	// First-time Graph tip suggesting the top-left sidebar pop-out button.
	const tip = document.createElement("div");
	tip.className = "lh-ml-tip";
	tip.setAttribute(OWNED_ATTR, "true");
	tip.setAttribute("role", "status");
	tip.hidden = true;

	const tipArrow = document.createElement("span");
	tipArrow.className = "lh-ml-tip-arrow";
	tipArrow.setAttribute("aria-hidden", "true");

	const tipText = document.createElement("p");
	tipText.className = "lh-ml-tip-text";
	tipText.textContent = "Tap the sidebar button above to open your chats, start a new session, or open Settings.";

	let tipDismissedInMemory = false;

	const tipBtnSlot = document.createElement("span");
	tipBtnSlot.className = "lh-ml-tip-btn-slot";
	const tipDismissHandle = options.ui.mountButton(
		tipBtnSlot,
		{
			label: "Got it",
			variant: "secondary",
			size: "sm",
			onClick() {
				dismissTip();
			},
		},
		{ signal: options.signal },
	);

	tip.append(tipArrow, tipText, tipBtnSlot);

	function isTipDismissed(): boolean {
		return tipDismissedInMemory || options.getSettings().firstTimeTipDismissed;
	}

	function dismissTip(): void {
		tipDismissedInMemory = true;
		tip.hidden = true;
		if (!options.getSettings().firstTimeTipDismissed) {
			options.onDismissFirstTimeTip();
		}
	}

	function ensureOverlayNodesAttached() {
		if (!backdrop.isConnected) document.body.appendChild(backdrop);
		if (!tip.isConnected) document.body.appendChild(tip);
	}

	function removeOverlayNodes() {
		backdrop.hidden = true;
		tip.hidden = true;
		backdrop.remove();
		tip.remove();
	}

	function updateSettingsHeaderTitle(dialog: HTMLElement, view: "menu" | "detail") {
		const heading = dialog.querySelector<HTMLElement>("header h2");
		if (!heading) return;
		if (!heading.dataset.lhMlOriginalTitle) {
			heading.dataset.lhMlOriginalTitle = heading.textContent?.trim() || "Settings";
		}
		if (view === "menu") {
			heading.textContent = heading.dataset.lhMlOriginalTitle;
			return;
		}
		const activeBtn = dialog.querySelector<HTMLButtonElement>('[data-testid="settings-nav"] button[aria-current="true"]');
		const label = activeBtn?.textContent?.trim();
		heading.textContent = label || heading.dataset.lhMlOriginalTitle;
	}

	function setSettingsDialogView(dialog: HTMLElement, view: "menu" | "detail") {
		dialog.setAttribute(SETTINGS_VIEW_ATTR, view);
		updateSettingsHeaderTitle(dialog, view);
		const content = dialog.querySelector<HTMLElement>('[data-testid="settings-content"]');
		if (view === "detail" && content) {
			content.scrollTop = 0;
		}
	}

	function ensureSettingsBackButton(dialog: HTMLElement) {
		const header = dialog.querySelector<HTMLElement>(":scope > header");
		if (!header) return;
		let backBtn = header.querySelector<HTMLButtonElement>(`button[${OWNED_ATTR}="true"].lh-ml-settings-back`);
		if (!backBtn) {
			backBtn = document.createElement("button");
			backBtn.type = "button";
			backBtn.className = "lh-ml-settings-back";
			backBtn.setAttribute(OWNED_ATTR, "true");
			backBtn.setAttribute("aria-label", "Back to Settings menu");
			backBtn.textContent = "← Settings";
			backBtn.addEventListener("click", (event) => {
				event.preventDefault();
				event.stopPropagation();
				setSettingsDialogView(dialog, "menu");
			});
			header.insertBefore(backBtn, header.firstChild);
		}
	}

	function cleanupSettingsDialog(dialog: HTMLElement) {
		dialog.removeAttribute(SETTINGS_VIEW_ATTR);
		const backBtn = dialog.querySelector<HTMLButtonElement>(`button[${OWNED_ATTR}="true"].lh-ml-settings-back`);
		backBtn?.remove();
		const heading = dialog.querySelector<HTMLElement>("header h2");
		if (heading?.dataset.lhMlOriginalTitle) {
			heading.textContent = heading.dataset.lhMlOriginalTitle;
			delete heading.dataset.lhMlOriginalTitle;
		}
	}

	function clearMinimizedDockSpacer() {
		if (observedDockBlock) {
			dockBlockObserver?.unobserve(observedDockBlock);
			observedDockBlock = null;
		}
		document.documentElement.style.removeProperty(ROOT_DOCK_SPACER_VAR);
	}

	function updateMinimizedDockSpacer(shell?: HTMLElement | null) {
		if (disposed || !lastDetection.active || !dockMinimized) {
			clearMinimizedDockSpacer();
			return;
		}
		const activeShell = shell ?? findVisibleActiveDockShell();
		const block = activeShell ? findDockBlockElement(activeShell) : null;
		if (!block) {
			document.documentElement.style.setProperty(ROOT_DOCK_SPACER_VAR, `${MINIMIZED_DOCK_SPACER_MIN_PX}px`);
			return;
		}
		if (observedDockBlock !== block) {
			if (observedDockBlock) dockBlockObserver?.unobserve(observedDockBlock);
			observedDockBlock = block;
			dockBlockObserver?.observe(block);
		}
		const heightPx = computeMinimizedDockSpacerPx(block.getBoundingClientRect().height);
		document.documentElement.style.setProperty(ROOT_DOCK_SPACER_VAR, `${heightPx}px`);
	}

	function cleanupQuestionDockToggle(exceptShell?: HTMLElement | null) {
		if (!exceptShell) {
			document.documentElement.removeAttribute(ROOT_DOCK_MINIMIZED_ATTR);
			clearMinimizedDockSpacer();
		}
		const targets = Array.from(document.querySelectorAll<HTMLElement>("[data-attachment-composer]"));
		for (const el of targets) {
			if (exceptShell && el === exceptShell) continue;
			el.removeAttribute(DOCK_MINIMIZED_ATTR);
			el.style.removeProperty("transform");
			el.style.removeProperty("transition");
			el.style.removeProperty("--lh-ml-pull-progress");
			const handle = el.querySelector<HTMLElement>(`[${OWNED_ATTR}="true"].lh-ml-dock-toggle`);
			handle?.remove();
		}
	}

	function expandNativeCollapsedBarIfPresent(shell: HTMLElement) {
		const nativeBar = shell.querySelector<HTMLButtonElement>(NATIVE_COLLAPSED_BAR_SELECTOR);
		if (nativeBar) {
			nativeBar.click();
		}
	}

	function setDockMinimized(nextMinimized: boolean, shell: HTMLElement) {
		dockMinimized = nextMinimized;
		if (!nextMinimized) {
			// Guard against the 1-frame window while React unmounts nativeCollapsedBar after clicking it.
			restoringUntil = Date.now() + 500;
			// If LearnHarness natively collapsed the card while the user was scrolled up,
			// expand it through LearnHarness's own bar click so first-time and subsequent
			// restores behave identically.
			expandNativeCollapsedBarIfPresent(shell);
		}
		syncQuestionDock(lastDetection.active);
	}

	function attachDockDragGesture(handle: HTMLElement, shell: HTMLElement) {
		let activePointerId: number | null = null;
		let startY = 0;
		let startTime = 0;
		let lastDy = 0;

		const resetTransform = (animate: boolean) => {
			shell.style.removeProperty("--lh-ml-pull-progress");
			if (animate) {
				shell.style.transition = "transform 180ms cubic-bezier(0.2, 0.8, 0.2, 1)";
				shell.style.transform = "translateY(0)";
				window.setTimeout(() => {
					if (activePointerId === null) {
						shell.style.removeProperty("transform");
						shell.style.removeProperty("transition");
					}
				}, 190);
			} else {
				shell.style.removeProperty("transform");
				shell.style.removeProperty("transition");
			}
		};

		handle.addEventListener("pointerdown", (event: PointerEvent) => {
			if (!lastDetection.active) return;
			if (event.pointerType === "mouse" && event.button !== 0) return;
			activePointerId = event.pointerId;
			isDockDragging = true;
			startY = event.clientY;
			startTime = performance.now();
			lastDy = 0;
			handle.classList.add("is-dragging");
			shell.style.transition = "none";
			try {
				handle.setPointerCapture(event.pointerId);
			} catch {
				// Ignore if pointer capture is unsupported.
			}
		});

		handle.addEventListener("pointermove", (event: PointerEvent) => {
			if (activePointerId === null || event.pointerId !== activePointerId) return;
			const dy = event.clientY - startY;
			lastDy = dy;
			if (!dockMinimized) {
				// Dragging down follows finger smoothly; slight rubber-band resistance upward.
				const offset = dy >= 0 ? Math.min(dy, 200) : Math.max(dy * 0.15, -12);
				shell.style.transform = `translateY(${offset}px)`;
			} else {
				// Dragging up lifts the minimized bar smoothly and shows progress toward the 56px threshold.
				const offset = dy <= 0 ? Math.max(dy, -96) : Math.min(dy * 0.15, 10);
				shell.style.transform = `translateY(${offset}px)`;
				const progress = dy < 0 ? Math.min(1, Math.abs(dy) / 56) : 0;
				shell.style.setProperty("--lh-ml-pull-progress", progress.toFixed(3));
			}
		});

		const finishDrag = (event: PointerEvent, cancelled: boolean) => {
			if (activePointerId === null || event.pointerId !== activePointerId) return;
			const dy = cancelled ? 0 : (event.clientY - startY || lastDy);
			const durationMs = performance.now() - startTime;
			activePointerId = null;
			isDockDragging = false;
			handle.classList.remove("is-dragging");
			try {
				if (handle.hasPointerCapture(event.pointerId)) {
					handle.releasePointerCapture(event.pointerId);
				}
			} catch {
				// Ignore release errors.
			}

			const nextMinimized = cancelled
				? dockMinimized
				: evaluateDockDragDecision(dockMinimized, dy, durationMs);
			if (nextMinimized !== dockMinimized) {
				resetTransform(false);
				setDockMinimized(nextMinimized, shell);
			} else {
				resetTransform(true);
			}
		};

		handle.addEventListener("pointerup", (event: PointerEvent) => finishDrag(event, false));
		handle.addEventListener("pointercancel", (event: PointerEvent) => finishDrag(event, true));
	}

	function syncQuestionDock(active: boolean) {
		const shell = active ? findVisibleActiveDockShell() : null;
		if (!shell || !active) {
			dockMinimized = false;
			lastDockQuestionSignature = null;
			cleanupQuestionDockToggle();
			return;
		}

		// Clean any stale handles left on background/hidden kept-alive route shells.
		cleanupQuestionDockToggle(shell);

		const activeDock = shell.querySelector<HTMLElement>(ACTIVE_DOCK_SELECTOR);
		const nativeCollapsedBar = shell.querySelector<HTMLElement>(NATIVE_COLLAPSED_BAR_SELECTOR);
		if (!activeDock && !nativeCollapsedBar) {
			dockMinimized = false;
			lastDockQuestionSignature = null;
			cleanupQuestionDockToggle();
			return;
		}

		const isPractice = Boolean(
			shell.querySelector('[data-testid="practice-dock"], [data-testid="plugin-problem-dock"], [data-testid="practice-dock-bar"]'),
		);
		const problemId = shell.querySelector<HTMLElement>("[data-problem]")?.getAttribute("data-problem");
		const signature = `${options.getPathname()}::${isPractice ? "practice" : "question"}::${
			problemId ?? (activeDock?.textContent ?? nativeCollapsedBar?.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 60)
		}`;
		if (lastDockQuestionSignature !== null && lastDockQuestionSignature !== signature) {
			// A brand-new question/problem arrived or the learner switched to another chat — expand automatically.
			dockMinimized = false;
		}
		lastDockQuestionSignature = signature;

		// If LearnHarness natively folded the card because the user scrolled up (even without dragging our handle),
		// lock it into our consistent minimized mode so scrolling back down through the explanation will NOT
		// prematurely pop the question card open until the user deliberately pulls past the bottom or drags up!
		if (nativeCollapsedBar && !dockMinimized && Date.now() >= restoringUntil) {
			dockMinimized = true;
		}

		let handle = shell.querySelector<HTMLElement>(`[${OWNED_ATTR}="true"].lh-ml-dock-toggle`);
		if (!handle) {
			handle = document.createElement("div");
			handle.className = "lh-ml-dock-toggle";
			handle.setAttribute(OWNED_ATTR, "true");
			handle.setAttribute("role", "group");
			const progressFill = document.createElement("span");
			progressFill.className = "lh-ml-dock-progress";
			progressFill.setAttribute("aria-hidden", "true");
			const grip = document.createElement("span");
			grip.className = "lh-ml-dock-grip";
			grip.setAttribute("aria-hidden", "true");
			const label = document.createElement("span");
			label.className = "lh-ml-dock-label";
			handle.append(progressFill, grip, label);
			attachDockDragGesture(handle, shell);
			shell.insertBefore(handle, shell.firstChild);
		}

		const labelEl = handle.querySelector<HTMLElement>(".lh-ml-dock-label");
		const noun = isPractice ? "problem" : "question";
		if (dockMinimized) {
			shell.setAttribute(DOCK_MINIMIZED_ATTR, "true");
			document.documentElement.setAttribute(ROOT_DOCK_MINIMIZED_ATTR, "true");
			updateMinimizedDockSpacer(shell);
			if (labelEl) labelEl.textContent = `⌃ Pull up here or at bottom for ${noun}`;
			handle.setAttribute("aria-label", `Drag up or pull at bottom of chat to return to ${noun}`);
		} else {
			shell.removeAttribute(DOCK_MINIMIZED_ATTR);
			document.documentElement.removeAttribute(ROOT_DOCK_MINIMIZED_ATTR);
			clearMinimizedDockSpacer();
			if (labelEl) labelEl.textContent = `⌄ Drag down to view chat`;
			handle.setAttribute("aria-label", `Drag down to hide ${noun} and view chat`);
		}
	}

	function syncSettingsDialog(active: boolean) {
		const dialog = document.querySelector<HTMLElement>('[data-testid="settings-dialog"]');
		if (!dialog) {
			currentSectionTestId = null;
			return;
		}
		if (!active) {
			cleanupSettingsDialog(dialog);
			return;
		}

		ensureSettingsBackButton(dialog);

		if (!attachedDialogs.has(dialog)) {
			attachedDialogs.add(dialog);
			dialog.addEventListener("click", (event) => {
				if (!lastDetection.active) return;
				const target = event.target instanceof Element ? event.target : null;
				const navBtn = target?.closest<HTMLButtonElement>('[data-testid="settings-nav"] button[data-testid^="settings-nav-"]');
				if (navBtn) {
					requestAnimationFrame(() => {
						if (!disposed && lastDetection.active && dialog.isConnected) {
							setSettingsDialogView(dialog, "detail");
						}
					});
				}
			});
		}

		const activeNavBtn = dialog.querySelector<HTMLButtonElement>('[data-testid="settings-nav"] button[aria-current="true"]');
		const activeTestId = activeNavBtn?.getAttribute("data-testid") ?? null;

		if (!initializedDialogs.has(dialog)) {
			initializedDialogs.add(dialog);
			currentSectionTestId = activeTestId;
			// Deep links directly to a plugin's settings open straight into detail view;
			// normal Settings opens to the full-screen section menu for maximum legibility.
			const isPluginDeepLink = Boolean(activeTestId && activeTestId.startsWith("settings-nav-plugin:"));
			setSettingsDialogView(dialog, isPluginDeepLink ? "detail" : "menu");
			return;
		}

		// Programmatic section transitions (e.g., clicking "Open settings" on a plugin card)
		if (activeTestId && activeTestId !== currentSectionTestId) {
			currentSectionTestId = activeTestId;
			if (activeTestId.startsWith("settings-nav-plugin:") && dialog.getAttribute(SETTINGS_VIEW_ATTR) !== "detail") {
				setSettingsDialogView(dialog, "detail");
			} else if (dialog.getAttribute(SETTINGS_VIEW_ATTR) === "detail") {
				updateSettingsHeaderTitle(dialog, "detail");
			}
		} else if (dialog.getAttribute(SETTINGS_VIEW_ATTR) === "detail") {
			updateSettingsHeaderTitle(dialog, "detail");
		}
	}

	function syncNow() {
		if (disposed) return;
		const settings = options.getSettings();
		const detection = detectMobileLayout(readViewportEnv(), settings);
		const changed =
			detection.active !== lastDetection.active
			|| detection.reason !== lastDetection.reason
			|| detection.viewportWidth !== lastDetection.viewportWidth
			|| detection.viewportHeight !== lastDetection.viewportHeight;
		lastDetection = detection;

		const html = document.documentElement;
		if (detection.active) {
			html.setAttribute(ROOT_ACTIVE_ATTR, "active");
			if (settings.largerTouchTargets) html.setAttribute(ROOT_TOUCH_ATTR, "large");
			else html.removeAttribute(ROOT_TOUCH_ATTR);
			ensureOverlayNodesAttached();
		} else {
			html.removeAttribute(ROOT_ACTIVE_ATTR);
			html.removeAttribute(ROOT_TOUCH_ATTR);
			removeOverlayNodes();
			syncSettingsDialog(false);
			syncQuestionDock(false);
			if (changed) options.onDetectionChange?.(detection);
			return;
		}

		const aside = document.querySelector<HTMLElement>("aside");
		let sidebarOpen = isSidebarOpen(aside);

		// Start collapsed on first mobile page load so the user lands cleanly on the Graph view.
		if (!hasCollapsedOnInitialLoad && aside) {
			hasCollapsedOnInitialLoad = true;
			if (sidebarOpen) {
				closeSidebar();
				sidebarOpen = false;
			}
		}

		backdrop.hidden = !sidebarOpen;

		// Opening the sidebar means the user already found it — auto-dismiss the first-time tip.
		if (sidebarOpen && !isTipDismissed()) {
			dismissTip();
		}

		const dialogOpen = Boolean(document.querySelector('[data-testid="settings-dialog"]'));
		const onGraphHome = options.getPathname() === "/";
		const showTip = onGraphHome && !sidebarOpen && !dialogOpen && !isTipDismissed();
		tip.hidden = !showTip;

		syncSettingsDialog(true);
		syncQuestionDock(true);

		if (changed) {
			options.onDetectionChange?.(detection);
		}
	}

	function scheduleSync() {
		if (disposed || rafHandle !== null) return;
		rafHandle = requestAnimationFrame(() => {
			rafHandle = null;
			syncNow();
		});
	}

	// Auto-close the slide-over sidebar drawer when tapping a chat or navigation link inside <aside>.
	const onDocClick = (event: MouseEvent) => {
		if (disposed || !lastDetection.active) return;
		if (!options.getSettings().autoCloseSidebarOnSelect) return;
		const target = event.target instanceof Element ? event.target : null;
		const aside = target?.closest("aside");
		if (!aside || !isSidebarOpen(aside)) return;
		// Close when tapping a chat link, Home/Graph link, or Settings button inside the sidebar.
		const navTarget = target?.closest('a[href], button[data-testid="new-chat-button"], button[data-testid="open-settings-button"]');
		if (navTarget) {
			queueMicrotask(() => {
				if (!disposed && lastDetection.active) closeSidebar();
			});
		}
	};

	const onViewportChange = () => {
		scheduleSync();
	};

	const observer = new MutationObserver((records) => {
		if (isDockDragging || touchPullTracking) return;
		for (const rec of records) {
			const target = rec.target instanceof Element ? rec.target : null;
			if (target?.hasAttribute(OWNED_ATTR)) continue;
			if (rec.type === "attributes" && rec.attributeName === "style" && target?.hasAttribute("data-attachment-composer")) {
				continue;
			}
			scheduleSync();
			return;
		}
	});
	observer.observe(document.body, {
		childList: true,
		subtree: true,
		attributes: true,
		attributeFilter: ["aria-hidden", "aria-current", "hidden", "style"],
	});

	// Deliberate bottom-of-chat overscroll pull: when minimized, scrolling normally to the end of
	// the last explanation NEVER pops the question up; once already at the bottom, continuing to
	// swipe down (finger moving up >= 90px) smoothly fills the bottom bar and opens the question.
	let touchPullTracking = false;
	let touchPullStartY = 0;
	let touchPullDistance = 0;

	const resetBottomPullVisual = () => {
		const shell = findVisibleActiveDockShell();
		if (!shell) return;
		shell.style.removeProperty("--lh-ml-pull-progress");
		if (shell.style.transform) {
			shell.style.transition = "transform 160ms ease";
			shell.style.transform = "translateY(0)";
			window.setTimeout(() => {
				if (!touchPullTracking) {
					shell.style.removeProperty("transform");
					shell.style.removeProperty("transition");
				}
			}, 170);
		}
	};

	const onTouchStart = (event: TouchEvent) => {
		touchPullTracking = false;
		touchPullDistance = 0;
		if (disposed || !lastDetection.active || !dockMinimized || event.touches.length !== 1) return;
		const target = event.target instanceof Element ? event.target : null;
		if (!target || target.closest(".lh-ml-dock-toggle") || target.closest("aside") || target.closest('[data-testid="settings-dialog"]')) {
			return;
		}
		const scroller = findChatScroller();
		if (!scroller || !scroller.contains(target)) return;
		// Only start counting overscroll if the learner is ALREADY at the bottom when this swipe begins!
		if (distanceFromBottom(scroller) <= 12) {
			touchPullTracking = true;
			touchPullStartY = event.touches[0]!.clientY;
		}
	};

	const onTouchMove = (event: TouchEvent) => {
		if (!touchPullTracking || disposed || !lastDetection.active || !dockMinimized || event.touches.length !== 1) return;
		const scroller = findChatScroller();
		if (!scroller || distanceFromBottom(scroller) > 12) {
			touchPullTracking = false;
			touchPullDistance = 0;
			resetBottomPullVisual();
			return;
		}
		const pull = touchPullStartY - event.touches[0]!.clientY; // positive when swiping finger up (scrolling down past bottom)
		if (pull <= 0) {
			touchPullDistance = 0;
			resetBottomPullVisual();
			return;
		}
		touchPullDistance = pull;
		const shell = findVisibleActiveDockShell();
		if (shell) {
			const progress = Math.min(1, pull / BOTTOM_OVERSCROLL_TRIGGER_PX);
			shell.style.transition = "none";
			shell.style.setProperty("--lh-ml-pull-progress", progress.toFixed(3));
			shell.style.transform = `translateY(${-Math.min(22, pull * 0.22)}px)`;
		}
	};

	const onTouchEnd = () => {
		if (!touchPullTracking) return;
		const pulled = touchPullDistance;
		touchPullTracking = false;
		touchPullDistance = 0;
		const scroller = findChatScroller();
		const shell = findVisibleActiveDockShell();
		if (
			scroller
			&& shell
			&& lastDetection.active
			&& dockMinimized
			&& evaluateBottomOverscrollPull(distanceFromBottom(scroller), pulled)
		) {
			shell.style.removeProperty("--lh-ml-pull-progress");
			shell.style.removeProperty("transform");
			shell.style.removeProperty("transition");
			setDockMinimized(false, shell);
		} else {
			resetBottomPullVisual();
		}
	};

	window.addEventListener("resize", onViewportChange, { passive: true });
	window.addEventListener("orientationchange", onViewportChange, { passive: true });
	window.addEventListener("popstate", onViewportChange, { passive: true });
	window.visualViewport?.addEventListener("resize", onViewportChange, { passive: true });
	document.addEventListener("click", onDocClick, true);
	document.addEventListener("touchstart", onTouchStart, { passive: true });
	document.addEventListener("touchmove", onTouchMove, { passive: true });
	document.addEventListener("touchend", onTouchEnd, { passive: true });
	document.addEventListener("touchcancel", onTouchEnd, { passive: true });

	syncNow();

	return {
		refresh() {
			if (!options.getSettings().firstTimeTipDismissed) {
				tipDismissedInMemory = false;
			}
			scheduleSync();
		},
		getDetection(): MobileDetectionResult {
			return lastDetection;
		},
		dispose() {
			disposed = true;
			if (rafHandle !== null) {
				cancelAnimationFrame(rafHandle);
				rafHandle = null;
			}
			observer.disconnect();
			dockBlockObserver?.disconnect();
			observedDockBlock = null;
			window.removeEventListener("resize", onViewportChange);
			window.removeEventListener("orientationchange", onViewportChange);
			window.removeEventListener("popstate", onViewportChange);
			window.visualViewport?.removeEventListener("resize", onViewportChange);
			document.removeEventListener("click", onDocClick, true);
			document.removeEventListener("touchstart", onTouchStart);
			document.removeEventListener("touchmove", onTouchMove);
			document.removeEventListener("touchend", onTouchEnd);
			document.removeEventListener("touchcancel", onTouchEnd);
			document.documentElement.removeAttribute(ROOT_ACTIVE_ATTR);
			document.documentElement.removeAttribute(ROOT_TOUCH_ATTR);
			document.documentElement.removeAttribute(ROOT_DOCK_MINIMIZED_ATTR);
			const dialog = document.querySelector<HTMLElement>('[data-testid="settings-dialog"]');
			if (dialog) cleanupSettingsDialog(dialog);
			cleanupQuestionDockToggle();
			tipDismissHandle.dispose();
			removeOverlayNodes();
		},
	};
}
