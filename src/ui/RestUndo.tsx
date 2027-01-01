/**
 * A rest acts at once, and a message then offers Undo (the rules of what it puts back: src/aurora/restUndo.ts). The
 * offer lives here, above the tabs, so it is the same in Play and on Export; it is never saved.
 */
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import type { Character } from "../aurora/character";
import { canUndoRest, offerOf, restChanged, undoRest, type RestKind, type RestOffer } from "../aurora/restUndo";
import { t } from "../i18n";
import type { SetCharacter } from "./Slots";

type TakeRest = (kind: RestKind, rest: (c: Character) => Character) => void;
interface Said {
  what: "taken" | "undone";
  kind: RestKind;
  /** The character it was said about. */
  id: string;
}
interface RestUndo {
  takeRest: TakeRest;
  said: Said | null;
  offer: RestOffer | undefined;
  undo: () => void;
  close: () => void;
}
const Context = createContext<RestUndo | null>(null);

/** Rests in a row that can be taken back, one at a time. */
const KEPT = 10;
/** How long a message with nothing to press stays. */
const SHOWN_MS = 6000;

export function RestUndoProvider({
  id,
  ch,
  set,
  held,
  onRest,
  children,
}: {
  id: string;
  ch: Character;
  set: SetCharacter;
  /** This window does not save the character (it is open in another one): nothing is offered. */
  held: boolean;
  onRest?: () => void;
  children: ReactNode;
}) {
  const [offers, setOffers] = useState<RestOffer[]>([]);
  const [said, setSaid] = useState<Said | null>(null);
  const pressed = useRef<Element | null>(null);
  const last = offers.at(-1);
  const offer = last && canUndoRest(ch, id, last) ? last : undefined;
  // An offer that ended is over, also if the character later happens to look the same again.
  const ended = !!last && !offer;
  useEffect(() => {
    if (!ended) return;
    setOffers([]);
    setSaid(null);
  }, [ended]);

  /** The message goes: a player who was on one of its buttons is put back on the rest's own. */
  const close = () => {
    if (document.activeElement?.closest(".rest-notice") && pressed.current instanceof HTMLElement) pressed.current.focus();
    setOffers([]);
    setSaid(null);
  };
  const closeRef = useRef(close);
  useEffect(() => {
    closeRef.current = close;
  });
  useEffect(() => {
    if (!said || last) return;
    const timer = window.setTimeout(() => closeRef.current(), SHOWN_MS);
    return () => window.clearTimeout(timer);
  }, [said, last]);

  const takeRest: TakeRest = (kind, rest) => {
    pressed.current = document.activeElement;
    onRest?.();
    // Worked out once, here: a long rest rolls for some charges, and React may run an updater twice.
    const after = rest(ch);
    // A change still on its way to the screen is rested with, not lost; the offer then no longer fits and ends.
    set((c) => (c.play === ch.play && c.resources === ch.resources ? { ...c, play: after.play, resources: after.resources } : rest(c)));
    const next = offerOf(kind, id, ch, after);
    if (restChanged(next)) setOffers([...(offer ? offers : []), next].slice(-KEPT));
    // A second tap that brought nothing back: the first rest's message and its Undo stay.
    else if (offer) return;
    setSaid({ what: "taken", kind, id });
  };
  const undo = () => {
    if (!offer) return;
    if (offers.length === 1) close();
    set((c) => undoRest(c, id, offer));
    setOffers(offers.slice(0, -1));
    setSaid({ what: "undone", kind: offer.kind, id });
  };

  const shown = !held && !ended && said?.id === id ? said : null;
  return <Context.Provider value={{ takeRest, said: shown, offer: held ? undefined : offer, undo, close }}>{children}</Context.Provider>;
}

/** Takes a rest and offers to undo it; without the provider the rest is taken all the same. */
export function useTakeRest(set: SetCharacter): TakeRest {
  const undo = useContext(Context);
  return undo ? undo.takeRest : (_kind, rest) => set(rest);
}

const SAID: Record<Said["what"], Record<RestKind, string>> = {
  taken: { short: "Short rest taken.", long: "Long rest taken." },
  undone: { short: "Short rest undone.", long: "Long rest undone." },
};
const NAME: Record<RestKind, string> = { short: "Short rest", long: "Long rest" };

/** The message about the last rest. Its status region is always there, so a screen reader hears what arrives in it. */
export function RestNotice() {
  const undo = useContext(Context);
  if (!undo) return null;
  const { said, offer } = undo;
  return (
    <div role="status">
      {said && (
        <div className="notice-toast noprint rest-notice">
          <span>
            {t(SAID[said.what][said.kind])}
            {said.what === "undone" && offer && ` ${t("The rest before it can be undone too.")}`}
          </span>
          {offer && (
            <button className="primary" aria-label={`${t("Undo")}: ${t(NAME[offer.kind])}`} onClick={undo.undo}>
              {t("Undo")}
            </button>
          )}
          <button className="notice-x" aria-label={t("Close")} onClick={undo.close}>
            ×
          </button>
        </div>
      )}
    </div>
  );
}
