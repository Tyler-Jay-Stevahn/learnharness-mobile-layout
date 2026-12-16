/** LearnHarness Mobile Layout frontend entrypoint. */
import type { PluginFrontendContext } from "learnharness-plugin-api";
import { createMobileBridge } from "./mobile-bridge.ts";
import { mountSettingsView } from "./settings-ui.ts";
import {
	DEFAULT_MOBILE_LAYOUT_SETTINGS,
	type MobileDetectionResult,
	type MobileLayoutSettings,
} from "./shared.ts";

export function activate(ctx: PluginFrontendContext) {
	let cachedSettings: MobileLayoutSettings = { ...DEFAULT_MOBILE_LAYOUT_SETTINGS };
	const settingsListeners = new Set<(settings: MobileLayoutSettings) => void>();
	const detectionListeners = new Set<(result: MobileDetectionResult) => void>();

	const notifySettings = (next: MobileLayoutSettings) => {
		cachedSettings = next;
		for (const listener of settingsListeners) listener(next);
		bridge.refresh();
	};

	const bridge = createMobileBridge({
		getSettings: () => cachedSettings,
		getPathname: () => ctx.app.pathname(),
		onDismissFirstTimeTip() {
			void ctx.call<MobileLayoutSettings>("saveSettings", { firstTimeTipDismissed: true })
				.then(notifySettings)
				.catch(() => {});
		},
		onDetectionChange(result) {
			for (const listener of detectionListeners) listener(result);
		},
	});

	ctx.onNotification((event) => {
		if (event.topic === "settings" && event.data && typeof event.data === "object" && "mode" in event.data) {
			notifySettings(event.data as MobileLayoutSettings);
		}
	});

	ctx.onAppEvent(() => {
		bridge.refresh();
	});

	ctx.onResync(() => {
		void ctx.call<MobileLayoutSettings>("getSettings").then(notifySettings).catch(() => {});
	});

	void ctx.call<MobileLayoutSettings>("getSettings").then(notifySettings).catch(() => {});

	ctx.registerSettings((container, signal) => mountSettingsView(container, signal, {
		ui: ctx.ui,
		async getSettings() {
			const s = await ctx.call<MobileLayoutSettings>("getSettings");
			notifySettings(s);
			return s;
		},
		async saveSettings(patch) {
			const s = await ctx.call<MobileLayoutSettings>("saveSettings", patch);
			notifySettings(s);
			return s;
		},
		getDetection: () => bridge.getDetection(),
		subscribeSettings(listener) {
			settingsListeners.add(listener);
			return () => { settingsListeners.delete(listener); };
		},
		subscribeDetection(listener) {
			detectionListeners.add(listener);
			return () => { detectionListeners.delete(listener); };
		},
		resetLocalTip: () => bridge.resetLocalTip(),
	}));

	ctx.cleanup(() => {
		bridge.dispose();
		settingsListeners.clear();
		detectionListeners.clear();
	});
}
