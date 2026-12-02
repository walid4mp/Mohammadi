import { describe, expect, it } from "vitest";
import { readTextStream } from "@/lib/stream-text";

function streamOf(chunks: Uint8Array[]) {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk);
      controller.close();
    },
  });
}

describe("readTextStream", () => {
  it("coalesces rapid chunks and always publishes the final text", async () => {
    const encoder = new TextEncoder();
    const chunks = Array.from({ length: 10 }, (_, i) => encoder.encode(`جزء ${i} `));
    const updates: string[] = [];

    const result = await readTextStream(streamOf(chunks), (text) => updates.push(text), 1000);

    expect(result).toBe(chunks.map((_, i) => `جزء ${i} `).join(""));
    expect(updates.at(-1)).toBe(result);
    expect(updates.length).toBeLessThan(chunks.length);
  });

  it("preserves Arabic characters split across network chunks", async () => {
    const bytes = new TextEncoder().encode("سلام عليكم");
    const updates: string[] = [];

    const result = await readTextStream(
      streamOf([bytes.slice(0, 3), bytes.slice(3, 7), bytes.slice(7)]),
      (text) => updates.push(text),
      1000,
    );

    expect(result).toBe("سلام عليكم");
    expect(updates.at(-1)).toBe("سلام عليكم");
  });
});
