export function sanitizePlainText(input: string): string {
  // Strip ASCII control characters other than newline (\n), carriage return (\r), and tab (\t)
  return input.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '').trim();
}

export function computeTextMetrics(text: string): {
  wordCount: number;
  characterCount: number;
} {
  const cleaned = text.trim();
  if (!cleaned) {
    return { wordCount: 0, characterCount: 0 };
  }
  const wordCount = cleaned.split(/\s+/).filter(Boolean).length;
  return {
    wordCount,
    characterCount: cleaned.length,
  };
}
