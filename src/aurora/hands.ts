/** A character has two hands: what is wielded or carried in them cannot add up to more. */
import type { Character, InvItem } from "./character";
import type { AElement } from "./types";
import type { ARegistry } from "./registry";
import { needsAttunement } from "./engine";

export const HANDS = 2;

export const isShieldEl = (el?: AElement): boolean =>
  !!el && el.type === "Armor" && (el.setters.armor?.value.toLowerCase() === "shield" || /shield/i.test(el.name));

/**
 * What one worn suit or shield is worth: its own armor class, its magic, and the Dexterity it lets count. The magic of
 * one that is not attuned yet, and needs it, gives nothing.
 */
function armorWorth(it: InvItem, el: AElement, dex: number): number {
  const counts =
    needsAttunement(el) && !it.attuned ? /^ac:(?:armored:armor|shield)$/i : /^ac:(?:armored:armor|armored:enhancement|shield|misc)$/i;
  const own = el.rules.reduce(
    (n, r) => (r.kind === "stat" && !r.equipped && counts.test(r.name) ? n + (Number(r.value) || 0) : n),
    it.magic ?? 0,
  );
  if (isShieldEl(el)) return own;
  const kind = el.setters.armor?.value.toLowerCase();
  const cap = el.setters["dexterity max"]?.value ?? (kind === "heavy" ? 0 : kind === "medium" ? 2 : undefined);
  return own + (cap === undefined ? dex : Number(cap) === 0 ? 0 : Math.min(Number(cap) || 0, dex));
}

/**
 * The suit of armor and the shield that count. A creature wears one suit and wields one shield at a time (both Player's
 * Handbooks); a saved or imported character may hold two of a kind equipped, and then the better one counts and the
 * others (`spare`, by uid) give nothing, instead of their armor classes adding up.
 */
export function wornArmor(
  ch: Pick<Character, "inventory" | "abilityBase">,
  reg: ARegistry,
): { body?: InvItem; shield?: InvItem; spare: Set<string> } {
  const dex = Math.floor(((ch.abilityBase.dexterity ?? 10) - 10) / 2);
  const best = (shield: boolean) => {
    const all = ch.inventory
      .filter((i) => i.equipped && i.id && reg.get(i.id)?.type === "Armor" && isShieldEl(reg.get(i.id)) === shield)
      .map((i) => ({ i, worth: armorWorth(i, reg.get(i.id)!, dex) }));
    const top = all.length > 1 ? all.reduce((a, b) => (b.worth > a.worth ? b : a)) : all[0];
    return { top: top?.i, rest: all.filter((x) => x !== top).map((x) => x.i.uid) };
  };
  const body = best(false);
  const shield = best(true);
  return { body: body.top, shield: shield.top, spare: new Set([...body.rest, ...shield.rest]) };
}

/** How many hands an item takes while equipped: 0 for anything not held. */
export function handsFor(it: InvItem, el?: AElement): number {
  if (!el) return 0;
  if (isShieldEl(el)) return 1;
  if (el.type !== "Weapon") return 0;
  const twoByRule = /twohand/i.test(el.setters.slot?.value ?? "") || el.supports.some((t) => /TWO.?HANDED/i.test(t));
  return twoByRule || (it.twoHanded && !!el.setters.versatile) ? HANDS : 1;
}

export function handsUsed(inv: InvItem[], reg: ARegistry): number {
  return inv.reduce((n, i) => n + (i.equipped && i.id ? handsFor(i, reg.get(i.id)) : 0), 0);
}

export interface HandsResult {
  inventory: InvItem[];
  /** Names of things put away to make room. */
  dropped: string[];
}

/** Frees hands for `uid` by putting away the other held items, oldest first, until it fits. */
function makeRoom(inv: InvItem[], uid: string, reg: ARegistry): HandsResult {
  const out = inv.map((i) => ({ ...i }));
  const me = out.find((i) => i.uid === uid)!;
  const need = handsFor(me, me.id ? reg.get(me.id) : undefined);
  const dropped: string[] = [];
  if (!need) return { inventory: out, dropped };
  const others = () => out.filter((i) => i.uid !== uid && i.equipped && i.id && handsFor(i, reg.get(i.id)) > 0);
  const used = () => others().reduce((n, i) => n + handsFor(i, reg.get(i.id)), 0);
  while (used() + need > HANDS) {
    const next = others()[0];
    if (!next) break;
    next.equipped = false;
    next.twoHanded = false;
    dropped.push(reg.get(next.id)?.name ?? next.custom?.name ?? "item");
  }
  return { inventory: out, dropped };
}

/** Equip or put away an item, dropping whatever no longer fits in two hands. Only one suit of armor and one shield at a time still applies. */
export function toggleEquip(inv: InvItem[], uid: string, reg: ARegistry): HandsResult {
  const it = inv.find((i) => i.uid === uid);
  if (!it) return { inventory: inv, dropped: [] };
  const el = it.id ? reg.get(it.id) : undefined;
  const want = !it.equipped;
  const next = inv.map((i) => {
    if (i.uid === uid) return { ...i, equipped: want, twoHanded: want ? i.twoHanded : false };
    const other = i.id ? reg.get(i.id) : undefined;
    if (want && el?.type === "Armor" && other?.type === "Armor" && isShieldEl(el) === isShieldEl(other)) return { ...i, equipped: false };
    return i;
  });
  if (!want) return { inventory: next, dropped: [] };
  return makeRoom(next, uid, reg);
}

/** Grip a versatile weapon with both hands, which puts everything else in the hands away. */
export function setTwoHanded(inv: InvItem[], uid: string, on: boolean, reg: ARegistry): HandsResult {
  const next = inv.map((i) => (i.uid === uid ? { ...i, twoHanded: on } : i));
  return on ? makeRoom(next, uid, reg) : { inventory: next, dropped: [] };
}
