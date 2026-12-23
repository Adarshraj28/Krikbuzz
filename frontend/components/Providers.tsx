'use client';

import { useEffect } from 'react';
import { useAuthStore } from '@/stores/authStore';
import { ToastHost } from '@/components/ui';

export function Providers({ children }: { children: React.ReactNode }) {
  const hydrate = useAuthStore((s) => s.hydrate);

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  return (
    <>
      {children}
      <ToastHost />
    </>
  );
}
