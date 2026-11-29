/**
 * E1.3: a player's own move of one character from Aurora's content to 5e.tools. The dialog works the move out first
 * and shows what it would do: what changes and why, what 5e.tools has no version of (kept as text), what was chosen
 * for the player, what is theirs to decide. Only then does it make the 5e.tools copy; the original stays as it is.
 */
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import type { Character } from "../aurora/character";
import type { ARegistry } from "../aurora/registry";
import type { MoveResult } from "../engine/migrateReport";

export { isAuroraElement, usesAurora } from "../aurora/auroraLeft";

type State = { kind: "working"; step: string } | { kind: "ready"; res: MoveResult } | { kind: "failed"; why: string };

function List({ title, items, note }: { title: string; items: string[]; note?: string }) {
  if (!items.length) return null;
  return (
    <section>
      <h3>
        {title} ({items.length})
      </h3>
      {note && <p className="muted">{note}</p>}
      <ul>
        {items.map((x, i) => (
          <li key={i}>{x}</li>
        ))}
      </ul>
    </section>
  );
}

export function MoveDialog({
  id,
  ch,
  reg,
  onCopy,
  onClose,
}: {
  /** The character's id in the library: the content kept with it is found by it. */
  id: string;
  ch: Character;
  /** The content as loaded: with Aurora's (the test app), or without it (the release app: the dialog reads it). */
  reg: ARegistry;
  /**
   * Saves the moved character and opens it. `replace`: it takes the original's place, which goes to Recently deleted
   * (Chris 2026-11-28: no duplicates to delete by hand); else it is a copy beside the original.
   */
  onCopy: (moved: Character, replace: boolean) => Promise<void>;
  onClose: () => void;
}) {
  const [state, setState] = useState<State>({ kind: "working", step: "Reading 5e.tools content on its own..." });
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const { moveAndCompare } = await import("../engine/migrateReport");
        const { ensureRulesRef, rulesRef } = await import("../aurora/rulesRefStore");
        await ensureRulesRef().catch(() => undefined);
        const { fiveToolsRegistry, readingFor } = await import("./readingContent");
        const { lacking: lacks } = await import("../aurora/keptContent");
        const cutOff = lacks(ch, reg).length > 0;
        // What the moved character is built on: 5e.tools' content and the player's own, without Aurora's. With no
        // 5e.tools files added that is what the app has loaded (the free rules), where the character is cut off from
        // its own content anyway.
        const five = await fiveToolsRegistry().catch((e) => {
          if (!cutOff) throw e;
          return reg;
        });
        if (!live) return;
        // The original is read on the content it was built on: as loaded (the test app), else on the files still on
        // this computer (Aurora's), else on the content kept with the character at its last save.
        const { missingContent } = await import("../aurora/cardFacts");
        let both = reg;
        // Known by name only (nothing of its content here, nothing kept with it): rebuilt from its names.
        let namesOnly = false;
        if (cutOff) {
          setState({ kind: "working", step: "Reading the content the character was built on..." });
          const read = await readingFor([{ id, data: ch }], reg);
          if (!live) return;
          if (read && !missingContent(ch, read).length) both = read;
          else {
            const { namesFor } = await import("./readingContent");
            const byName = await namesFor([{ id, data: ch }], reg);
            if (!live) return;
            const unknown = missingContent(ch, byName ?? read ?? reg);
            if (!byName || unknown.length)
              throw new Error(`nothing on this computer knows ${unknown.join(" or ")}, and nothing was kept with the character.`);
            both = byName;
            namesOnly = true;
          }
        }
        setState({ kind: "working", step: "Working out the move..." });
        await new Promise((ok) => setTimeout(ok, 0));
        const res = moveAndCompare(ch, both, five, rulesRef() ?? [], { namesOnly });
        const noVersion = missingContent(res.migration.ch, five);
        if (noVersion.length)
          throw new Error(
            `the loaded content has no version of ${noVersion.join(" or ")}. Close this and use "Put its content back" instead: the character then opens as it was built.`,
          );
        if (live) setState({ kind: "ready", res: { ...res, name: ch.name } });
      } catch (e) {
        if (live) setState({ kind: "failed", why: (e as Error).message });
      }
    })();
    return () => {
      live = false;
    };
  }, [id, ch, reg]);

  const make = async (replace: boolean) => {
    if (state.kind !== "ready") return;
    setSaving(true);
    try {
      const { moveNote } = await import("../engine/migrateReport");
      // Under its own name (Chris 2026-11-28): "(5e.tools)" on every name told the player nothing they needed.
      await onCopy({ ...state.res.migration.ch, name: ch.name, importReport: moveNote(state.res) }, replace);
    } catch (e) {
      setState({ kind: "failed", why: (e as Error).message });
      setSaving(false);
    }
  };

  const res = state.kind === "ready" ? state.res : undefined;
  const m = res?.migration;
  return createPortal(
    <div className="modal-back" onClick={onClose}>
      <div className="modal-page themed move-dialog" role="dialog" aria-label="Move to 5e.tools" onClick={(e) => e.stopPropagation()}>
        <button className="modal-close" onClick={onClose} aria-label="Close">
          ×
        </button>
        <h2>Move {ch.name || "this character"} to 5e.tools</h2>
        <p className="muted">
          This rebuilds the character on 5e.tools' content, under the same name. Updating puts the version from before in Recently deleted
          on Home, where it can be restored for 30 days; "Keep both" leaves it in your library beside the new one.
        </p>
        {state.kind === "working" && <p role="status">{state.step}</p>}
        {state.kind === "failed" && (
          <p role="alert" className="warn">
            The move could not be worked out: {state.why}
          </p>
        )}
        {res && m && (
          <>
            {!res.changed.length && !res.dropped.length && !res.unavailable.length && (
              <p>The sheet comes out the same: every number, feature, spell and item.</p>
            )}
            {m.speciesSwitched && (
              <p>
                The species becomes {m.speciesSwitched.to}: 5e.tools files {m.speciesSwitched.from} under it.
              </p>
            )}
            <List title="What changes on the sheet" items={res.changed} />
            <List title="Why some things differ" items={res.explained} note="Where 5e.tools follows the book and Aurora's files did not." />
            <List
              title="Not on the sheet any more"
              items={[...res.dropped, ...res.unavailable].filter((x, i, a) => a.indexOf(x) === i)}
              note="5e.tools has no version of these. Their text is kept in the copy's notes."
            />
            <List title="Kept as text" items={m.textKept.map((x) => `${x.name} (${x.type})`)} />
            <List title="Gear kept as custom items" items={m.customItems} />
            <List title="Your picks kept where 5e.tools has no choice for them" items={m.kept} />
            <List title="Chosen for you" items={m.filled} note="Choices 5e.tools asks that Aurora did not. Change them on Build." />
            <List title="Yours to decide" items={m.decisions.map((d) => d.what)} note="On Build, after the move." />
            <List title="Picks the 5e.tools rules rule out, kept as you made them" items={m.againstRules} />
            <List title="Rules to check" items={res.rules} />
            <p className="muted">All of this is also written into the copy's import notes.</p>
          </>
        )}
        <div className="levelup-foot">
          <button onClick={onClose}>Cancel</button>
          <button
            onClick={() => make(false)}
            disabled={!res || saving}
            title="The updated character is added; the one from before stays as it is"
          >
            Keep both
          </button>
          <button className="primary" onClick={() => make(true)} disabled={!res || saving}>
            {saving ? "Updating..." : "Update this character"}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
