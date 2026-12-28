// Who is on this phone's own map while the family is hidden on it. It changes nothing for anybody else. Pure, tested in Node.
type One = { id: string; sos?: { ended: number | null } };

// always: this phone's own person, whoever needs help, and whoever was tapped or is on the way to
export const shownOn = <T extends One>(people: T[], hidden: boolean, always: (string | null | undefined)[]): T[] =>
  hidden ? people.filter((p) => p.sos?.ended === null || always.includes(p.id)) : people;
