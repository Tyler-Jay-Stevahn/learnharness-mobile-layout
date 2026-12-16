/** Atomic JSON settings persistence under ctx.dataDirectory. */
import fs from "node:fs";
import path from "node:path";
import {
	DEFAULT_MOBILE_LAYOUT_SETTINGS,
	sanitizeMobileLayoutSettings,
	type MobileLayoutSettings,
} from "./shared.ts";

export interface SettingsStore {
	read(): MobileLayoutSettings;
	patch(input: unknown): MobileLayoutSettings;
}

export function createSettingsStore(dataDirectory: string): SettingsStore {
	const filePath = path.join(dataDirectory, "settings.json");

	function read(): MobileLayoutSettings {
		try {
			const raw = JSON.parse(fs.readFileSync(filePath, "utf8")) as unknown;
			return sanitizeMobileLayoutSettings(raw);
		} catch {
			return { ...DEFAULT_MOBILE_LAYOUT_SETTINGS };
		}
	}

	function write(settings: MobileLayoutSettings): void {
		fs.mkdirSync(dataDirectory, { recursive: true });
		const tmp = `${filePath}.tmp-${process.pid}-${Date.now()}`;
		fs.writeFileSync(tmp, `${JSON.stringify(settings, null, 2)}\n`, { mode: 0o600 });
		fs.renameSync(tmp, filePath);
	}

	function patch(input: unknown): MobileLayoutSettings {
		const current = read();
		const rec = input && typeof input === "object" && !Array.isArray(input)
			? (input as Record<string, unknown>)
			: {};
		const merged = sanitizeMobileLayoutSettings({
			mode: "mode" in rec ? rec.mode : current.mode,
			breakpointPx: "breakpointPx" in rec ? rec.breakpointPx : current.breakpointPx,
			autoCloseSidebarOnSelect:
				"autoCloseSidebarOnSelect" in rec ? rec.autoCloseSidebarOnSelect : current.autoCloseSidebarOnSelect,
			largerTouchTargets: "largerTouchTargets" in rec ? rec.largerTouchTargets : current.largerTouchTargets,
			firstTimeTipDismissed:
				"firstTimeTipDismissed" in rec ? rec.firstTimeTipDismissed : current.firstTimeTipDismissed,
		});
		write(merged);
		return merged;
	}

	return { read, patch };
}
