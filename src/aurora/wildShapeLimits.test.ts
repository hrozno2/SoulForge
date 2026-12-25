/** What a druid's Wild Shape allows, beside the creature picked (audit 2026-12-24, finding 76), on the free rules. */
import { describe, expect, it } from "vitest";
import { loadContentSet } from "../engine/testContent";
import { newCharacter } from "./character";
import { resolve } from "./engine";
import { knownForms, wildShapeLimits } from "./forms";
import type { AElement } from "./types";

const beast = (name: string, cr: string, speed: string, type = "beast") =>
  ({
    id: `X_${name}`,
    name,
    type: "Companion",
    setters: { challenge: { value: cr }, speed: { value: speed }, type: { value: type } },
  }) as unknown as AElement;

describe.each([
  ["srd-5.1", "no flying or swimming speed"],
  ["srd-5.2", "no flying speed"],
] as const)("Wild Shape's limits (%s)", (set, atTwo) => {
  const reg = loadContentSet("", set);
  const druid = (level: number, name = "Druid") =>
    resolve({ ...newCharacter(), classes: [{ classId: reg.ofType("Class").find((c) => c.name === name)!.id, level }] }, reg);
  it("follow the Beast Shapes table", () => {
    expect(wildShapeLimits(druid(1))).toBeUndefined();
    expect(wildShapeLimits(druid(5, "Wizard"))).toBeUndefined();
    expect(wildShapeLimits(druid(2))!.text).toContain("CR 1/4 or lower, " + atTwo);
    expect(wildShapeLimits(druid(4))!.text).toContain("CR 1/2 or lower, no flying speed");
    expect(wildShapeLimits(druid(8))!.text).toMatch(/CR 1 or lower\.$/);
  });
  it("name what is over them", () => {
    const at = (level: number, b: AElement) => wildShapeLimits(druid(level), b)!.over;
    expect(at(4, beast("Giant Ape", "7 (2,900 XP)", "40 ft., climb 40 ft."))).toEqual(["its challenge rating is 7"]);
    expect(at(4, beast("Giant Eagle", "1", "10 ft., fly 80 ft."))).toHaveLength(2);
    expect(at(4, beast("Wolf", "1/4", "40 ft."))).toEqual([]);
    expect(at(8, beast("Giant Eagle", "1", "10 ft., fly 80 ft."))).toEqual([]);
    expect(at(8, beast("Skeleton", "1/4", "30 ft.", "undead"))).toEqual(["it is not a beast (undead)"]);
  });
  it("in the 2024 rules a form has to be one of those known, once any is picked", () => {
    const r = druid(4);
    const slot = r.slots.find((s) => /^Wild Shape forms/.test(s.rule.name))!;
    const [a, b] = slot.options.filter((o) => !slot.blocked.has(o.id));
    const with1 = resolve({ ...r.character, selections: { ...r.character.selections, [slot.key]: [a.id] } }, reg);
    expect(knownForms(with1).map((k) => k.id)).toEqual([a.id]);
    expect(wildShapeLimits(with1, a)!.over).toEqual([]);
    expect(wildShapeLimits(with1, b)!.over).toEqual(set === "srd-5.2" ? ["it is not one of your known forms"] : []);
  });
});
