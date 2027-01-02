import { updateSettings, useSettings } from "./Settings";

/**
 * "Include the entire spellbook", beside the exports (C7.9, Chris 2026-10-29): ticked, sheets and spell cards list
 * every spell the character can prepare, the prepare boxes blank to mark each day and the sheet saying how many to
 * prepare; unticked, only the prepared spells. Files for Foundry and Roll20 follow it too (Chris 2027-01-02): every spell
 * is in them, today's prepared ones ticked. One setting, `allSpells`; spell cards follow it through `spellScopeOf`.
 */
export function SpellScope() {
  const all = useSettings().allSpells;
  return (
    <label
      className="check spell-scope"
      title="Ticked: every spell you can prepare. Sheets get blank boxes to mark each day; Foundry and Roll20 files have today's prepared spells ticked and the rest ready to tick there. Unticked: only today's prepared spells."
    >
      <input type="checkbox" checked={all} onChange={(e) => updateSettings({ allSpells: e.target.checked })} /> Include the entire spellbook
    </label>
  );
}

/** The spell cards' scope from the one setting. */
export const spellScopeOf = (allSpells: boolean): "all" | "prepared" => (allSpells ? "all" : "prepared");
