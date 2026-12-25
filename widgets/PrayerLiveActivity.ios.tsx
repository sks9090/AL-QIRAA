/**
 * iOS Live Activity: next-prayer countdown on the Lock Screen and in
 * the Dynamic Island (expo-widgets createLiveActivity).
 *
 * No widgets[] entry in app.json for this — expo-widgets registers
 * Live Activities at runtime. Started/updated/ended from
 * widgets/syncPrayerWidget.ts, which only runs in a real build and
 * only while the app is in the foreground (iOS does not let a local
 * notification start a Live Activity; remote start would need an APNs
 * server, which this free, no-server app deliberately does not have).
 *
 * The countdown uses SwiftUI timer text, so it ticks every second on
 * the Lock Screen with no app process and no push updates.
 * Self-contained component body ('widget' directive serialisation).
 */
import { HStack, Image, Spacer, Text, VStack } from '@expo/ui/swift-ui';
import { font, foregroundStyle, padding } from '@expo/ui/swift-ui/modifiers';
import { createLiveActivity, type LiveActivityEnvironment } from 'expo-widgets';
import type { PrayerWidgetProps } from './types';

const PrayerLiveActivity = (props: PrayerWidgetProps, environment: LiveActivityEnvironment) => {
  'widget';

  const green = environment.isLuminanceReduced ? '#FFFFFF' : '#00BF62';
  const countdown = props.nextPrayerAt > 0 ? new Date(props.nextPrayerAt) : null;
  const title = props.nextPrayer ? `${props.nextPrayer} · ${props.timeLabel}` : 'ALQIRAA';

  return {
    banner: (
      <HStack modifiers={[padding({ all: 14 })]}>
        <VStack alignment="leading">
          <Text modifiers={[font({ size: 11, weight: 'semibold' }), foregroundStyle(green)]}>
            NEXT PRAYER
          </Text>
          <Text modifiers={[font({ size: 20, weight: 'bold' })]}>{title}</Text>
          {props.city ? <Text modifiers={[font({ size: 12 })]}>{props.city}</Text> : null}
        </VStack>
        <Spacer />
        {countdown ? (
          <Text
            date={countdown}
            dateStyle="timer"
            modifiers={[font({ size: 20, weight: 'semibold' }), foregroundStyle(green)]}
          />
        ) : null}
      </HStack>
    ),
    bannerSmall: (
      <HStack modifiers={[padding({ all: 8 })]}>
        <Text modifiers={[font({ size: 14, weight: 'bold' })]}>{title}</Text>
        <Spacer />
        {countdown ? <Text date={countdown} dateStyle="timer" /> : null}
      </HStack>
    ),
    compactLeading: <Image systemName="moon.stars.fill" color={green} />,
    compactTrailing: countdown ? (
      <Text date={countdown} dateStyle="timer" modifiers={[foregroundStyle(green)]} />
    ) : (
      <Text>{props.timeLabel}</Text>
    ),
    minimal: <Image systemName="moon.stars.fill" color={green} />,
    expandedLeading: (
      <VStack alignment="leading" modifiers={[padding({ all: 12 })]}>
        <Text modifiers={[font({ size: 11, weight: 'semibold' }), foregroundStyle(green)]}>
          NEXT PRAYER
        </Text>
        <Text modifiers={[font({ size: 18, weight: 'bold' })]}>{props.nextPrayer}</Text>
      </VStack>
    ),
    expandedTrailing: (
      <VStack alignment="trailing" modifiers={[padding({ all: 12 })]}>
        <Text modifiers={[font({ size: 18, weight: 'bold' })]}>{props.timeLabel}</Text>
        {props.city ? <Text modifiers={[font({ size: 12 })]}>{props.city}</Text> : null}
      </VStack>
    ),
    expandedBottom: (
      <HStack modifiers={[padding({ all: 12 })]}>
        <Text modifiers={[font({ size: 13 })]}>Time remaining</Text>
        <Spacer />
        {countdown ? (
          <Text
            date={countdown}
            dateStyle="timer"
            modifiers={[font({ size: 16, weight: 'semibold' }), foregroundStyle(green)]}
          />
        ) : null}
      </HStack>
    ),
  };
};

export default createLiveActivity('PrayerLiveActivity', PrayerLiveActivity);
