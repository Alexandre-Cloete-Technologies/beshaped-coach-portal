/**
 * Up to two initials for an avatar: the first letter of the first two words that start with a letter, so
 * "Anna Client 01" is "AC" (not "AC0") and "Client Only" is "CO".
 */
export function initialsOf(name: string): string {
  const letters = name
    .trim()
    .split(/\s+/)
    .map((word) => word.match(/\p{L}/u)?.[0] ?? "")
    .filter(Boolean);
  return letters.slice(0, 2).join("").toUpperCase() || "?";
}
