import React, { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { Mic, Search, ArrowUpDown, FileText, ArrowRight, AlertCircle } from 'lucide-react';
import { apiRequest } from '@/src/lib/api';
import { useAuth } from '@/src/context/AuthContext';
import { Button } from '@/src/components/ui/Button';
import { Card, CardContent } from '@/src/components/ui/Card';
import { EmptyState } from '@/src/components/ui/EmptyState';
import { Skeleton } from '@/src/components/ui/Skeleton';
import { formatDate, formatHumanDuration, formatLanguageLabel } from '@/src/lib/utils';
import type { DashboardStats, Transcription } from '@/src/types';

export default function DashboardPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  const [sortOrder, setSortOrder] = useState<'newest' | 'oldest'>('newest');

  const statsQuery = useQuery({
    queryKey: ['dashboard-stats'],
    queryFn: () => apiRequest<DashboardStats>('/api/dashboard/stats'),
    retry: false,
  });

  const recentQuery = useQuery({
    queryKey: ['dashboard-recent'],
    queryFn: () => apiRequest<{ items: Transcription[] }>('/api/dashboard/recent'),
    retry: false,
  });

  const filteredRecent = useMemo(() => {
    const items = recentQuery.data?.items ?? [];
    const term = search.trim().toLowerCase();
    const matched = term
      ? items.filter(
          (item) =>
            item.title.toLowerCase().includes(term) ||
            item.language.toLowerCase().includes(term)
        )
      : items;

    return [...matched].sort((a, b) => {
      const timeA = new Date(a.createdAt).getTime();
      const timeB = new Date(b.createdAt).getTime();
      return sortOrder === 'newest' ? timeB - timeA : timeA - timeB;
    });
  }, [recentQuery.data?.items, search, sortOrder]);

  const stats = statsQuery.data;

  return (
    <div className="space-y-8">
      {/* Welcome Header */}
      <section className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h2 className="font-display text-2xl font-semibold tracking-tight text-slate-900 dark:text-zinc-100">
            Welcome back{user?.name ? `, ${user.name.split(' ')[0]}` : ''}
          </h2>
          <p className="mt-1 text-sm text-slate-500 dark:text-zinc-400">
            Start a real-time dictation session or review your recent multilingual transcripts.
          </p>
        </div>
        <Button size="lg" onClick={() => navigate('/workspace')}>
          <Mic className="h-4 w-4" />
          <span>Start Live Transcription</span>
        </Button>
      </section>

      {/* Statistics Cards */}
      <section aria-label="Workspace statistics" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardContent className="p-5">
            <p className="text-xs font-medium text-slate-500 dark:text-zinc-400">
              Total transcriptions
            </p>
            {statsQuery.isLoading ? (
              <Skeleton className="mt-3 h-8 w-20" />
            ) : (
              <p className="mt-2 font-display text-2xl font-semibold tabular-nums text-slate-900 dark:text-zinc-100">
                {stats?.totalTranscriptions ?? 0}
              </p>
            )}
            <p className="mt-1 text-xs text-slate-400 dark:text-zinc-500">Saved sessions</p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-5">
            <p className="text-xs font-medium text-slate-500 dark:text-zinc-400">
              Total recording duration
            </p>
            {statsQuery.isLoading ? (
              <Skeleton className="mt-3 h-8 w-24" />
            ) : (
              <p className="mt-2 font-display text-2xl font-semibold tabular-nums text-slate-900 dark:text-zinc-100">
                {formatHumanDuration(stats?.totalDurationSeconds ?? 0)}
              </p>
            )}
            <p className="mt-1 text-xs text-slate-400 dark:text-zinc-500">Captured speech time</p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-5">
            <p className="text-xs font-medium text-slate-500 dark:text-zinc-400">
              Total words transcribed
            </p>
            {statsQuery.isLoading ? (
              <Skeleton className="mt-3 h-8 w-24" />
            ) : (
              <p className="mt-2 font-display text-2xl font-semibold tabular-nums text-slate-900 dark:text-zinc-100">
                {(stats?.totalWords ?? 0).toLocaleString()}
              </p>
            )}
            <p className="mt-1 text-xs text-slate-400 dark:text-zinc-500">Across all languages</p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-5">
            <p className="text-xs font-medium text-slate-500 dark:text-zinc-400">
              Recent activity (7 days)
            </p>
            {statsQuery.isLoading ? (
              <Skeleton className="mt-3 h-8 w-16" />
            ) : (
              <p className="mt-2 font-display text-2xl font-semibold tabular-nums text-slate-900 dark:text-zinc-100">
                {stats?.recentActivityCount ?? 0}
              </p>
            )}
            <p className="mt-1 text-xs text-slate-400 dark:text-zinc-500">Sessions this week</p>
          </CardContent>
        </Card>
      </section>

      {/* Recent Transcriptions */}
      <section className="space-y-4">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <h3 className="font-display text-base font-semibold text-slate-900 dark:text-zinc-100">
            Recent transcriptions
          </h3>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 sm:w-64 sm:flex-initial">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter recent titles..."
                aria-label="Filter recent transcriptions"
                className="h-9 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100"
              />
            </div>

            <Button
              variant="outline"
              size="sm"
              onClick={() => setSortOrder((prev) => (prev === 'newest' ? 'oldest' : 'newest'))}
            >
              <ArrowUpDown className="h-3.5 w-3.5" />
              <span>{sortOrder === 'newest' ? 'Newest first' : 'Oldest first'}</span>
            </Button>
          </div>
        </div>

        {recentQuery.isError && (
          <div className="flex items-center gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>
              {recentQuery.error instanceof Error
                ? recentQuery.error.message
                : 'Failed to load recent transcriptions.'}
            </span>
          </div>
        )}

        {recentQuery.isLoading ? (
          <Card>
            <div className="divide-y divide-slate-100 dark:divide-zinc-800">
              {[1, 2, 3].map((row) => (
                <div key={row} className="flex items-center justify-between px-6 py-4">
                  <div className="space-y-2">
                    <Skeleton className="h-4 w-48" />
                    <Skeleton className="h-3 w-32" />
                  </div>
                  <Skeleton className="h-4 w-16" />
                </div>
              ))}
            </div>
          </Card>
        ) : filteredRecent.length === 0 ? (
          <EmptyState
            icon={FileText}
            title={search ? 'No matching transcripts' : 'No transcriptions yet'}
            description={
              search
                ? 'Try clearing your filter or check the full history archive.'
                : 'Open the live transcription workspace to record your first Hindi, English, or mixed-language session.'
            }
            actionLabel={search ? 'Clear filter' : 'Start recording'}
            onAction={() => (search ? setSearch('') : navigate('/workspace'))}
          />
        ) : (
          <Card>
            <div className="divide-y divide-slate-100 dark:divide-zinc-800">
              {filteredRecent.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigate(`/history/${item.id}`)}
                  className="flex w-full items-center justify-between gap-4 px-6 py-4 text-left transition-colors hover:bg-slate-50/80 dark:hover:bg-zinc-800/40 cursor-pointer"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-slate-900 dark:text-zinc-100">
                      {item.title}
                    </p>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-zinc-400">
                      <span>{formatDate(item.createdAt)}</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">{formatHumanDuration(item.durationSeconds)}</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">{item.wordCount.toLocaleString()} words</span>
                      <span aria-hidden="true">·</span>
                      <span>{formatLanguageLabel(item.language)}</span>
                    </div>
                  </div>
                  <ArrowRight className="h-4 w-4 shrink-0 text-slate-400" />
                </button>
              ))}
            </div>
          </Card>
        )}
      </section>
    </div>
  );
}
