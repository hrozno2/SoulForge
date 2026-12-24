import type { Character } from "../aurora/character";
import type { SetCharacter } from "./Slots";
import { ConditionIcon } from "./conditionIcons";
import { CONDITIONS, MAX_EXHAUSTION, conditionText, exhaustionText, type RulesEdition } from "./conditions";

/** Conditions with what each does, and the exhaustion level, by the character's rules. Rolls read these automatically. */
export function ConditionsPanel({ ch, set, rules = "2024" }: { ch: Character; set: SetCharacter; rules?: RulesEdition }) {
  const ex = ch.play.exhaustion ?? 0;
  const toggle = (c: string) =>
    set((x) => ({
      ...x,
      play: { ...x.play, conditions: x.play.conditions.includes(c) ? x.play.conditions.filter((y) => y !== c) : [...x.play.conditions, c] },
    }));
  const setEx = (n: number) => set((x) => ({ ...x, play: { ...x.play, exhaustion: Math.max(0, Math.min(MAX_EXHAUSTION, n)) } }));
  return (
    <>
      <p className="muted">
        Rolls on the Play tab apply these: advantage and disadvantage, automatic failures and what exhaustion does. The roll card says why.
      </p>
      <div className="cond-grid">
        {CONDITIONS.map((c) => {
          const on = ch.play.conditions.includes(c);
          return (
            <button
              key={c}
              className={on ? "cond-tile on" : "cond-tile"}
              aria-pressed={on}
              aria-describedby={`tip-${c}`}
              onClick={() => toggle(c)}
            >
              <ConditionIcon name={c} size={26} />
              <span>{c}</span>
              <span id={`tip-${c}`} role="tooltip" className="cond-tip">
                <b>{c}</b>
                {conditionText(c, rules)}
              </span>
            </button>
          );
        })}
      </div>
      <div className="row exhaustion-row">
        <ConditionIcon name="Exhaustion" size={22} />
        <b>Exhaustion</b>
        <span className="stepper">
          <button aria-label="Lower exhaustion" onClick={() => setEx(ex - 1)} disabled={ex === 0}>
            −
          </button>
          <output aria-live="polite">{ex}</output>
          <button aria-label="Raise exhaustion" onClick={() => setEx(ex + 1)} disabled={ex === MAX_EXHAUSTION}>
            +
          </button>
        </span>
        <small className="muted">{exhaustionText(ex, rules)}</small>
      </div>
      {ch.play.conditions.length > 0 && (
        <ul className="condition-notes">
          {ch.play.conditions.map((c) => (
            <li key={c}>
              <b>{c}.</b> {conditionText(c, rules)}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
