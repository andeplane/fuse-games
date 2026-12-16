/** Accumulate words in two independent 32-bit lanes. */
class PlainHash {
  private a = 0x811c9dc5;
  private b = 0x9747b28c;
  private readonly view = new DataView(new ArrayBuffer(8));

  private word(w: number) {
    this.a = Math.imul(this.a ^ w, 0x01000193);
    this.b = Math.imul(this.b ^ w, 0x5bd1e995);
    this.b ^= this.b >>> 15;
  }

  private text(s: string) {
    this.word(s.length);
    for (let i = 0; i < s.length; i++) this.word(s.charCodeAt(i));
  }
  private number(v: number) {
    if (Number.isNaN(v)) return this.word(10);
    this.view.setFloat64(0, v === 0 ? 0 : v, true);
    this.word(1);
    this.word(this.view.getUint32(0, true));
    this.word(this.view.getUint32(4, true));
  }

  private fields(keys: string[], at: (key: string) => unknown) {
    const kept = keys.filter((k) => at(k) !== undefined);
    this.word(kept.length);
    for (const key of kept.sort()) {
      this.text(key);
      this.feed(at(key));
    }
  }

  private collection(v: unknown): void {
    if (v === null) return this.word(5);
    if (v instanceof Uint32Array) {
      this.word(6);
      this.word(v.length);
      for (let i = 0; i < v.length; i++) this.word(v[i]!);
      return;
    }
    if (Array.isArray(v) || ArrayBuffer.isView(v)) {
      const items = v as ArrayLike<unknown>;
      this.word(7);
      this.word(items.length);
      for (let i = 0; i < items.length; i++) this.feed(items[i]);
      return;
    }
    return this.keyed(v);
  }

  private keyed(v: unknown) {
    if (v instanceof Map) {
      this.word(8);
      const keys = [...v.keys()];
      if (!keys.every((k) => typeof k === "string"))
        throw new TypeError("not plain data: a map key");
      return this.fields(keys as string[], (k) => v.get(k));
    }
    if (
      typeof v === "object" &&
      v !== null &&
      Object.getPrototypeOf(v) === Object.prototype
    ) {
      const record = v as Record<string, unknown>;
      this.word(9);
      return this.fields(Object.keys(record), (k) => record[k]);
    }
    throw new TypeError(`not plain data: ${typeof v}`);
  }

  feed(v: unknown): void {
    switch (typeof v) {
      case "number":
        return this.number(v);
      case "boolean":
        return this.word(v ? 2 : 3);
      case "string":
        this.word(4);
        return this.text(v);
      default:
        return this.collection(v);
    }
  }

  finish() {
    const hex = (h: number) => (h >>> 0).toString(16).padStart(8, "0");
    return hex(this.a) + hex(this.b);
  }
}

/**
 * A 64-bit hash (16 hex characters) of plain data for the desync check: numbers by their IEEE bits (−0 as 0, which
 * MessagePack writes as the integer 0), booleans, strings, arrays, typed arrays, objects and maps in sorted key order,
 * so a field added to the room later is covered as it is. An undefined value counts as absent. Anything else (a
 * function, a symbol, a bigint, a class instance) throws.
 */
export function hashPlain(value: unknown): string {
  const hash = new PlainHash();
  hash.feed(value);
  return hash.finish();
}
