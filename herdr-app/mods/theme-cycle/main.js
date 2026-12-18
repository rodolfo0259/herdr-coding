// theme-cycle: ctrl-alt-m steps through the themes of the current mode (dark or light)
// and wraps around. The chat follows the app's theme, so it cycles with them. Keys reach
// only a shown copy, so this mod is the empty floating block of the dev layout (as
// new-chat's is).
import { View, div } from "gpui-kit";
import { layouts, nextCommand, run, settings, themes } from "herdr";
import { modeThemeNames, nextThemeName } from "./next.js";

// The theme on screen: the layout's, else settings', else the appearance's default.
function currentName(s) {
  const t = s.theme;
  if (typeof t === "string") return t;
  if (t && typeof t === "object") return s.dark ? t.dark : t.light;
  return s.dark ? "graphite" : "paper";
}

export default class ThemeCycle extends View {
  init(_props, cx) {
    cx.spawn(async () => {
      for (;;) {
        const c = await nextCommand();
        if (c !== "next") continue;
        const s = settings();
        const names = modeThemeNames(themes(), s.dark, layouts());
        const next = nextThemeName(names, currentName(s));
        if (next) run("app.theme", { name: next });
      }
    });
  }

  render() {
    return div();
  }
}
