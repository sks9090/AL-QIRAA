import React, { useEffect, useId, useMemo, useState } from 'react';
import { Platform, View } from 'react-native';
import { useIsFocused } from 'expo-router';
import { Freeze } from 'react-freeze';

/**
 * v53 Android tab freeze, fixing the v52 hang Zakaria reported
 * (tabs teleport, then hang; switching feels stuck).
 *
 * What was wrong in v52:
 * 1. Unfreeze was async. `frozen` state was cleared in a useEffect
 *    after the focus commit, so the incoming tab first painted its
 *    blank placeholder (an opaque empty scene), then a second
 *    commit unsuspended the whole heavy tab at once. The old
 *    comment claiming a synchronous unfreeze was false.
 * 2. Blur froze the outgoing tab after setTimeout(0), suspending
 *    it mid-glide while the capsule animation was still running.
 * 3. A tab's first focus mounted its entire heavy ScrollView
 *    synchronously inside the navigation commit (lazy tabs,
 *    animation 'none'), blocking that commit.
 *
 * Fixes, Android only (iOS passthrough unchanged):
 * 1. Freeze is derived during render from focus:
 *    `freeze={!focused && delayedFrozen}`. The focus commit itself
 *    renders unfrozen — no placeholder frame, no second commit.
 *    The focus effect only resets `delayedFrozen` so the next blur
 *    starts its delay from scratch.
 * 2. Blur freeze is delayed ~450ms, past the 180ms capsule glide
 *    and the incoming tab's first paint. Refocusing before the
 *    timer fires cancels it (effect cleanup), so rapid A-B-A
 *    switching never freezes anything.
 * 3. Staged first mount: the very first tab wrapper to render
 *    (the initial tab at startup / deep link) mounts its content
 *    immediately. Every later tab, on its first focus, paints an
 *    opaque-empty shell for one double-rAF — letting the
 *    navigation commit and glide start — then mounts the heavy
 *    content. `ready` persists per wrapper, so repeat switches
 *    never re-stage. Pending rAFs are cancelled on unmount or if
 *    the tab blurs before becoming ready.
 *
 * The wrapper sits OUTSIDE <Freeze>: a frozen subtree cannot
 * observe focus to unfreeze itself.
 */

// Id of the first tab wrapper to render; it mounts unstaged.
// Comparing ids (not a bare boolean) keeps the claim correct if
// React double-invokes the state initializer for that wrapper.
let firstTabWrapperId: string | null = null;

export function androidFrozen<P extends object>(Inner: React.ComponentType<P>) {
  function FrozenTabScreen(props: P) {
    const focused = useIsFocused();
    const instanceId = useId();
    const [delayedFrozen, setDelayedFrozen] = useState(false);
    const [ready, setReady] = useState(() => {
      if (Platform.OS !== 'android') return true;
      if (firstTabWrapperId === null || firstTabWrapperId === instanceId) {
        firstTabWrapperId = instanceId;
        return true;
      }
      return false;
    });

    // Render-phase reset (not an effect): clearing delayedFrozen in
    // an effect re-rendered the whole entering tab a second time
    // after the focus commit. Adjusting during render re-renders
    // only this wrapper before children reconcile, so Inner renders
    // once — and the next blur still gets its full 450ms grace.
    if (focused && delayedFrozen) setDelayedFrozen(false);
    useEffect(() => {
      if (Platform.OS !== 'android' || focused) return;
      const id = setTimeout(() => setDelayedFrozen(true), 450);
      return () => clearTimeout(id);
    }, [focused]);

    useEffect(() => {
      if (Platform.OS !== 'android' || ready || !focused) return;
      let secondFrame = 0;
      const firstFrame = requestAnimationFrame(() => {
        secondFrame = requestAnimationFrame(() => setReady(true));
      });
      return () => {
        cancelAnimationFrame(firstFrame);
        cancelAnimationFrame(secondFrame);
      };
    }, [ready, focused]);

    // Memoised content element: tab screens take no props (hooks
    // only), and context/focus subscriptions still propagate
    // through an element bailout. Without this, every wrapper
    // render (focus flip out, focus flip in, state reset) rebuilt
    // the heavy tab's whole JSX tree synchronously in the switch
    // commit — up to three full root renders per switch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    const content = useMemo(() => <Inner {...props} />, []);
    if (Platform.OS !== 'android') return content;
    if (!ready) return <View style={{ flex: 1 }} />;
    return (
      <Freeze freeze={!focused && delayedFrozen} placeholder={null}>
        {content}
      </Freeze>
    );
  }
  return FrozenTabScreen;
}
