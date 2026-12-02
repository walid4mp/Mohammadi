import { afterEach, describe, expect, it, vi } from "vitest";
import { startDictation } from "@/lib/voice";

class FakeRecognition {
  static instances: FakeRecognition[] = [];
  lang = "";
  continuous = false;
  interimResults = false;
  maxAlternatives = 1;
  onresult: ((event: unknown) => void) | null = null;
  onerror: ((event: unknown) => void) | null = null;
  onend: (() => void) | null = null;

  constructor() {
    FakeRecognition.instances.push(this);
  }
  start() {}
  stop() {
    this.onend?.();
  }
  abort() {}
  emit(results: unknown[], resultIndex = 0) {
    this.onresult?.({ results, resultIndex });
  }
}

function result(text: string, isFinal: boolean) {
  return { isFinal, 0: { transcript: text } };
}

afterEach(() => {
  FakeRecognition.instances = [];
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("voice dictation", () => {
  it("adds only changed results without repeating finalized speech", () => {
    vi.stubGlobal("SpeechRecognition", FakeRecognition);
    const updates: string[] = [];
    const stop = startDictation({
      onText: (finalText, interimText) => updates.push(finalText + interimText),
    });
    const rec = FakeRecognition.instances[0]!;

    rec.emit([result("واش ", true)]);
    rec.emit([result("واش ", true), result("راك", false)], 1);
    rec.emit([result("واش ", true), result("خويا", true)], 1);

    expect(updates).toEqual(["واش ", "واش راك", "واش خويا"]);
    stop?.();
  });

  it("restarts automatically after silence and stops only once", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("SpeechRecognition", FakeRecognition);
    const onEnd = vi.fn();
    const onError = vi.fn();
    const stop = startDictation({ onText: vi.fn(), onEnd, onError });
    const first = FakeRecognition.instances[0]!;

    first.onerror?.({ error: "no-speech" });
    first.onend?.();
    await vi.advanceTimersByTimeAsync(120);

    expect(FakeRecognition.instances).toHaveLength(2);
    expect(onError).not.toHaveBeenCalled();
    expect(onEnd).not.toHaveBeenCalled();

    stop?.();
    expect(onEnd).toHaveBeenCalledTimes(1);
  });
});
