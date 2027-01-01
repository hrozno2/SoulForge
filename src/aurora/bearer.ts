/**
 * What an item's bonus may ask of its bearer that no choice of the build answers: an alignment or a faith, which the
 * player writes freely in the character's details, and a deed the item itself waits for (a switch on the item).
 * A detail that is empty or not plainly one of the nine alignments (or a part of one) answers nothing: the bonus then
 * stays in the item's text (owner's decision, January 2027).
 */
import type { Character } from "./character";

/** Met when the item that asks is unlocked: its bearer did what the item's text waits for (`InvItem.unlocked`). */
export const ITEM_UNLOCKED = "ID_INTERNAL_ITEM_UNLOCKED";
const ALIGNED = "ID_INTERNAL_ALIGNMENT_";
const NINE = "ID_ALIGNMENT_";
const WORSHIPS = "ID_INTERNAL_WORSHIPS_";

type Order = "lawful" | "neutral" | "chaotic";
type Moral = "good" | "neutral" | "evil";
export interface Alignment {
  order?: Order;
  moral?: Moral;
}

const SHORT: Record<string, string> = {
  lg: "lawful good",
  ng: "neutral good",
  cg: "chaotic good",
  ln: "lawful neutral",
  n: "neutral",
  tn: "neutral",
  cn: "chaotic neutral",
  le: "lawful evil",
  ne: "neutral evil",
  ce: "chaotic evil",
};

/** The alignment a free text plainly names, or the one side of it ("Good"); anything else names none. */
export function alignmentOf(text: unknown): Alignment {
  if (typeof text !== "string") return {};
  const plain = text
    .toLowerCase()
    .replace(/[\s_-]+/g, " ")
    .trim()
    .replace(/\.$/, "");
  const said = Object.hasOwn(SHORT, plain) ? SHORT[plain] : plain;
  if (/^(?:true )?neutral$/.test(said)) return { order: "neutral", moral: "neutral" };
  const two = /^(lawful|neutral|chaotic) (good|neutral|evil)$/.exec(said);
  if (two) return { order: two[1] as Order, moral: two[2] as Moral };
  if (said === "good" || said === "evil") return { moral: said };
  if (said === "lawful" || said === "chaotic") return { order: said };
  return {};
}

const nameId = (name: string) =>
  name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/['’]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^_|_$/g, "");

/** The gods a free text names, whole names only: "Thassa, god of the sea" is Thassa. */
export function faithsOf(text: unknown): string[] {
  if (typeof text !== "string" || /^\s*n\/a\s*$/i.test(text)) return [];
  return text
    .split(/[,;/()&]|\band\b/i)
    .map(nameId)
    .filter((x) => x && !/^(?:NONE|NO|NOT|UNKNOWN)(?:_|$)/.test(x));
}

/** The requirement an item's words put on its bearer. */
export const alignmentNeed = (words: string): string => {
  const a = words.toLowerCase().trim();
  return a.includes(" ") ? `${NINE}${nameId(a)}` : `${ALIGNED}${nameId(a)}`;
};
export const faithNeed = (god: string): string => `${WORSHIPS}${nameId(god)}`;

/** Whether the character's own details answer this requirement id; undefined when it is not one of these. */
export function bearerHas(id: string, ch: Pick<Character, "info">): boolean | undefined {
  if (id.startsWith(ALIGNED) || id.startsWith(NINE)) {
    const { order, moral } = alignmentOf(ch.info?.alignment);
    const want = id.slice(id.startsWith(ALIGNED) ? ALIGNED.length : NINE.length).toLowerCase();
    if (id.startsWith(ALIGNED)) return want === order || want === moral;
    return !!order && !!moral && want === (order === "neutral" && moral === "neutral" ? "neutral" : `${order}_${moral}`);
  }
  if (id.startsWith(WORSHIPS)) return faithsOf(ch.info?.deity).includes(id.slice(WORSHIPS.length));
  return undefined;
}

/** What of the character's details the build's numbers can depend on: part of what a settled level is kept under. */
export const bearerKey = (ch: Pick<Character, "info">): [Alignment, string[]] => [
  alignmentOf(ch.info?.alignment),
  faithsOf(ch.info?.deity),
];

/** Whether a requirement asks for an alignment or a faith. */
export const asksBearer = (req: string | undefined): boolean => !!req && /\bID_(?:INTERNAL_)?ALIGNMENT_|\bID_INTERNAL_WORSHIPS_/.test(req);

/** These ids in words, for a line that says what is missing. */
export function bearerNeedName(id: string): string | undefined {
  const words = (x: string) => x.toLowerCase().replace(/_/g, " ");
  if (id.startsWith(ALIGNED)) return `${words(id.slice(ALIGNED.length))} alignment`;
  if (id.startsWith(NINE)) return `${words(id.slice(NINE.length))} alignment`;
  if (id.startsWith(WORSHIPS)) return `worship of ${words(id.slice(WORSHIPS.length)).replace(/(^|\s)[a-z]/g, (c) => c.toUpperCase())}`;
  return undefined;
}
