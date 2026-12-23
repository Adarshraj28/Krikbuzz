import { Suspense } from 'react';
import { AuthForm } from '@/components/AuthForm';

export default function SignupPage() {
  return (
    <Suspense fallback={<div className="mx-auto max-w-md px-4 py-10"><div className="skeleton h-96 w-full" /></div>}>
      <AuthForm mode="signup" />
    </Suspense>
  );
}
