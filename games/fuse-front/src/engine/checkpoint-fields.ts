export const tuple = (raw: unknown, length: number): unknown[] | undefined =>
  Array.isArray(raw) && raw.length === length ? raw : undefined;
export function list<T>(
  raw: unknown,
  max: number,
  item: (each: unknown) => T | undefined,
): T[] | undefined {
  if (!Array.isArray(raw) || raw.length > max) return;
  const out: T[] = [];
  for (const each of raw) {
    const value = item(each);
    if (value === undefined) return;
    out.push(value);
  }
  return out;
}
export const ascending = <T>(items: readonly T[], key: (item: T) => number) =>
  items.every(
    (item, index) => index === 0 || key(item) > key(items[index - 1]!),
  );
