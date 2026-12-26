import React, { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import { useIsFocused } from 'expo-router';
import { Freeze } from 'react-freeze';

/**
 * v52 REAL Android tab freeze. v50 set freezeOnBlur:true on the
 * expo-router Tabs navigator, but that option is a documented no-op
 * in expo-router (its vendored bottom-tabs hardcodes freezeOnBlur
 * false into react-native-screens), so every visited heavy tab
 * stayed JS-live behind the focused one — re-rendering on every
 * store/theme/audio tick and competing with taps/scroll on the
 * Android JS thread, while iOS NativeTabs never had this path.
 * That is the Android-only lag Zakaria kept reporting.
 *
 * Fix: each tab screen is wrapped here. The wrapper sits OUTSIDE
 * <Freeze> (a frozen subtree cannot observe focus to unfreeze
 * itself). Freeze is delayed one tick after blur so useFocusEffect
 * cleanups (sensors, countdowns, keyboard) commit before the
 * subtree suspends; focus unfreezes synchronously. Android only —
 * iOS keeps native tab behaviour untouched.
 */
export function androidFrozen<P extends object>(Inner: React.ComponentType<P>) {
  function FrozenTabScreen(props: P) {
    const focused = useIsFocused();
    const [frozen, setFrozen] = useState(false);
    useEffect(() => {
      if (focused) { setFrozen(false); return; }
      const id = setTimeout(() => setFrozen(true), 0);
      return () => clearTimeout(id);
    }, [focused]);
    if (Platform.OS !== 'android') return <Inner {...props} />;
    return (
      <Freeze freeze={frozen} placeholder={null}>
        <Inner {...props} />
      </Freeze>
    );
  }
  return FrozenTabScreen;
}
