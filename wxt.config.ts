import { defineConfig } from "wxt";

export default defineConfig({
  srcDir: "src",
  manifest: {
    name: "AntiLeak",
    description:
      "Isolate blocked tabs into a separate browser window and mute them so your shared browser window shows only real allowed tabs.",
    version: "0.1.11",
    minimum_chrome_version: "116",
    permissions: ["tabs", "storage", "windows", "tabCapture", "offscreen", "webNavigation"],
    action: {
      default_title: "AntiLeak",
    },
    icons: {
      "16": "icon-16.png",
      "32": "icon-32.png",
      "48": "icon-48.png",
      "128": "icon-128.png",
    },
  },
});
