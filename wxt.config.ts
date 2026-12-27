import { defineConfig } from "wxt";

export default defineConfig({
  srcDir: "src",
  manifest: {
    name: "AntiLeak",
    description:
      "Lock a single public tab into a clean Presentation Window while keeping private tabs and audio isolated.",
    version: "0.1.6",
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
