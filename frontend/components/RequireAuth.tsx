'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { ShieldAlert } from 'lucide-react';
import { useAuthStore } from '@/stores/authStore';
import { PageSkeleton } from '@/components/ui';
import { AppShell } from '@/components/AppShell';

export function RequireAuth({ children, adminOnly = false }: { children: React.ReactNode; adminOnly?: boolean }) {
  const router = useRouter();
  const pathname = usePathname();
  const hydrated = useAuthStore((s) => s.hydrated);
  const token = useAuthStore((s) => s.token);
  const user = useAuthStore((s) => s.user);

  useEffect(() => {
    if (hydrated && !token) {
      router.replace(`/login?next=${encodeURIComponent(pathname || '/dashboard')}`);
    }
  }, [hydrated, token, router, pathname]);

  if (!hydrated || !token || !user) {
    return (
      <AppShell>
        <PageSkeleton />
      </AppShell>
    );
  }

  if (adminOnly && user.role !== 'ADMIN') {
    return (
      <AppShell>
        <div className="card-pad mx-auto mt-10 max-w-md text-center">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-danger/10 text-danger">
            <ShieldAlert className="h-6 w-6" />
          </div>
          <h1 className="text-lg font-semibold">Admin access required</h1>
          <p className="mt-1 text-sm text-ink-muted">This area is limited to Krikbuzz administrators. Your account does not have permission.</p>
          <Link href="/dashboard" className="btn-primary mt-5">
            Back to dashboard
          </Link>
        </div>
      </AppShell>
    );
  }

  return <AppShell>{children}</AppShell>;
}
