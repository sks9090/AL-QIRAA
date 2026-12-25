/**
 * Sign-in route: Zakaria's auth router (logo splash -> Sign in /
 * Sign up / Continue without signing). See src/AuthRouter.tsx.
 */
import React, { useRef } from 'react';
import { useRouter } from 'expo-router';
import { AuthRouter } from '../src/AuthRouter';

export default function AuthScreen() {
  const router = useRouter();
  const leftRef = useRef(false);
  const leave = () => {
    if (leftRef.current) return;
    leftRef.current = true;
    if (router.canGoBack()) router.back();
    else router.replace('/');
  };
  return <AuthRouter onDone={leave} />;
}
