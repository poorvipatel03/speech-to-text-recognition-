// @vitest-environment jsdom
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@/src/context/ThemeContext';
import { ToastProvider } from '@/src/context/ToastContext';
import { AuthProvider } from '@/src/context/AuthContext';
import LandingAuthPage from '@/src/pages/LandingAuthPage';
import WorkspacePage from '@/src/pages/WorkspacePage';
import { downsampleFloat32, float32ToPcm16Base64 } from '@/src/lib/audio';
import { countWordsAndChars, generateSrt } from '@/src/lib/utils';
import { detectTranscriptLanguage } from '../../server/providers/transcription.provider.ts';

function renderWithProviders(ui: React.ReactElement) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <ThemeProvider>
      <ToastProvider>
        <QueryClientProvider client={qc}>
          <AuthProvider>
            <MemoryRouter>{ui}</MemoryRouter>
          </AuthProvider>
        </QueryClientProvider>
      </ToastProvider>
    </ThemeProvider>
  );
}

describe('Audio & Utility Functions', () => {
  it('downsamples 48kHz Float32 audio to 16kHz and encodes Int16 PCM base64', () => {
    const input48k = new Float32Array(480).fill(0.5);
    const out16k = downsampleFloat32(input48k, 48000, 16000);
    expect(out16k.length).toBe(160);

    const b64 = float32ToPcm16Base64(out16k);
    const decoded = atob(b64);
    expect(decoded.length).toBe(320); // 160 samples * 2 bytes
  });

  it('generates valid SRT subtitles and computes accurate word/character counts', () => {
    const srt = generateSrt([
      {
        id: '1',
        text: 'Namaste, let us begin the demo.',
        startTime: 0,
        endTime: 2.5,
        isFinal: true,
        language: 'hi-en',
      },
    ]);
    expect(srt).toContain('00:00:00,000 --> 00:00:02,500');
    expect(srt).toContain('Namaste, let us begin the demo.');

    expect(countWordsAndChars('Hello duniya 123')).toEqual({
      wordCount: 3,
      characterCount: 16,
    });
  });

  it('detects Hindi, English, and Hindi-English code-switched text', () => {
    expect(detectTranscriptLanguage('नमस्ते दुनिया')).toBe('hi');
    expect(detectTranscriptLanguage('नमस्ते everyone let us start')).toBe('hi-en');
    expect(detectTranscriptLanguage('Kal meeting 10 baje hai')).toBe('hi-en');
    expect(detectTranscriptLanguage('Please review the architecture document')).toBe('en');
  });
});

describe('Frontend UI Interactions & Recording States', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(JSON.stringify({ error: 'Unauthorized' }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        })
      )
    );
  });

  it('validates login form, toggles password visibility, and switches to Create Account', async () => {
    renderWithProviders(<LandingAuthPage />);

    const signInButtons = screen.getAllByRole('button', { name: 'Sign in' });
    const signInSubmit = signInButtons.find((btn) => btn.getAttribute('type') === 'submit')!;
    expect(signInSubmit).toBeDefined();
    fireEvent.click(signInSubmit);

    await waitFor(() => {
      expect(screen.getByText('Enter a valid email address')).toBeInTheDocument();
    });

    const passwordInput = screen.getByLabelText('Password') as HTMLInputElement;
    expect(passwordInput.type).toBe('password');
    fireEvent.click(screen.getByRole('button', { name: 'Show password' }));
    expect(passwordInput.type).toBe('text');

    fireEvent.click(screen.getByRole('button', { name: 'Create Account' }));
    expect(screen.getByLabelText('Full name')).toBeInTheDocument();
  });

  it('handles microphone denial gracefully in WorkspacePage', async () => {
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: vi.fn().mockRejectedValue(new DOMException('Denied', 'NotAllowedError')),
      },
    });

    renderWithProviders(<WorkspacePage />);

    expect(screen.getByTestId('recording-timer')).toHaveTextContent('00:00:00');
    fireEvent.click(screen.getByRole('button', { name: /Start recording/i }));

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(/Microphone permission denied/i);
    });
  });

  it('displays streaming interim and finalized multilingual transcripts and supports clear confirmation', async () => {
    const trackStop = vi.fn();
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: vi.fn().mockResolvedValue({
          getTracks: () => [{ stop: trackStop }],
        }),
      },
    });

    class MockAudioContext {
      sampleRate = 16000;
      state = 'running';
      destination = {};
      audioWorklet = undefined;
      resume = vi.fn(async () => {});
      close = vi.fn(async () => {});
      createMediaStreamSource = vi.fn(() => ({ connect: vi.fn(), disconnect: vi.fn() }));
      createAnalyser = vi.fn(() => ({
        fftSize: 128,
        frequencyBinCount: 64,
        getByteFrequencyData: vi.fn(),
      }));
      createScriptProcessor = vi.fn(() => ({
        onaudioprocess: null,
        connect: vi.fn(),
        disconnect: vi.fn(),
      }));
    }
    vi.stubGlobal('AudioContext', MockAudioContext);

    let wsInstance: {
      readyState: number;
      onopen: (() => void) | null;
      onmessage: ((e: { data: string }) => void) | null;
      onclose: ((e: { code: number }) => void) | null;
      onerror: (() => void) | null;
      send: ReturnType<typeof vi.fn>;
      close: ReturnType<typeof vi.fn>;
    } | null = null;

    class MockWebSocket {
      static OPEN = 1;
      static CONNECTING = 0;
      readyState = 1;
      onopen: (() => void) | null = null;
      onmessage: ((e: { data: string }) => void) | null = null;
      onclose: ((e: { code: number }) => void) | null = null;
      onerror: (() => void) | null = null;
      send = vi.fn();
      close = vi.fn(() => {
        this.onclose?.({ code: 1000 });
      });
      constructor() {
        wsInstance = this;
        setTimeout(() => this.onopen?.(), 0);
      }
    }
    vi.stubGlobal('WebSocket', MockWebSocket);

    renderWithProviders(<WorkspacePage />);

    fireEvent.click(screen.getByRole('button', { name: /Start recording/i }));

    await waitFor(() => {
      expect(wsInstance?.send).toHaveBeenCalled();
    });

    act(() => {
      wsInstance!.onmessage?.({
        data: JSON.stringify({
          type: 'recording.started',
          sessionId: 'sess-1',
          model: 'gemini-3.5-transcribe-live',
          startedAt: new Date().toISOString(),
        }),
      });

      wsInstance!.onmessage?.({
        data: JSON.stringify({
          type: 'transcription.interim',
          text: 'Kal subah',
          language: 'hi-en',
        }),
      });
    });

    await waitFor(() => {
      expect(screen.getByTestId('interim-transcript')).toHaveTextContent('Kal subah');
    });

    act(() => {
      wsInstance!.onmessage?.({
        data: JSON.stringify({
          type: 'transcription.final',
          segmentId: 'seg-1',
          text: 'Kal subah 10 AM meeting hai',
          language: 'hi-en',
          startTime: 0,
          endTime: 2.2,
        }),
      });
    });

    await waitFor(() => {
      expect(screen.getByText('Kal subah 10 AM meeting hai')).toBeInTheDocument();
      expect(screen.getByText('6 words')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Stop/i }));
    act(() => {
      wsInstance!.onmessage?.({
        data: JSON.stringify({
          type: 'recording.completed',
          sessionId: 'sess-1',
          durationSeconds: 3,
        }),
      });
    });

    await waitFor(() => {
      expect(trackStop).toHaveBeenCalled();
    });

    fireEvent.click(screen.getByRole('button', { name: /Clear/i }));
    expect(screen.getByText('Clear current transcript?')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Clear transcript' }));

    await waitFor(() => {
      expect(screen.getByText(/Press Start recording and speak naturally/i)).toBeInTheDocument();
    });
  });
});
