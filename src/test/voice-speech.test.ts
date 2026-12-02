import { afterEach, describe, expect, it, vi } from "vitest";
import { chunkSpeech, speak, stopSpeak } from "@/lib/voice";

class FakeUtterance {
  text: string;
  lang = "";
  voice: SpeechSynthesisVoice | null = null;
  pitch = 1;
  rate = 1;
  onend: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(text: string) {
    this.text = text;
  }
}

function stubSpeech() {
  const speakMock = vi.fn();
  const cancelMock = vi.fn();
  vi.stubGlobal("SpeechSynthesisUtterance", FakeUtterance);
  vi.stubGlobal("speechSynthesis", {
    cancel: cancelMock,
    speak: speakMock,
    getVoices: () => [],
  });
  return { speakMock, cancelMock };
}

afterEach(() => {
  stopSpeak();
  vi.unstubAllGlobals();
});

describe("assistant speech", () => {
  it("splits long Arabic answers into speakable chunks", () => {
    const chunks = chunkSpeech(Array.from({ length: 30 }, () => "هذه جملة جزائرية للاختبار.").join(" "));

    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.every((chunk) => chunk.length <= 180)).toBe(true);
    expect(chunks.join(" ")).toContain("جملة جزائرية");
  });

  it("queues every chunk and reports when the final chunk ends", () => {
    const { speakMock } = stubSpeech();
    const onEnd = vi.fn();
    const text = Array.from({ length: 30 }, () => "هذه جملة جزائرية للاختبار.").join(" ");

    expect(speak(text, onEnd)).toBe(true);
    expect(speakMock.mock.calls.length).toBeGreaterThan(1);
    const utterances = speakMock.mock.calls.map(([utterance]) => utterance as FakeUtterance);
    expect(utterances.every((utterance) => utterance.text.length <= 180)).toBe(true);

    utterances.at(-1)!.onend?.();
    expect(onEnd).toHaveBeenCalledTimes(1);
  });

  it("resets the previous reply when another starts or speech stops", () => {
    stubSpeech();
    const firstEnd = vi.fn();
    const secondEnd = vi.fn();

    speak("الرد الأول", firstEnd);
    speak("الرد الثاني", secondEnd);
    expect(firstEnd).toHaveBeenCalledTimes(1);
    expect(secondEnd).not.toHaveBeenCalled();

    stopSpeak();
    expect(secondEnd).toHaveBeenCalledTimes(1);
  });
});
