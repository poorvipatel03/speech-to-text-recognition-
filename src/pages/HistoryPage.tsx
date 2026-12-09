import React, { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import {
  Search,
  Trash2,
  Download,
  Eye,
  ChevronLeft,
  ChevronRight,
  History as HistoryIcon,
  AlertCircle,
} from 'lucide-react';
import { apiRequest, ApiError } from '@/src/lib/api';
import { useToast } from '@/src/context/ToastContext';
import { Button } from '@/src/components/ui/Button';
import { Card } from '@/src/components/ui/Card';
import { Modal } from '@/src/components/ui/Modal';
import { Skeleton } from '@/src/components/ui/Skeleton';
import { EmptyState } from '@/src/components/ui/EmptyState';
import {
  downloadTextFile,
  formatDate,
  formatHumanDuration,
  formatLanguageLabel,
} from '@/src/lib/utils';
import type { PaginatedTranscriptions, Transcription } from '@/src/types';

export default function HistoryPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [dateFilter, setDateFilter] = useState('');
  const [sortOrder, setSortOrder] = useState<'newest' | 'oldest'>('newest');
  const [page, setPage] = useState(1);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [deleteTarget, setDeleteTarget] = useState<Transcription | null>(null);
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
      setPage(1);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const queryParams = new URLSearchParams({
    page: String(page),
    limit: '10',
    sort: sortOrder,
  });
  if (debouncedSearch) queryParams.set('search', debouncedSearch);
  if (dateFilter) queryParams.set('date', dateFilter);

  const historyQuery = useQuery({
    queryKey: ['transcriptions', page, debouncedSearch, dateFilter, sortOrder],
    queryFn: () =>
      apiRequest<PaginatedTranscriptions>(`/api/transcriptions?${queryParams.toString()}`),
    retry: false,
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiRequest(`/api/transcriptions/${id}`, { method: 'DELETE' }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['transcriptions'] });
      await queryClient.invalidateQueries({ queryKey: ['dashboard-stats'] });
      await queryClient.invalidateQueries({ queryKey: ['dashboard-recent'] });
      setDeleteTarget(null);
      toast({ title: 'Transcript deleted', variant: 'success' });
    },
    onError: (err) => {
      toast({
        title: 'Delete failed',
        description: err instanceof ApiError ? err.message : 'Unable to delete transcript.',
        variant: 'error',
      });
    },
  });

  const bulkDeleteMutation = useMutation({
    mutationFn: async (ids: string[]) => {
      await Promise.all(
        ids.map((id) => apiRequest(`/api/transcriptions/${id}`, { method: 'DELETE' }))
      );
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['transcriptions'] });
      await queryClient.invalidateQueries({ queryKey: ['dashboard-stats'] });
      await queryClient.invalidateQueries({ queryKey: ['dashboard-recent'] });
      setSelectedIds([]);
      setBulkDeleteOpen(false);
      toast({ title: 'Selected transcripts deleted', variant: 'success' });
    },
    onError: (err) => {
      toast({
        title: 'Bulk delete failed',
        description: err instanceof ApiError ? err.message : 'Unable to delete selected items.',
        variant: 'error',
      });
    },
  });

  const handleExportItem = async (item: Transcription) => {
    try {
      const full = await apiRequest<{ transcription: Transcription }>(
        `/api/transcriptions/${item.id}`
      );
      downloadTextFile(
        `${full.transcription.title.replace(/[^a-z0-9-_]+/gi, '_').toLowerCase() || 'transcript'}.txt`,
        full.transcription.content
      );
    } catch (err) {
      toast({
        title: 'Export failed',
        description: err instanceof ApiError ? err.message : 'Unable to export transcript.',
        variant: 'error',
      });
    }
  };

  const items = historyQuery.data?.items ?? [];
  const totalPages = historyQuery.data?.totalPages ?? 1;
  const total = historyQuery.data?.total ?? 0;

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const toggleSelectAll = () => {
    if (selectedIds.length === items.length && items.length > 0) {
      setSelectedIds([]);
    } else {
      setSelectedIds(items.map((item) => item.id));
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h2 className="font-display text-xl font-semibold tracking-tight text-slate-900 dark:text-zinc-100">
            Saved Transcriptions
          </h2>
          <p className="mt-1 text-sm text-slate-500 dark:text-zinc-400">
            Search, filter, edit, and export your stored dictation sessions.
          </p>
        </div>

        {selectedIds.length > 0 && (
          <Button variant="danger" size="sm" onClick={() => setBulkDeleteOpen(true)}>
            <Trash2 className="h-3.5 w-3.5" />
            <span>Delete selected ({selectedIds.length})</span>
          </Button>
        )}
      </div>

      {/* Filters Toolbar */}
      <Card className="p-4">
        <div className="grid gap-3 md:grid-cols-12">
          <div className="relative md:col-span-6">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search by title or transcript content..."
              aria-label="Search transcriptions"
              className="h-10 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-100"
            />
          </div>

          <div className="md:col-span-3">
            <input
              type="date"
              value={dateFilter}
              onChange={(e) => {
                setDateFilter(e.target.value);
                setPage(1);
              }}
              aria-label="Filter by date"
              className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-100"
            />
          </div>

          <div className="md:col-span-3">
            <select
              value={sortOrder}
              onChange={(e) => {
                setSortOrder(e.target.value as 'newest' | 'oldest');
                setPage(1);
              }}
              aria-label="Sort order"
              className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-100"
            >
              <option value="newest">Newest first</option>
              <option value="oldest">Oldest first</option>
            </select>
          </div>
        </div>
      </Card>

      {historyQuery.isError && (
        <div className="flex items-center gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>
            {historyQuery.error instanceof Error
              ? historyQuery.error.message
              : 'Failed to load transcription history.'}
          </span>
        </div>
      )}

      {historyQuery.isLoading ? (
        <Card>
          <div className="divide-y divide-slate-100 dark:divide-zinc-800">
            {[1, 2, 3, 4].map((row) => (
              <div key={row} className="flex items-center justify-between px-6 py-4">
                <div className="space-y-2">
                  <Skeleton className="h-4 w-56" />
                  <Skeleton className="h-3 w-40" />
                </div>
                <Skeleton className="h-8 w-24" />
              </div>
            ))}
          </div>
        </Card>
      ) : items.length === 0 ? (
        <EmptyState
          icon={HistoryIcon}
          title={debouncedSearch || dateFilter ? 'No matching transcripts' : 'History is empty'}
          description={
            debouncedSearch || dateFilter
              ? 'No transcripts matched your search or date filter.'
              : 'Record and save a transcript in the workspace to see it listed here.'
          }
          actionLabel={debouncedSearch || dateFilter ? 'Reset filters' : 'New transcription'}
          onAction={() => {
            if (debouncedSearch || dateFilter) {
              setSearchInput('');
              setDebouncedSearch('');
              setDateFilter('');
            } else {
              navigate('/workspace');
            }
          }}
        />
      ) : (
        <Card className="overflow-hidden">
          {/* Desktop Table */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500 dark:border-zinc-800 dark:bg-zinc-950/60 dark:text-zinc-400">
                <tr>
                  <th className="w-10 px-4 py-3">
                    <input
                      type="checkbox"
                      checked={selectedIds.length === items.length && items.length > 0}
                      onChange={toggleSelectAll}
                      aria-label="Select all on page"
                      className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                    />
                  </th>
                  <th className="px-4 py-3">Title</th>
                  <th className="px-4 py-3">Language</th>
                  <th className="px-4 py-3 text-right">Duration</th>
                  <th className="px-4 py-3 text-right">Words</th>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-zinc-800">
                {items.map((item) => (
                  <tr
                    key={item.id}
                    className="transition-colors hover:bg-slate-50/70 dark:hover:bg-zinc-800/30"
                  >
                    <td className="px-4 py-3.5">
                      <input
                        type="checkbox"
                        checked={selectedIds.includes(item.id)}
                        onChange={() => toggleSelect(item.id)}
                        aria-label={`Select ${item.title}`}
                        className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                      />
                    </td>
                    <td className="max-w-xs px-4 py-3.5">
                      <button
                        type="button"
                        onClick={() => navigate(`/history/${item.id}`)}
                        className="truncate font-medium text-slate-900 hover:text-indigo-600 dark:text-zinc-100 dark:hover:text-indigo-400 cursor-pointer block max-w-full text-left"
                      >
                        {item.title}
                      </button>
                    </td>
                    <td className="px-4 py-3.5 text-xs text-slate-600 dark:text-zinc-400">
                      {formatLanguageLabel(item.language)}
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono text-xs tabular-nums text-slate-600 dark:text-zinc-400">
                      {formatHumanDuration(item.durationSeconds)}
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono text-xs tabular-nums text-slate-600 dark:text-zinc-400">
                      {item.wordCount.toLocaleString()}
                    </td>
                    <td className="px-4 py-3.5 text-xs text-slate-500 dark:text-zinc-400 whitespace-nowrap">
                      {formatDate(item.createdAt)}
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="flex items-center justify-end gap-1">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => navigate(`/history/${item.id}`)}
                          aria-label={`View ${item.title}`}
                        >
                          <Eye className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => handleExportItem(item)}
                          aria-label={`Export ${item.title}`}
                        >
                          <Download className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => setDeleteTarget(item)}
                          aria-label={`Delete ${item.title}`}
                          className="text-slate-500 hover:text-red-600 dark:hover:text-red-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile Card List */}
          <div className="divide-y divide-slate-100 md:hidden dark:divide-zinc-800">
            {items.map((item) => (
              <div key={item.id} className="space-y-3 p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    <input
                      type="checkbox"
                      checked={selectedIds.includes(item.id)}
                      onChange={() => toggleSelect(item.id)}
                      aria-label={`Select ${item.title}`}
                      className="mt-1 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                    />
                    <div className="min-w-0">
                      <button
                        type="button"
                        onClick={() => navigate(`/history/${item.id}`)}
                        className="truncate text-left text-sm font-medium text-slate-900 dark:text-zinc-100 block max-w-full"
                      >
                        {item.title}
                      </button>
                      <p className="mt-1 text-xs text-slate-500 dark:text-zinc-400">
                        {formatDate(item.createdAt)} · {formatHumanDuration(item.durationSeconds)} ·{' '}
                        {item.wordCount.toLocaleString()} words · {formatLanguageLabel(item.language)}
                      </p>
                    </div>
                  </div>
                </div>
                <div className="flex items-center justify-end gap-2">
                  <Button variant="outline" size="sm" onClick={() => navigate(`/history/${item.id}`)}>
                    <Eye className="h-3.5 w-3.5" />
                    <span>Open</span>
                  </Button>
                  <Button variant="outline" size="sm" onClick={() => handleExportItem(item)}>
                    <Download className="h-3.5 w-3.5" />
                    <span>Export</span>
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setDeleteTarget(item)}
                    className="text-red-600 dark:text-red-400"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            ))}
          </div>

          {/* Pagination */}
          <div className="flex items-center justify-between border-t border-slate-100 px-4 py-3 text-xs text-slate-500 dark:border-zinc-800 dark:text-zinc-400">
            <span className="tabular-nums">
              Showing page {page} of {Math.max(1, totalPages)} ({total} total)
            </span>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                <span>Previous</span>
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => p + 1)}
              >
                <span>Next</span>
                <ChevronRight className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>
        </Card>
      )}

      {/* Single Delete Confirmation */}
      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="Delete transcript?"
        description={
          deleteTarget
            ? `Permanently delete "${deleteTarget.title}" and all timestamped segments?`
            : undefined
        }
        footer={
          <>
            <Button variant="outline" onClick={() => setDeleteTarget(null)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              loading={deleteMutation.isPending}
              onClick={() => deleteTarget && deleteMutation.mutate(deleteTarget.id)}
            >
              Delete permanently
            </Button>
          </>
        }
      />

      {/* Bulk Delete Confirmation */}
      <Modal
        open={bulkDeleteOpen}
        onClose={() => setBulkDeleteOpen(false)}
        title="Delete selected transcripts?"
        description={`This will permanently remove ${selectedIds.length} selected transcripts from PostgreSQL.`}
        footer={
          <>
            <Button variant="outline" onClick={() => setBulkDeleteOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              loading={bulkDeleteMutation.isPending}
              onClick={() => bulkDeleteMutation.mutate(selectedIds)}
            >
              Delete {selectedIds.length} items
            </Button>
          </>
        }
      />
    </div>
  );
}
