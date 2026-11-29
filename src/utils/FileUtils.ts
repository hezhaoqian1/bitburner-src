export function downloadContentAsFile(content: BlobPart, filename: string): void {
  if (
    typeof document === "undefined" ||
    typeof document.createElement !== "function" ||
    typeof URL === "undefined" ||
    typeof URL.createObjectURL !== "function"
  ) {
    return;
  }
  const blob = new Blob([content]);
  const anchorElement = document.createElement("a");
  const url = URL.createObjectURL(blob);
  anchorElement.href = url;
  anchorElement.download = filename;
  anchorElement.click();
  setTimeout(function () {
    if (typeof URL !== "undefined" && typeof URL.revokeObjectURL === "function") {
      URL.revokeObjectURL(url);
    }
  }, 0);
}
