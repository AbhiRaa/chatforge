import type { SSEChunk } from '../types';

export function createSSEParser(onChunk: (chunk: SSEChunk) => void): (text: string) => void {
  let buffer = '';

  return (text: string) => {
    buffer += text;
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || !trimmed.startsWith('data: ')) continue;

      const json = trimmed.slice(6);
      try {
        const parsed = JSON.parse(json) as SSEChunk;
        onChunk(parsed);
      } catch {
        // skip malformed chunks
      }
    }
  };
}

export async function readSSEStream(
  response: Response,
  onChunk: (chunk: SSEChunk) => void,
  signal?: AbortSignal,
): Promise<void> {
  const body = response.body;
  if (!body) throw new Error('Response body is null');

  const reader = body.getReader();
  const decoder = new TextDecoder();
  const parse = createSSEParser(onChunk);

  try {
    while (true) {
      if (signal?.aborted) {
        reader.cancel();
        return;
      }

      const { done, value } = await reader.read();
      if (done) break;

      parse(decoder.decode(value, { stream: true }));
    }
    // flush remaining
    parse(decoder.decode());
  } finally {
    reader.releaseLock();
  }
}
