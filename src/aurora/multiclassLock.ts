import type { Resolved } from "./engine";
import { reqCtx } from "./engine";
import { explainUnmet } from "./requirements";
import type { AElement } from "./types";

/** A class the character has under the same name as this one, from another book. */
export function classTwin(r: Resolved, cls: AElement): AElement | undefined {
  const name = cls.name.trim().toLowerCase();
  return r.character.classes
    .map((c) => r.reg.get(c.classId))
    .find((e): e is AElement => !!e && e.id !== cls.id && e.name.trim().toLowerCase() === name);
}

/**
 * Why a character cannot multiclass into a class yet, or undefined when it can.
 * The new class's own prerequisite comes first; then each class the character already has must also allow it.
 */
export function multiclassLock(r: Resolved, cls: AElement): string | undefined {
  if (!r.character.classes.length) return undefined;
  // The same class from another book (the 2014 Cleric for a 2024 Cleric) is no new class.
  const twin = classTwin(r, cls);
  if (twin) return `You already have ${twin.name} levels (${twin.source})`;
  const ctx = reqCtx(r);
  const nameOf = (id: string) => r.reg.get(id)?.name;
  const own = cls.multiclass && explainUnmet(cls.multiclass.requirements, ctx, nameOf);
  if (own) return cls.multiclass?.prerequisite ? `${own} (${cls.multiclass.prerequisite})` : own;
  for (const c of r.character.classes) {
    const el = r.reg.get(c.classId);
    const why = el?.multiclass && explainUnmet(el.multiclass.requirements, ctx, nameOf);
    if (why) return `Your ${el!.name}: ${why.charAt(0).toLowerCase()}${why.slice(1)}`;
  }
  return undefined;
}

/** The same, for a class by id. */
export function multiclassLockFor(r: Resolved, classId: string): string | undefined {
  const cls = r.reg.get(classId);
  return cls ? multiclassLock(r, cls) : undefined;
}
