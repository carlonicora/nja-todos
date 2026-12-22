function isBlocks(value: unknown): value is any[] {
  return (
    Array.isArray(value) && value.every((block) => block !== null && typeof block === "object" && !Array.isArray(block))
  );
}

/** Reads a stored rich-text value for `rehydrate()`: the blocks, or undefined when it is empty. JSON encoded
 *  more than once is unwrapped; anything that is not a blocks array (an old plain-text note) becomes one
 *  paragraph with its text, so it shows instead of breaking the record and its list.
 *  Approved exception to 06-blocknote "CRITICAL RULES" 6: it runs only while a record is read, never on a save. The editor
 *  shows the converted paragraph, and the next save of the notes stores it as clean blocks. */
export function parseRichText(value: unknown): any[] | undefined {
  let current = value;
  let text = "";

  while (typeof current === "string") {
    text = current;
    if (text.trim() === "") return undefined;
    try {
      current = JSON.parse(text);
    } catch {
      break;
    }
  }

  if (current === undefined || current === null) return undefined;
  if (isBlocks(current)) return current.length > 0 ? current : undefined;
  return [{ type: "paragraph", content: [{ type: "text", text: text || JSON.stringify(current), styles: {} }] }];
}
