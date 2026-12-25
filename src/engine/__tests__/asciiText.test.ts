import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  decodeTextSharePayload,
  encodeTextSharePayload,
  renderAsciiText,
} from "../asciiText";

describe("renderAsciiText", () => {
  it("renders preset-style messages in 5-row blocks", () => {
    const art = renderAsciiText("HI", { styleId: "classic" });
    const lines = art.split("\n");
    assert.equal(lines.length, 5);
    assert.ok(lines[0]!.includes("#"));
    assert.ok(lines[2]!.includes("%")); // middle row gradient
  });

  it("supports the heart glyph and hearts style with a border", () => {
    const art = renderAsciiText("I ♥ YOU", { styleId: "hearts", border: true });
    const lines = art.split("\n");
    assert.equal(lines.length, 7); // border top + 5 rows + border bottom
    assert.ok(lines[0]!.startsWith("♥"));
    assert.ok(art.includes("♥"));
  });

  it("uses custom characters when requested", () => {
    const art = renderAsciiText("AB", { styleId: "custom", customChars: "@%" });
    assert.ok(art.includes("@"));
    assert.ok(art.includes("%"));
    assert.ok(!art.includes("#"));
  });

  it("uppercases lowercase input and renders unknown chars as fallback", () => {
    const lower = renderAsciiText("kirito", { styleId: "block" });
    const upper = renderAsciiText("KIRITO", { styleId: "block" });
    assert.equal(lower, upper);
    const fallback = renderAsciiText("~", { styleId: "classic" });
    assert.ok(fallback.split("\n").length === 5);
  });

  it("supports multi-line text", () => {
    const art = renderAsciiText("HAPPY\nBIRTHDAY", { styleId: "block" });
    assert.equal(art.split("\n").length, 10);
  });
});

describe("text share payload", () => {
  it("round-trips text, style, border, color and custom chars", () => {
    const encoded = encodeTextSharePayload({
      t: "I ♥ YOU",
      s: "custom",
      c: "@#",
      b: 1,
      col: "#e06c9f",
    });
    const decoded = decodeTextSharePayload(encoded);
    assert.deepEqual(decoded, {
      t: "I ♥ YOU",
      s: "custom",
      c: "@#",
      b: 1,
      col: "#e06c9f",
    });
  });

  it("rejects garbage payloads", () => {
    assert.equal(decodeTextSharePayload("not-valid!!!"), null);
    assert.equal(decodeTextSharePayload(""), null);
  });
});
