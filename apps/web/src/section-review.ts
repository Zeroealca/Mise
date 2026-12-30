import { normalizeName } from "@mise/validation";

export function looksLikeHeading(value: string) {
  const name = value.trim();
  return /[:：]$|^#{1,6}\s|^\*\*.+\*\*$|^para (?:la|el|los|las)\s/iu.test(name);
}

export function sectionMatch(value: string, titles: string[]) {
  return titles.some((title) => normalizeName(title) === normalizeName(value));
}
