const MENTION = /(?:^|[\s("'`[])\/([A-Za-z0-9][A-Za-z0-9._-]*)(?![A-Za-z0-9._/-])/gm;

export const skillMentions = (text: string, siblings: readonly string[], self: string): string[] => {
  const known = new Set(siblings);
  const names = [...text.matchAll(MENTION)].map((match) => (match[1] ?? "").replace(/\.+$/, ""));
  return [...new Set(names.filter((name) => name !== self && known.has(name)))].sort();
};
