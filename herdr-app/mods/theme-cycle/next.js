// The theme after `current` in `names`, wrapping around; the first one when `current`
// is not in the list. Null when there are no themes.
export function nextThemeName(names, current) {
  if (names.length === 0) return null;
  const i = names.indexOf(current);
  return names[(i + 1) % names.length];
}

// The names to cycle while the app is in dark (or light) mode: only that mode's themes,
// since a theme of the other mode changes nothing on screen. A layout's own themes
// (named like a layout, e.g. win98) are left out.
export function modeThemeNames(list, dark, own) {
  return list.filter((t) => t.light !== dark && !own.includes(t.name)).map((t) => t.name);
}
