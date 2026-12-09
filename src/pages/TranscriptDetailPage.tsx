import React, { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Copy, Download, Save, Trash2, AlertCircle } from 'lucide-react';
import { apiRequest, ApiError } from '@/src/lib/api';
import { useToast } from '@/src/context/ToastContext';
import { Button } from '@/src/components/ui/Button';
import { Card, CardContent } from '@/src/components/ui/Card';
import { Input } from '@/src/components/ui/Input';
import { Modal } from '@/src/components/ui/Modal';
import { Skeleton } from '@/src/components/ui/Skeleton';
import {
  countWordsAndChars,
  downloadTextFile,
  formatDateTime,
  formatHumanDuration,
  formatLanguageLabel,
  generateSrt,
} from '@/src/lib/utils';
import type { Transcription } from '@/src/types';

export default function TranscriptDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [deleteOpen, setDeleteOpen] = useState(false);

  const detailQuery = useQuery({
    queryKey: ['transcription', id],
    queryFn: () =>
      apiRequest<{ transcription: Transcription }>(`/api/transcriptions/${id}`),
    enabled: Boolean(id),
    retry: false,
  });

  useEffect(() => {
    if (detailQuery.data?.transcription) {
      setTitle(detailQuery.data.transcription.title);
      setContent(detailQuery.data.transcription.content);
    }
  }, [detailQuery.data?.transcription]);

  const updateMutation = useMutation({
    mutationFn: () =>
      apiRequest<{ transcription: Transcription }>(`/api/transcriptions/${id}`, {
        method: 'PUT',
        body: JSON.stringify({ title: title.trim(), content }),
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['transcription', id] });
      await queryClient.invalidateQueries({ queryKey: ['transcriptions'] });
      await queryClient.invalidateQueries({ queryKey: ['dashboard-stats'] });
      await queryClient.invalidateQueries({ queryKey: ['dashboard-recent'] });
      toast({ title: 'Changes saved', variant: 'success' });
    },
    onError: (err) => {
      toast({
        title: 'Save failed',
        description: err instanceof ApiError ? err.message : 'Unable to save updates.',
        variant: 'error',
      });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: () => apiRequest(`/api/transcriptions/${id}`, { method: 'DELETE' }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['transcriptions'] });
      await queryClient.invalidateQueries({ queryKey: ['dashboard-stats'] });
      await queryClient.invalidateQueries({ queryKey: ['dashboard-recent'] });
      toast({ title: 'Transcript deleted', variant: 'success' });
      navigate('/history', { replace: true });
    },
    onError: (err) => {
      toast({
        title: 'Delete failed',
        description: err instanceof ApiError ? err.message : 'Unable to delete transcript.',
        variant: 'error',
      });
    },
  });

  const counts = useMemo(() => countWordsAndChars(content), [content]);
  const transcript = detailQuery.data?.transcription;

  const isDirty =
    transcript !== undefined &&
    (title.trim() !== transcript.title || content !== transcript.content);

  if (detailQuery.isLoading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-9 w-40" />
        <Card>
          <CardContent className="space-y-4">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-64 w-full" />
          </CardContent>
        </Card>
      </div>
    );
  }

  if (detailQuery.isError || !transcript) {
    return (
      <div className="space-y-4">
        <Button variant="ghost" size="sm" onClick={() => navigate('/history')}>
          <ArrowLeft className="h-4 w-4" />
          <span>Back to history</span>
        </Button>
        <div className="flex items-center gap-3 rounded-xl border border-red-200 bg-red-50 px-5 py-4 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>
            {detailQuery.error instanceof Error
              ? detailQuery.error.message
              : 'Transcript not found.'}
          </span>
        </div>
      </div>
    );
  }

  const srtContent = generateSrt(transcript.segments ?? []);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button variant="ghost" size="sm" onClick={() => navigate('/history')}>
          <ArrowLeft className="h-4 w-4" />
          <span>Back to history</span>
        </Button>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={async () => {
              await navigator.clipboard.writeText(content);
              toast({ title: 'Copied to clipboard', variant: 'success' });
            }}
          >
            <Copy className="h-3.5 w-3.5" />
            <span>Copy</span>
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              downloadTextFile(
                `${title.replace(/[^a-z0-9-_]+/gi, '_').toLowerCase() || 'transcript'}.txt`,
                content
              )
            }
          >
            <Download className="h-3.5 w-3.5" />
            <span>TXT</span>
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={!srtContent}
            onClick={() =>
              downloadTextFile(
                `${title.replace(/[^a-z0-9-_]+/gi, '_').toLowerCase() || 'transcript'}.srt`,
                srtContent,
                'application/x-subrip;charset=utf-8'
              )
            }
          >
            <Download className="h-3.5 w-3.5" />
            <span>SRT</span>
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setDeleteOpen(true)}
            className="text-red-600 hover:bg-red-50 hover:text-red-700 dark:text-red-400 dark:hover:bg-red-950/30"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Delete</span>
          </Button>
          <Button
            size="sm"
            disabled={!isDirty || !title.trim()}
            loading={updateMutation.isPending}
            onClick={() => updateMutation.mutate()}
          >
            <Save className="h-3.5 w-3.5" />
            <span>Save changes</span>
          </Button>
        </div>
      </div>

      {/* Metadata Summary */}
      <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500 dark:text-zinc-400">
        <span>{formatDateTime(transcript.createdAt)}</span>
        <span aria-hidden="true">·</span>
        <span className="tabular-nums">{formatHumanDuration(transcript.durationSeconds)}</span>
        <span aria-hidden="true">·</span>
        <span className="tabular-nums">{counts.wordCount.toLocaleString()} words</span>
        <span aria-hidden="true">·</span>
        <span className="tabular-nums">{counts.characterCount.toLocaleString()} characters</span>
        <span aria-hidden="true">·</span>
        <span>{formatLanguageLabel(transcript.language)}</span>
      </div>

      <Card>
        <CardContent className="space-y-5 p-6">
          <Input
            label="Title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Transcript title"
          />

          <div className="space-y-1.5">
            <label
              htmlFor="transcript-editor"
              className="block text-sm font-medium text-slate-700 dark:text-zinc-300"
            >
              Transcript content
            </label>
            <textarea
              id="transcript-editor"
              rows={14}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-white p-4 text-sm leading-relaxed text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-100"
            />
          </div>
        </CardContent>
      </Card>

      <Modal
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        title="Delete this transcript?"
        description="This action permanently deletes this transcript and its segments."
        footer={
          <>
            <Button variant="outline" onClick={() => setDeleteOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              loading={deleteMutation.isPending}
              onClick={() => deleteMutation.mutate()}
            >
              Delete transcript
            </Button>
          </>
        }
      />
    </div>
  );
}
