import { test } from "node:test";
import assert from "node:assert/strict";
import { modeThemeNames, nextThemeName } from "../herdr-app/mods/theme-cycle/next.js";

test("steps to the next theme and wraps around", () => {
  assert.equal(nextThemeName(["a", "b", "c"], "a"), "b");
  assert.equal(nextThemeName(["a", "b", "c"], "c"), "a");
});

test("a theme not in the list starts at the first one", () => {
  assert.equal(nextThemeName(["a", "b"], "zzz"), "a");
  assert.equal(nextThemeName(["a", "b"], null), "a");
});

test("no themes gives null", () => {
  assert.equal(nextThemeName([], "a"), null);
});

test("cycles only the current mode's themes, leaving out a layout's own", () => {
  const list = [
    { name: "graphite", light: false },
    { name: "paper", light: true },
    { name: "ink", light: false },
    { name: "win98", light: true },
  ];
  assert.deepEqual(modeThemeNames(list, true, ["win98"]), ["graphite", "ink"]);
  assert.deepEqual(modeThemeNames(list, false, ["win98"]), ["paper"]);
});
