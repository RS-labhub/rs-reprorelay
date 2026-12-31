/** Labels belong to the supplied record and do not imply current membership. */
export function participantLabels(subjects: readonly (string | null | undefined)[]): (subject: string | null | undefined) => string {
  const labels = new Map<string, string>();
  for (const subject of subjects) {
    if (subject && !labels.has(subject)) labels.set(subject, `Participant ${labels.size + 1}`);
  }
  return subject => subject ? labels.get(subject) ?? "Not recorded" : "Not recorded";
}
