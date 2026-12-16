/** LearnHarness Mobile Layout backend entrypoint (persists user layout preferences). */
import type { PluginBackendContext } from "learnharness-plugin-api";
import { createSettingsStore } from "./settings-store.ts";
import type { MobileLayoutSettings } from "./shared.ts";

export function activate(ctx: PluginBackendContext) {
	const settingsStore = createSettingsStore(ctx.dataDirectory);

	ctx.handle("getSettings", (): MobileLayoutSettings => settingsStore.read());

	ctx.handle("saveSettings", (input): MobileLayoutSettings => {
		const next = settingsStore.patch(input);
		ctx.events.emit("settings", next);
		return next;
	});
}
