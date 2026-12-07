import { makeSerializable } from "../utils/GenericReviver";
import type { IReviverValue } from "../utils/JSONReviver";
// Versions of js builtin classes that can be converted to and from JSON for use in save files

export class JSONSet<T> extends Set<T> {
  jsonReplacer(): IReviverValue {
    return { ctor: "JSONSet", data: Array.from(this) };
  }
  static jsonReviver(value: IReviverValue): JSONSet<unknown> {
    if (!Array.isArray(value.data)) {
      console.error("Invalid data passed to JSONSet.jsonReviver(). Value:", value);
      return new JSONSet();
    }
    return new JSONSet(value.data);
  }
  static includedKeys = makeSerializable("JSONSet", JSONSet);
}

export class JSONMap<K, __V> extends Map<K, __V> {
  jsonReplacer(): IReviverValue {
    return { ctor: "JSONMap", data: Array.from(this) };
  }

  static jsonReviver(value: IReviverValue): JSONMap<unknown, unknown> {
    if (!Array.isArray(value.data)) {
      console.error("Invalid data passed to JSONMap.jsonReviver(). Value:", value);
      return new JSONMap();
    }
    const validEntries: [unknown, unknown][] = [];
    for (const item of value.data) {
      if (!Array.isArray(item) || item.length !== 2) {
        console.error("Invalid entry passed to JSONMap.jsonReviver(). Entry:", item);
        continue;
      }
      validEntries.push([item[0], item[1]]);
    }
    return new JSONMap(validEntries);
  }

  static includedKeys = makeSerializable("JSONMap", JSONMap);
}
