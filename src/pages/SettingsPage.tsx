import React, { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useNavigate } from 'react-router-dom';
import { Eye, EyeOff, LogOut } from 'lucide-react';
import { useAuth } from '@/src/context/AuthContext';
import { useTheme, type ThemePreference } from '@/src/context/ThemeContext';
import { useToast } from '@/src/context/ToastContext';
import { apiRequest, ApiError } from '@/src/lib/api';
import { Button } from '@/src/components/ui/Button';
import { Card, CardContent, CardHeader } from '@/src/components/ui/Card';
import { Input } from '@/src/components/ui/Input';
import type { User } from '@/src/types';

const profileSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(80),
  defaultLanguage: z.string().min(1),
});

const passwordSchema = z
  .object({
    currentPassword: z.string().min(8, 'Enter your current password'),
    newPassword: z.string().min(8, 'New password must be at least 8 characters').max(128),
    confirmPassword: z.string().min(8, 'Confirm your new password'),
  })
  .refine((val) => val.newPassword === val.confirmPassword, {
    message: 'New passwords do not match',
    path: ['confirmPassword'],
  });

type ProfileValues = z.infer<typeof profileSchema>;
type PasswordValues = z.infer<typeof passwordSchema>;

export default function SettingsPage() {
  const { user, logout, updateLocalUser } = useAuth();
  const { theme, setTheme } = useTheme();
  const { toast } = useToast();
  const navigate = useNavigate();
  const [showPasswords, setShowPasswords] = useState(false);

  const profileForm = useForm<ProfileValues>({
    resolver: zodResolver(profileSchema),
    values: {
      name: user?.name || '',
      defaultLanguage: user?.defaultLanguage || 'auto',
    },
  });

  const passwordForm = useForm<PasswordValues>({
    resolver: zodResolver(passwordSchema),
    defaultValues: { currentPassword: '', newPassword: '', confirmPassword: '' },
  });

  const handleProfileSave = async (values: ProfileValues) => {
    try {
      const res = await apiRequest<{ user: User }>('/api/auth/me', {
        method: 'PUT',
        body: JSON.stringify(values),
      });
      updateLocalUser(res.user);
      toast({ title: 'Preferences updated', variant: 'success' });
    } catch (err) {
      toast({
        title: 'Update failed',
        description: err instanceof ApiError ? err.message : 'Unable to save profile.',
        variant: 'error',
      });
    }
  };

  const handlePasswordChange = async (values: PasswordValues) => {
    try {
      await apiRequest('/api/auth/password', {
        method: 'PUT',
        body: JSON.stringify({
          currentPassword: values.currentPassword,
          newPassword: values.newPassword,
        }),
      });
      passwordForm.reset();
      toast({ title: 'Password updated', variant: 'success' });
    } catch (err) {
      toast({
        title: 'Password change failed',
        description: err instanceof ApiError ? err.message : 'Unable to update password.',
        variant: 'error',
      });
    }
  };

  const handleSignOut = async () => {
    await logout();
    navigate('/', { replace: true });
  };

  return (
    <div className="max-w-3xl space-y-6">
      {/* Profile & Transcription Preferences */}
      <Card>
        <CardHeader>
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-zinc-100">
            Profile &amp; Transcription Preferences
          </h2>
          <p className="text-xs text-slate-500 dark:text-zinc-400">
            Manage your account details and default language detection mode.
          </p>
        </CardHeader>
        <CardContent>
          <form onSubmit={profileForm.handleSubmit(handleProfileSave)} className="space-y-4">
            <Input
              label="Full name"
              error={profileForm.formState.errors.name?.message}
              {...profileForm.register('name')}
            />
            <Input label="Email address" value={user?.email || ''} disabled />

            <div className="space-y-1.5">
              <label
                htmlFor="default-language"
                className="block text-sm font-medium text-slate-700 dark:text-zinc-300"
              >
                Default language preference
              </label>
              <select
                id="default-language"
                {...profileForm.register('defaultLanguage')}
                className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-100"
              >
                <option value="auto">Auto-detect (Hindi + English + Multilingual)</option>
                <option value="hi-en">Hindi + English Code-Switching</option>
                <option value="en">English</option>
                <option value="hi">Hindi</option>
              </select>
            </div>

            <div className="flex justify-end pt-2">
              <Button type="submit" loading={profileForm.formState.isSubmitting}>
                Save preferences
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {/* Appearance */}
      <Card>
        <CardHeader>
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-zinc-100">
            Appearance
          </h2>
          <p className="text-xs text-slate-500 dark:text-zinc-400">
            Choose how VoxScript renders across your workspace.
          </p>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-3 gap-2 rounded-lg bg-slate-100 p-1 dark:bg-zinc-950">
            {(['light', 'dark', 'system'] as ThemePreference[]).map((opt) => (
              <button
                key={opt}
                type="button"
                onClick={() => setTheme(opt)}
                className={`rounded-md py-2 text-xs font-medium capitalize transition-colors cursor-pointer ${
                  theme === opt
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-100'
                    : 'text-slate-600 hover:text-slate-900 dark:text-zinc-400 dark:hover:text-zinc-200'
                }`}
              >
                {opt}
              </button>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* Change Password */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-zinc-100">
                Security
              </h2>
              <p className="text-xs text-slate-500 dark:text-zinc-400">
                Update your account password.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowPasswords((p) => !p)}
              className="inline-flex items-center gap-1.5 text-xs text-slate-500 hover:text-slate-900 dark:text-zinc-400 dark:hover:text-zinc-200 cursor-pointer"
            >
              {showPasswords ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              <span>{showPasswords ? 'Hide' : 'Show'}</span>
            </button>
          </div>
        </CardHeader>
        <CardContent>
          <form onSubmit={passwordForm.handleSubmit(handlePasswordChange)} className="space-y-4">
            <Input
              label="Current password"
              type={showPasswords ? 'text' : 'password'}
              error={passwordForm.formState.errors.currentPassword?.message}
              {...passwordForm.register('currentPassword')}
            />
            <Input
              label="New password"
              type={showPasswords ? 'text' : 'password'}
              error={passwordForm.formState.errors.newPassword?.message}
              {...passwordForm.register('newPassword')}
            />
            <Input
              label="Confirm new password"
              type={showPasswords ? 'text' : 'password'}
              error={passwordForm.formState.errors.confirmPassword?.message}
              {...passwordForm.register('confirmPassword')}
            />
            <div className="flex justify-end pt-2">
              <Button type="submit" loading={passwordForm.formState.isSubmitting}>
                Update password
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {/* Sign Out */}
      <Card>
        <CardContent className="flex flex-col justify-between gap-4 p-6 sm:flex-row sm:items-center">
          <div>
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-zinc-100">
              Sign out of VoxScript
            </h3>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-zinc-400">
              End your active authenticated session on this browser.
            </p>
          </div>
          <Button variant="outline" onClick={handleSignOut}>
            <LogOut className="h-4 w-4" />
            <span>Sign out</span>
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
