/**
 * The character's own numbers that worn armor, a shield and a second edition's copy change (review 2026-12-28): natural
 * armor under worn armor, a shield without training, flying and climbing speeds in armor, Martial Arts on every attack
 * line, the species' own unarmed strikes, the 2025 Armorer's weapons and extra plan. The free rules run in CI; what
 * only the full 5e.tools content has runs with SOULFORGE_RULES=<test content folder>.
 */
import { homedir } from "node:os";
import { describe, expect, it } from "vitest";
import { loadContentSet } from "../engine/testContent";
import { newCharacter, type Character, type InvItem } from "./character";
import { resolve } from "./engine";
import type { ARegistry } from "./registry";
import { checkCharacter } from "./rulesCheck";
import { buildSheet } from "./sheet";

interface Build {
  classes: [string, number][];
  race?: string;
  abilities?: Partial<Character["abilityBase"]>;
  extras?: string[];
  items?: (string | Partial<InvItem>)[];
}
const character = (b: Build): Character => ({
  ...newCharacter(),
  abilityMethod: "manual",
  abilityBase: { strength: 10, dexterity: 10, constitution: 10, intelligence: 10, wisdom: 10, charisma: 10, ...b.abilities },
  classes: b.classes.map(([classId, level]) => ({ classId, level })),
  race: b.race,
  extras: b.extras ?? [],
  inventory: (b.items ?? []).map(
    (x, i) => ({ uid: `u${i}`, qty: 1, equipped: true, attuned: true, ...(typeof x === "string" ? { id: x } : x) }) as InvItem,
  ),
});
const at = (reg: ARegistry, b: Build) => {
  const r = resolve(character(b), reg);
  const sh = buildSheet(r);
  const line = (name: string) => sh.attacksCarried.find((a) => a.name === name);
  return {
    r,
    sh,
    ac: sh.ac.value,
    speed: (kind: string) => sh.otherSpeeds.find((x) => x.kind.toLowerCase().startsWith(kind))?.value ?? 0,
    line,
    hit: (name: string) => {
      const l = line(name);
      return l && `${l.bonus} ${l.damage} ${l.damageType}`;
    },
    /** What the rules check says of the armor class: its own calculation must agree with the sheet's. */
    acFindings: checkCharacter(r, sh, [])
      .filter((f) => f.rule === "Armor class")
      .map((f) => f.detail),
  };
};
const FIGHTER = (b: Omit<Build, "classes"> = {}): Build => ({ classes: [["ID_5ET_CLASS_PHB_FIGHTER", 1]], ...b });

describe("a body in armor, on the free rules", () => {
  const reg = loadContentSet("", "srd");

  it("a shield gives nothing without training in the 2024 rules, and still 2 in the 2014 rules", () => {
    const wizard = (phb: string, items: Build["items"]) => at(reg, { classes: [[`ID_5ET_CLASS_${phb}_WIZARD`, 1]], items });
    const flagged = (x: ReturnType<typeof at>) =>
      checkCharacter(x.r, x.sh, []).some((f) => f.rule === "Wearing armor without training" && /shield/i.test(f.detail));
    const now = wizard("XPHB", ["ID_5ET_ITEM_XPHB_SHIELD"]);
    expect(now.ac).toBe(10);
    expect(now.sh.ac.parts.join(" ")).toMatch(/no training/);
    expect(now.acFindings).toEqual([]);
    expect(flagged(now)).toBe(true);
    // Its enchantment is the shield's too, whether the item is a +1 one or the +1 was set on it.
    const plus = wizard("XPHB", ["ID_5ET_ITEM_XDMG_1_SHIELD", "ID_5ET_ITEM_XDMG_RING_OF_PROTECTION"]);
    expect(plus.ac).toBe(11);
    expect(plus.acFindings).toEqual([]);
    const set = wizard("XPHB", [{ id: "ID_5ET_ITEM_XPHB_SHIELD", magic: 2 }]);
    expect(set.ac).toBe(10);
    expect(set.acFindings).toEqual([]);
    const old = wizard("PHB", ["ID_5ET_ITEM_PHB_SHIELD"]);
    expect(old.ac).toBe(12);
    expect(flagged(old)).toBe(true);
    // With training from any class or feature it counts, as before.
    expect(at(reg, { classes: [["ID_5ET_CLASS_XPHB_FIGHTER", 1]], items: ["ID_5ET_ITEM_XPHB_SHIELD"] }).ac).toBe(12);
    expect(at(reg, { classes: [["ID_5ET_CLASS_XPHB_CLERIC", 1]], items: ["ID_5ET_ITEM_XDMG_1_SHIELD"] }).ac).toBe(13);
  });

  it("Defense and Archery of both editions count once, and a style beside another feature's bonus adds", () => {
    const both = ["ID_5ET_OPT_PHB_DEFENSE", "ID_5ET_FEAT_XPHB_DEFENSE"].filter((id) => reg.get(id));
    expect(both.length).toBe(2);
    expect(at(reg, FIGHTER({ extras: both, items: ["ID_5ET_ITEM_PHB_CHAIN_MAIL"] })).ac).toBe(17);
    const archery = ["ID_5ET_OPT_PHB_ARCHERY", "ID_5ET_FEAT_XPHB_ARCHERY"];
    expect(at(reg, FIGHTER({ extras: archery, items: ["ID_5ET_ITEM_PHB_LONGBOW"] })).line("Longbow")!.bonus).toBe(2 + 2);
    expect(at(reg, FIGHTER({ extras: [...archery, ...both], items: ["ID_5ET_ITEM_PHB_CHAIN_MAIL"] })).acFindings).toEqual([]);
  });

  it("a Monk's Flurry of Blows and Empowered Strike have the Unarmed Strike's numbers, in armor too", () => {
    const monk = (items: Build["items"]) =>
      at(reg, { classes: [["ID_5ET_CLASS_XPHB_MONK", 6]], abilities: { strength: 13, dexterity: 16 }, items });
    for (const items of [[], ["ID_5ET_ITEM_XPHB_LEATHER_ARMOR"], ["ID_5ET_ITEM_XPHB_SHIELD"]]) {
      const x = monk(items);
      const [bonus, damage] = items.length ? [1 + 3, "2"] : [3 + 3, "1d8+3"];
      for (const name of ["Unarmed Strike", "Flurry of Blows", "Empowered Strike"])
        expect([name, x.line(name)!.bonus, x.line(name)!.damage]).toEqual([name, bonus, damage]);
    }
    expect(monk([]).line("Empowered Strike")!.damageType).toBeTruthy();
  });

  it("a Draconic Sorcerer's wings do not count what already raised the walking speed again", () => {
    const x = at(reg, { classes: [["ID_5ET_CLASS_PHB_SORCERER", 14], ["ID_5ET_CLASS_PHB_BARBARIAN", 5]], race: "ID_5ET_RACE_PHB_HUMAN", extras: ["ID_5ET_SF_PHB_DRACONIC_DRAGON_WINGS_142"] }); // prettier-ignore
    expect(x.sh.speed).toBe(40);
    expect(x.speed("fly")).toBe(40);
  });
});

const root = process.env.SOULFORGE_RULES ?? "";
describe.skipIf(!root)("a body in armor, on the full 5e.tools content", { timeout: 200_000 }, () => {
  const reg = root ? loadContentSet(root.startsWith("/") ? root : `${homedir()}/.soulforge-test`, "5etools") : (undefined as never);
  const LEATHER = "ID_5ET_ITEM_PHB_LEATHER_ARMOR";
  const CHAIN = "ID_5ET_ITEM_PHB_CHAIN_MAIL";
  const PLATE = "ID_5ET_ITEM_PHB_PLATE_ARMOR";
  const BREASTPLATE = "ID_5ET_ITEM_PHB_BREASTPLATE";
  const SHIELD = "ID_5ET_ITEM_PHB_SHIELD";

  it("the 2014 Monk's caught missile uses the 2014 Martial Arts die, and its own damage in armor", () => {
    const monk = (level: number, items: Build["items"] = []) =>
      at(reg, { classes: [["ID_5ET_CLASS_PHB_MONK", level]], abilities: { dexterity: 16 }, items }).line("Redirect")!;
    // PHB 2014, the Monk table: d4, d6 from 5th, d8 from 11th, d10 from 17th.
    expect([3, 5, 11, 17].map((l) => monk(l).damage)).toEqual(["1d4+3", "1d6+3", "1d8+3", "1d10+3"]);
    const armored = monk(5, ["ID_5ET_ITEM_PHB_LEATHER_ARMOR"]);
    expect(armored.bonus).toBe(3 + 3);
    expect(armored.damage).toBe("");
    expect(armored.notes).toMatch(/missile's own damage \+3/);
  });

  it.each([
    // The species' own formula at Dexterity 10 (the Loxodon's adds Constitution).
    ["ID_5ET_RACE_VGM_LIZARDFOLK", 13],
    ["ID_5ET_RACE_MPMM_LIZARDFOLK", 13],
    ["ID_5ET_RACE_LR_LOCATHAH", 12],
    ["ID_5ET_RACE_GGR_LOXODON", 12],
  ])("%s uses natural armor where worn armor gives less", (race, base) => {
    const x = (items: Build["items"], extras: string[] = []) => at(reg, FIGHTER({ race, items, extras }));
    const bare = x([]).ac;
    expect(bare).toBeGreaterThanOrEqual(base);
    expect(x([LEATHER]).ac).toBe(bare);
    expect(x([LEATHER]).sh.ac.parts.join(" ")).toMatch(/Natural Armor \d+ \(in Leather Armor\)/);
    expect(x([LEATHER, SHIELD]).ac).toBe(bare + 2);
    // An enchantment of the armor counts with that armor only.
    expect(x([{ id: LEATHER, magic: 1 }]).ac).toBe(Math.max(bare, 12 + (bare - base)));
    expect(x(["ID_5ET_ITEM_DMG_1_LEATHER_ARMOR", "ID_5ET_ITEM_DMG_RING_OF_PROTECTION"]).ac).toBe(Math.max(bare, 12) + 1);
    // Defense: armor is worn all the same.
    expect(x([LEATHER], ["ID_5ET_OPT_PHB_DEFENSE"]).ac).toBe(bare + 1);
    // Better armor is what counts.
    expect(x([PLATE]).ac).toBe(18);
    for (const items of [[LEATHER], [LEATHER, SHIELD], ["ID_5ET_ITEM_DMG_1_LEATHER_ARMOR"], [{ id: LEATHER, magic: 1 }], [PLATE]])
      expect(x(items).acFindings).toEqual([]);
  });

  it("the 2017 Tortle has AC 17 in any armor, and an unarmored formula still ends with armor", () => {
    const tortle = (items: Build["items"]) => at(reg, FIGHTER({ race: "ID_5ET_RACE_TTP_TORTLE", items }));
    for (const items of [[], [LEATHER], [PLATE], ["ID_5ET_ITEM_DMG_1_PLATE_ARMOR"]]) {
      expect(tortle(items).ac).toBe(17);
      expect(tortle(items).acFindings).toEqual([]);
    }
    expect(tortle([PLATE, SHIELD]).ac).toBe(19);
    // "While you aren't wearing armor", or "if you are wearing no armor": the Autognome, the Thri-kreen, a Barbarian.
    expect(at(reg, FIGHTER({ race: "ID_5ET_RACE_AAG_AUTOGNOME", items: [LEATHER] })).ac).toBe(11);
    expect(at(reg, FIGHTER({ race: "ID_5ET_RACE_AAG_THRI_KREEN", items: [LEATHER] })).ac).toBe(11);
  });

  it("a Dance Bard's Unarmored Defense ends with a shield, as Dazzling Footwork says", () => {
    const bard = (items: Build["items"]) =>
      at(reg, {
        classes: [["ID_5ET_CLASS_XPHB_BARD", 5]],
        abilities: { strength: 8, dexterity: 16, charisma: 16 },
        extras: ["ID_5ET_SF_XPHB_DANCE_DAZZLING_FOOTWORK_32", "ID_5ET_SF_XPHB_DANCE_UNARMORED_DEFENSE_32", "ID_5ET_SF_XPHB_DANCE_BARDIC_DAMAGE_32", "ID_5ET_PROFICIENCY_ARMOR_SHIELDS"], // prettier-ignore
        items,
      });
    const strikes = (x: ReturnType<typeof at>) => x.sh.attacksCarried.filter((a) => a.name === "Unarmed Strike").map((a) => a.damage);
    expect(bard([]).ac).toBe(16);
    expect(strikes(bard([]))).toEqual(["1", "1d8+3"]);
    expect(bard(["ID_5ET_ITEM_XPHB_SHIELD"]).ac).toBeLessThanOrEqual(15);
    for (const items of [["ID_5ET_ITEM_XPHB_SHIELD"], ["ID_5ET_ITEM_XPHB_LEATHER_ARMOR"]]) expect(strikes(bard(items))).toEqual(["1"]);
  });

  it.each([
    // species, subrace, kind, speed, still there in: light, medium, heavy
    ["ID_5ET_RACE_EEPC_AARAKOCRA", "fly", 50, false],
    ["ID_5ET_RACE_MPMM_AARAKOCRA", "fly", 30, false],
    ["ID_5ET_RACE_MPMM_FAIRY", "fly", 30, false],
    ["ID_5ET_RACE_WBTW_FAIRY", "fly", 30, false],
    ["ID_5ET_RACE_LFL_FAERIE", "fly", 30, false],
    ["ID_5ET_RACE_SCC_OWLIN", "fly", 30, false],
    ["ID_5ET_RACE_PSA_AVEN", "fly", 30, false],
    ["ID_5ET_RACE_PSX_SIREN", "fly", 30, false],
    ["ID_5ET_RACE_PSZ_KOR", "climb", 30, true],
    // The 2014 Dungeon Master's Guide's says nothing of armor.
    ["ID_5ET_RACE_DMG_AARAKOCRA", "fly", 50, "always"],
  ] as const)("%s in armor: %s %i", (race, kind, speed, medium) => {
    const inArmor = (item?: string) => at(reg, FIGHTER({ race, abilities: { strength: 15 }, items: item ? [item] : [] })).speed(kind);
    expect(inArmor()).toBe(speed);
    expect(inArmor(LEATHER)).toBe(speed);
    expect(inArmor(BREASTPLATE)).toBe(medium ? speed : 0);
    expect(inArmor(PLATE)).toBe(medium === "always" ? speed : 0);
  });
  it("the winged Tiefling flies in medium armor and not in heavy; the Ixalan Goblin has no Grit and climbs in light", () => {
    const sub = (race: string, id: string, items: Build["items"]) =>
      at(reg, FIGHTER({ race, extras: [id], abilities: { strength: 15 }, items }));
    const winged = (items: Build["items"]) => sub("ID_5ET_RACE_PHB_TIEFLING", "ID_5ET_SUBRACE_SCAG_TIEFLING_VARIANT_WINGED", items);
    expect([[], [BREASTPLATE], [CHAIN]].map((i) => winged(i).speed("fly"))).toEqual([30, 30, 0]);
    const goblin = (id: string, items: Build["items"] = []) => sub("ID_5ET_RACE_PSZ_GOBLIN", id, items);
    const ixalan = goblin("ID_5ET_SUBRACE_PSX_GOBLIN_IXALAN");
    expect(ixalan.r.active.some((a) => a.el.name === "Grit")).toBe(false);
    expect(ixalan.sh.ac.parts.join(" ")).not.toMatch(/Grit/);
    expect(ixalan.sh.defenses.resistances).toEqual([]);
    expect([[LEATHER], [BREASTPLATE]].map((i) => goblin("ID_5ET_SUBRACE_PSX_GOBLIN_IXALAN", i).speed("climb"))).toEqual([25, 0]);
    const grotag = goblin("ID_5ET_SUBRACE_PSZ_GOBLIN_ZENDIKAR_GROTAG_TRIBE");
    expect(grotag.sh.ac.parts.join(" ")).toMatch(/Grit/);
    expect(grotag.sh.defenses.resistances).toEqual(["fire", "psychic"]);
  });

  describe("the species' own unarmed strikes", () => {
    const five = (race: string, extras: string[] = [], items: Build["items"] = []) =>
      at(reg, { classes: [["ID_5ET_CLASS_PHB_FIGHTER", 5]], race, extras, items, abilities: { strength: 14, constitution: 16 } });
    it("each has its line, with the damage its book gives", () => {
      expect(five("ID_5ET_RACE_DMG_AARAKOCRA").hit("Talons")).toBe("5 1d4+2 slashing");
      // An Unarmed Strike (Strength) whose damage is Constitution's.
      expect(five("ID_5ET_RACE_RHW_DHAMPIR").hit("Vampiric Bite")).toBe("5 1d4+3 piercing");
      expect(five("ID_5ET_RACE_VRGR_DHAMPIR").hit("Vampiric Bite")).toBe("6 1d4+3 piercing");
      const naga = five("ID_5ET_RACE_PSA_NAGA");
      const mod = naga.sh.abilities.find((a) => a.id === "strength")!.mod;
      expect(naga.hit("Bite")).toBe(`${3 + mod} 1d4+${mod} piercing`);
      expect(naga.hit("Constrict")).toBe(`${3 + mod} 1d6+${mod} bludgeoning`);
      expect(five("ID_5ET_RACE_EFA_SHIFTER", ["ID_5ET_RACEVERSION_EFA_SHIFTER_LONGTOOTH"]).hit("Shifting")).toBe("5 1d6+2 piercing");
      const simic = five("ID_5ET_RACE_GGR_SIMIC_HYBRID", ["ID_5ET_RACE_GGR_SIMIC_HYBRID_T_ANIMAL_ENHANCEMENT_CHOICE_GRAPPLING_APPENDAGE"]);
      expect(simic.hit("Grappling Appendage")).toMatch(/^5 1d6\+2 bludgeoning$/);
    });
    it("the fangs are the Longtooth's and not the other shifters'", () => {
      const eb = (n: string) => five("ID_5ET_RACE_ERLW_SHIFTER", [`ID_5ET_SUBRACE_ERLW_SHIFTER_${n}`]).line("Shifting Feature");
      expect(eb("LONGTOOTH")?.damage).toMatch(/^1d6/);
      for (const n of ["BEASTHIDE", "SWIFTSTRIDE", "WILDHUNT"]) expect(eb(n)).toBeUndefined();
    });
    it("a Monk's Martial Arts and what adds to unarmed strikes count on them, in no armor only", () => {
      const monk = (level: number, items: Build["items"] = []) =>
        at(reg, { classes: [["ID_5ET_CLASS_PHB_MONK", level]], race: "ID_5ET_RACE_VGM_TABAXI", abilities: { dexterity: 16 }, items });
      const dex = monk(11).sh.abilities.find((a) => a.id === "dexterity")!.mod;
      expect(monk(1).hit("Cat's Claws")).toBe(`${2 + dex} 1d4+${dex} slashing`);
      expect(monk(11).hit("Cat's Claws")).toBe(`${4 + dex} 1d8+${dex} slashing`);
      expect(monk(11, [LEATHER]).hit("Cat's Claws")).toBe("4 1d4 slashing");
      expect(monk(11, ["ID_5ET_ITEM_XDMG_1_WRAPS_OF_UNARMED_POWER"]).line("Cat's Claws")!.bonus).toBe(
        monk(11, ["ID_5ET_ITEM_XDMG_1_WRAPS_OF_UNARMED_POWER"]).line("Unarmed Strike")!.bonus,
      );
    });
  });

  describe("the 2025 Armorer", () => {
    const PLANS = "ID_5ET_PLAN_REPLICATE_MAGIC_ITEM_B_";
    const armorer = (level: number, model: string) => {
      const ch = character({ classes: [["ID_5ET_CLASS_EFA_ARTIFICER", level]], abilities: { intelligence: 16 } });
      let c = ch;
      for (let i = 0; i < 4; i++) {
        const s = resolve(c, reg).slots.find(
          (x) => !x.chosen.length && x.options.some((o) => /ARTIFICER_ARMORER$|ARMOR_MODEL_3_CHOICE/.test(o.id)),
        );
        if (!s) break;
        const want = s.options.find((o) => /ARTIFICER_ARMORER$/.test(o.id) || o.id.endsWith(`_CHOICE_${model}`));
        if (!want) break;
        c = { ...c, selections: { ...c.selections, [s.key]: [want.id] } };
      }
      return c;
    };
    const hit = (level: number, model: string, name: string) => {
      const l = buildSheet(resolve(armorer(level, model), reg)).attacksCarried.find((a) => a.name === name)!;
      return `${l.bonus} ${l.damage}`;
    };
    it("Improved Arsenal adds 1 at level 9, and the dice grow at 15", () => {
      expect([3, 8, 9, 14, 15].map((l) => hit(l, "DREADNAUGHT", "Force Demolisher"))).toEqual([
        "5 1d10+3",
        "6 1d10+3",
        "8 1d10+4",
        "9 1d10+4",
        "9 2d6+4",
      ]);
      expect([8, 9, 15].map((l) => hit(l, "GUARDIAN", "Thunder Pulse"))).toEqual(["6 1d8+3", "8 1d8+4", "9 1d10+4"]);
      expect([8, 9, 15].map((l) => hit(l, "INFILTRATOR", "Lightning Launcher"))).toEqual(["6 1d6+3", "8 1d6+4", "9 2d6+4"]);
    });
    it("learns one more plan at level 9, an armor or a shield, and the class's own choices keep their keys", () => {
      const slots = (level: number) => resolve(armorer(level, "GUARDIAN"), reg).slots.filter((s) => /^Magic Item Plan/.test(s.rule.name));
      const extra = (level: number) => slots(level).find((s) => s.rule.name === "Magic Item Plan (Armor)");
      expect(extra(8)).toBeUndefined();
      const nine = extra(9)!;
      expect(nine.rule.number).toBe(1);
      const open = nine.options.filter((o) => !nine.blocked.has(o.id)).map((o) => o.id);
      for (const n of ["XDMG_1_ARMOR", "XDMG_1_SHIELD", "XDMG_SENTINEL_SHIELD", "EFA_REPULSION_SHIELD"]) expect(open).toContain(PLANS + n);
      for (const n of ["XDMG_BAG_OF_HOLDING", "XDMG_1_WEAPON", "XDMG_2_ARMOR", "XDMG_RING_OF_MIND_SHIELDING"])
        expect(open).not.toContain(PLANS + n);
      expect(slots(9).filter((s) => s !== nine && s.rule.name === "Magic Item Plans").length).toBe(2);
      const late = extra(14)!;
      expect(late.options.filter((o) => !late.blocked.has(o.id)).map((o) => o.id)).toEqual(
        expect.arrayContaining([PLANS + "XDMG_2_ARMOR", PLANS + "XDMG_ARMOR_OF_RESISTANCE", PLANS + "XDMG_ELVEN_CHAIN"]),
      );
    });
  });

  it("the Fathomless warlock's tentacle deals 2d8 from level 10 of the class", () => {
    const hit = (level: number) =>
      at(reg, { classes: [["ID_5ET_CLASS_PHB_WARLOCK", level]], abilities: { charisma: 16 }, extras: ["ID_5ET_SF_TCE_FATHOMLESS_TENTACLE_OF_THE_DEEPS_11"] }).line("Tentacle of the Deeps")!.damage; // prettier-ignore
    expect([hit(9), hit(10)].map((d) => d.slice(0, 3))).toEqual(["1d8", "2d8"]);
  });
});
