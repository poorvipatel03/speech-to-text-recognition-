import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import type { TranscriptSegment } from '@/src/types';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatDuration(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;
  return [hours, minutes, seconds].map((n) => String(n).padStart(2, '0')).join(':');
}

export function formatHumanDuration(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  if (safe < 60) return `${safe}s`;
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;
  if (hours > 0) return `${hours}h ${minutes}m`;
  return seconds > 0 ? `${minutes}m ${seconds}s` : `${minutes}m`;
}

export function formatDate(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(date);
}

export function formatDateTime(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(date);
}

export function countWordsAndChars(text: string): { wordCount: number; characterCount: number } {
  const trimmed = text.trim();
  if (!trimmed) {
    return { wordCount: 0, characterCount: 0 };
  }
  const words = trimmed.split(/\s+/).filter(Boolean);
  return {
    wordCount: words.length,
    characterCount: text.length,
  };
}

function formatSrtTimestamp(seconds: number): string {
  const safe = Math.max(0, seconds);
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = Math.floor(safe % 60);
  const ms = Math.round((safe - Math.floor(safe)) * 1000);
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
}

export function generateSrt(segments: TranscriptSegment[]): string {
  const finalSegments = segments.filter((s) => s.text.trim().length > 0);
  if (finalSegments.length === 0) return '';
  return finalSegments
    .map((seg, index) => {
      const start = formatSrtTimestamp(seg.startTime);
      const end = formatSrtTimestamp(Math.max(seg.endTime, seg.startTime + 0.5));
      return `${index + 1}\n${start} --> ${end}\n${seg.text.trim()}\n`;
    })
    .join('\n');
}

export function downloadTextFile(filename: string, content: string, mimeType = 'text/plain;charset=utf-8'): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

export function formatLanguageLabel(code?: string): string {
  if (!code || code === 'auto') return 'Auto-detected';
  const normalized = code.toLowerCase();
  const map: Record<string, string> = {
    en: 'English',
    'en-us': 'English (US)',
    'en-in': 'English (India)',
    hi: 'Hindi',
    'hi-in': 'Hindi',
    'hi-en': 'Hindi + English',
    'en-hi': 'English + Hindi',
    multilingual: 'Multilingual',
    es: 'Spanish',
    fr: 'French',
    de: 'German',
    ja: 'Japanese',
  };
  return map[normalized] || code.toUpperCase();
}
