/** Read a streamed text response without re-rendering on every network chunk. */
export async function readTextStream(
  body: ReadableStream<Uint8Array>,
  onUpdate: (text: string) => void,
  intervalMs = 50,
): Promise<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let text = "";
  let timer: ReturnType<typeof setTimeout> | null = null;
  let lastEmit = 0;

  const emit = () => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    lastEmit = Date.now();
    onUpdate(text);
  };

  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      text += decoder.decode(value, { stream: true });
      const wait = intervalMs - (Date.now() - lastEmit);
      if (wait <= 0) emit();
      else if (timer === null) timer = setTimeout(emit, wait);
    }
    text += decoder.decode();
  } finally {
    if (timer !== null) clearTimeout(timer);
    onUpdate(text);
  }

  return text;
}
