import type { BaseServer } from "./Server/BaseServer";
import { makeSerializable } from "./utils/GenericReviver";
import { Generic_fromJSON, type IReviverValue, isReviverObject } from "./utils/JSONReviver";
import type { TextFilePath } from "./Paths/TextFilePath";
import { ContentFile } from "./Paths/ContentFile";
import { FileMetadata } from "./Paths/FileMetadata";

/** Represents a plain text file that is typically stored on a server. */
export class TextFile extends ContentFile {
  /** The full file name. */
  filename: TextFilePath;

  /** The content of the file. */
  text: string;

  // Shared interface on Script and TextFile for accessing content
  get content() {
    if (!(this.metadata instanceof FileMetadata)) {
      this.metadata = new FileMetadata();
    }
    this.metadata.read();
    return this.text;
  }
  set content(text: string) {
    if (!(this.metadata instanceof FileMetadata)) {
      this.metadata = new FileMetadata();
    }
    this.metadata.edit();
    this.text = text;
  }

  constructor(filename = "default.txt" as TextFilePath, txt = "") {
    super();
    this.filename = filename;
    this.text = txt;
  }

  deleteFromServer(server: BaseServer): boolean {
    if (!server.textFiles.has(this.filename)) return false;
    server.textFiles.delete(this.filename);
    return true;
  }

  static jsonReviver(value: IReviverValue): TextFile {
    if (!isReviverObject(value.data)) {
      return null as unknown as TextFile;
    }
    const textFile = Generic_fromJSON(TextFile, value.data, TextFile.includedKeys);
    if (typeof textFile.filename !== "string") {
      textFile.filename = "" as TextFilePath;
    }
    if (
      typeof value.data.filename !== "string" &&
      Object.hasOwn(value.data, "fn") &&
      typeof value.data.fn === "string"
    ) {
      textFile.filename = value.data.fn as TextFilePath;
    }
    if (typeof textFile.text !== "string") {
      textFile.text = "";
    }
    if (!(textFile.metadata instanceof FileMetadata)) {
      textFile.metadata = new FileMetadata();
    }
    return textFile;
  }

  static includedKeys = ["metadata", "filename", "text"] as const;
}

makeSerializable("TextFile", TextFile);
