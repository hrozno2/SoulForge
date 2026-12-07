/**
 * A skill's name as the books print it, from its lower-case id: "sleight of hand" is "Sleight of Hand". Seven places
 * each capitalised every word on their own and wrote "Sleight Of Hand" (play-test, 2026-12-07).
 */
export const skillName = (id: string): string =>
  id.replace(/\b\w+/g, (w, at: number) => (at > 0 && /^(of|and|the)$/.test(w) ? w : w[0].toUpperCase() + w.slice(1)));
