import { describe, expect, it } from "vitest";
import { parseRichText } from "./parseRichText";

const blocks = [{ type: "paragraph", content: [{ type: "text", text: "Call", styles: {} }] }];
const paragraph = (text: string) => [{ type: "paragraph", content: [{ type: "text", text, styles: {} }] }];

describe("parseRichText", () => {
  it.each([undefined, null, "", '""', "[]", "null", '"[]"'])("%s is empty", (value) => {
    expect(parseRichText(value)).toBeUndefined();
  });

  it("returns the blocks of clean JSON", () => {
    expect(parseRichText(JSON.stringify(blocks))).toEqual(blocks);
  });

  it("unwraps JSON encoded twice", () => {
    expect(parseRichText(JSON.stringify(JSON.stringify(blocks)))).toEqual(blocks);
  });

  it.each(['Chiamare "Rossi"', "123", "true", '{"a":1}', "[1,2]", '["a"]', "[[]]"])(
    "%s becomes one paragraph with that text",
    (value) => {
      expect(parseRichText(value)).toEqual(paragraph(value));
    },
  );

  it("a plain text encoded as JSON becomes one paragraph with the text", () => {
    expect(parseRichText(JSON.stringify("Call\nRossi"))).toEqual(paragraph("Call\nRossi"));
  });
});
