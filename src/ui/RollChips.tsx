import { useMemo } from "react";
import { requestRoll } from "./Dice";
import { parseRollInfo, scaleDamage, upcastOf, type DcContext } from "./rollInfo";

const sign = (n: number) => (n >= 0 ? `+${n}` : String(n));
const SHORT: Record<string, string> = {
  Strength: "STR",
  Dexterity: "DEX",
  Constitution: "CON",
  Intelligence: "INT",
  Wisdom: "WIS",
  Charisma: "CHA",
};

type SpellCtx = {
  level: number;
  castLevel: number;
  characterLevel: number;
  /** What the character always adds to this spell's damage rolls (Agonizing Blast, Potent Spellcasting). */
  damageBonus?: number;
};
const plus = (expr: string, n: number | undefined) => (n ? `${expr}${sign(n)}` : expr);

/** The dice a spell asks for when it is cast, ready to roll: the attack, then damage and healing, scaled to the slot used. */
export function spellRolls(
  name: string,
  html: string,
  ctx: DcContext,
  attackBonus: number | undefined,
  spell: SpellCtx,
): { label: string; expr: string; opts?: { kind: "attack" } }[] {
  const info = parseRollInfo(html, ctx);
  const out: { label: string; expr: string; opts?: { kind: "attack" } }[] = [];
  if (info.attack === "spell" && attackBonus !== undefined)
    out.push({ label: `${name} attack`, expr: `1d20${attackBonus >= 0 ? "+" : ""}${attackBonus}`, opts: { kind: "attack" } });
  for (const d of info.damage)
    out.push({
      label: `${name} ${d.type || "damage"}`,
      expr: plus(
        scaleDamage(d.expr, {
          cantrip: spell.level === 0,
          cantripScaling: info.cantripScaling,
          characterLevel: spell.characterLevel,
          castLevel: spell.castLevel,
          spellLevel: spell.level,
          upcast: upcastOf(info, d),
        }),
        spell.damageBonus,
      ),
    });
  // Healing rises with the slot as damage does (a 2024 Cure Wounds at 2nd level is 4d8).
  for (const h of info.healing)
    out.push({
      label: `${name} healing`,
      expr: scaleDamage(h, {
        cantrip: spell.level === 0,
        cantripScaling: info.cantripScaling,
        characterLevel: spell.characterLevel,
        castLevel: spell.castLevel,
        spellLevel: spell.level,
        upcast: info.upcast,
      }),
    });
  return out;
}

/**
 * The rolls a spell, feature or item calls for: attack, damage or healing dice, saving throws with their DC.
 * Everything is read from the description, so it shows only what the text names.
 */
export function RollChips({
  name,
  html,
  ctx,
  attackBonus,
  spell,
}: {
  name: string;
  html: string;
  ctx: DcContext;
  /** To-hit bonus for text that names a spell attack. */
  attackBonus?: number;
  spell?: SpellCtx;
}) {
  const info = useMemo(() => parseRollInfo(html, ctx), [html, ctx]);
  const attack = info.attack === "spell" && attackBonus !== undefined ? attackBonus : undefined;
  const dmg = info.damage.map((d) => ({
    ...d,
    expr: spell
      ? plus(
          scaleDamage(d.expr, {
            cantrip: spell.level === 0,
            cantripScaling: info.cantripScaling,
            characterLevel: spell.characterLevel,
            castLevel: spell.castLevel,
            spellLevel: spell.level,
            upcast: upcastOf(info, d),
          }),
          spell.damageBonus,
        )
      : d.expr,
  }));
  const heal = info.healing.map((h) =>
    spell
      ? scaleDamage(h, {
          cantrip: spell.level === 0,
          cantripScaling: info.cantripScaling,
          characterLevel: spell.characterLevel,
          castLevel: spell.castLevel,
          spellLevel: spell.level,
          upcast: info.upcast,
        })
      : h,
  );
  if (attack === undefined && !dmg.length && !heal.length && !info.saves.length) return null;
  return (
    <div className="roll-chips-row">
      {attack !== undefined && (
        <button
          className="roll-chip atk"
          onClick={() => requestRoll(`${name} attack`, `1d20${attack >= 0 ? "+" : ""}${attack}`, undefined, { kind: "attack" })}
        >
          Attack {sign(attack)}
        </button>
      )}
      {dmg.map((d, i) => (
        <button key={i} className="roll-chip dmg" onClick={() => requestRoll(`${name} ${d.type || "damage"}`, d.expr)}>
          {d.expr}
          {d.type ? ` ${d.type}` : " damage"}
        </button>
      ))}
      {heal.map((h, i) => (
        <button key={`h${i}`} className="roll-chip heal" onClick={() => requestRoll(`${name} healing`, h)}>
          Heal {h}
        </button>
      ))}
      {info.saves.map((s) => {
        // A spell's save is against the caster's spell save DC, whether or not its text says so (Infestation:
        // "a Constitution saving throw"; Entangle: "against your spell save DC").
        const dc = s.dc ?? (spell ? ctx.spellDc : undefined);
        return (
          <span key={s.ability} className="roll-chip save" title={`${s.ability} saving throw`}>
            {dc !== undefined ? `DC ${dc} ` : ""}
            {SHORT[s.ability]} save
          </span>
        );
      })}
    </div>
  );
}
