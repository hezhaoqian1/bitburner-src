import { makeSerializable } from "../utils/GenericReviver";
import { Generic_fromJSON, type IReviverValue, isReviverObject } from "../utils/JSONReviver";

export class FileMetadata {
  /** Time of Access */
  public atime: number;
  /** Time of Modification */
  public mtime: number;
  /** Time of Birth (creation) */
  public btime: number;

  /** Create a FileMetadata with everything set to the current time */
  constructor() {
    const now = Date.now();
    this.atime = now;
    this.mtime = now;
    this.btime = now;
  }

  /** Change metadata to reflect a read just happened */
  read() {
    this.atime = Date.now();
  }

  /** Change metadata to reflect a write just happened */
  edit() {
    this.mtime = Date.now();
  }

  /** Get a plain version of this object */
  plain() {
    return {
      atime: this.atime,
      mtime: this.mtime,
      btime: this.btime,
    };
  }

  static jsonReviver(value: IReviverValue): FileMetadata {
    if (!isReviverObject(value.data)) {
      return null as unknown as FileMetadata;
    }
    const meta = Generic_fromJSON(FileMetadata, value.data, FileMetadata.includedKeys);
    const now = Date.now();
    const sanitizeTime = (t: unknown): number => {
      if (typeof t !== "number" || !Number.isFinite(t) || t < 0) {
        return now;
      }
      return t === 0 ? 0 : t;
    };
    meta.atime = sanitizeTime(meta.atime);
    meta.mtime = sanitizeTime(meta.mtime);
    meta.btime = sanitizeTime(meta.btime);
    return meta;
  }

  static includedKeys = ["atime", "mtime", "btime"] as const;
}

makeSerializable("FileMetadata", FileMetadata);
