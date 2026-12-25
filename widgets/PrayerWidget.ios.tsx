/**
 * iOS prayer widget (home screen small/medium + Lock Screen accessory
 * circular/rectangular/inline), built with expo-widgets + @expo/ui.
 *
 * Only ever loaded in a development/production build — see
 * widgets/syncPrayerWidget.ts, which dynamic-imports this file behind
 * an Expo Go guard. The component body must stay self-contained: the
 * 'widget' directive serialises only this function into the widget
 * extension, so every constant lives inside it.
 */
import { HStack, Spacer, Text, VStack } from '@expo/ui/swift-ui';
import { containerBackground, font, foregroundStyle } from '@expo/ui/swift-ui/modifiers';
import { createWidget, type WidgetEnvironment } from 'expo-widgets';
import { PlatformColor } from 'react-native';
import { EMPTY_PRAYER_WIDGET_PROPS, type PrayerWidgetProps } from './types';

const PrayerWidget = (props: PrayerWidgetProps, environment: WidgetEnvironment) => {
  'widget';

  const green = '#00BF62';
  const family = environment.widgetFamily ?? 'systemSmall';
  const synced = props.nextPrayerAt > 0 && props.nextPrayer.length > 0;
  const countdown = synced ? new Date(props.nextPrayerAt) : null;

  if (!synced) {
    return (
      <VStack modifiers={[containerBackground(PlatformColor('systemBackground'), 'widget')]}>
        <Text modifiers={[font({ size: 13, weight: 'semibold' }), foregroundStyle(green)]}>
          ALQIRAA
        </Text>
        <Text modifiers={[font({ size: 12 })]}>Open the app to set prayer times</Text>
      </VStack>
    );
  }

  // Lock Screen inline: one line next to the date.
  if (family === 'accessoryInline') {
    return (
      <Text modifiers={[containerBackground(PlatformColor('systemBackground'), 'widget')]}>
        {`${props.nextPrayer} ${props.timeLabel}`}
      </Text>
    );
  }

  // Lock Screen circular: name over a live countdown.
  if (family === 'accessoryCircular') {
    return (
      <VStack modifiers={[containerBackground(PlatformColor('systemBackground'), 'widget')]}>
        <Text modifiers={[font({ size: 11, weight: 'semibold' })]}>{props.nextPrayer}</Text>
        {countdown ? (
          <Text date={countdown} dateStyle="timer" modifiers={[font({ size: 11 })]} />
        ) : null}
      </VStack>
    );
  }

  // Lock Screen rectangular: name + time, countdown beneath.
  if (family === 'accessoryRectangular') {
    return (
      <VStack
        alignment="leading"
        modifiers={[containerBackground(PlatformColor('systemBackground'), 'widget')]}>
        <Text modifiers={[font({ size: 14, weight: 'bold' })]}>
          {`${props.nextPrayer} · ${props.timeLabel}`}
        </Text>
        {countdown ? (
          <Text date={countdown} dateStyle="timer" modifiers={[font({ size: 13 })]} />
        ) : null}
      </VStack>
    );
  }

  // Home screen medium: next prayer plus the one after it.
  if (family === 'systemMedium') {
    return (
      <HStack modifiers={[containerBackground(PlatformColor('systemBackground'), 'widget')]}>
        <VStack alignment="leading">
          <Text modifiers={[font({ size: 11, weight: 'semibold' }), foregroundStyle(green)]}>
            NEXT PRAYER
          </Text>
          <Text modifiers={[font({ size: 26, weight: 'bold' })]}>{props.nextPrayer}</Text>
          <Text modifiers={[font({ size: 15 })]}>{props.timeLabel}</Text>
          {countdown ? (
            <Text
              date={countdown}
              dateStyle="timer"
              modifiers={[font({ size: 14 }), foregroundStyle(green)]}
            />
          ) : null}
        </VStack>
        <Spacer />
        <VStack alignment="trailing">
          {props.city ? <Text modifiers={[font({ size: 12 })]}>{props.city}</Text> : null}
          {props.followingPrayer ? (
            <Text modifiers={[font({ size: 13 })]}>
              {`Then ${props.followingPrayer} ${props.followingTimeLabel}`}
            </Text>
          ) : null}
        </VStack>
      </HStack>
    );
  }

  // Home screen small (and any other family): next prayer + countdown.
  return (
    <VStack
      alignment="leading"
      modifiers={[containerBackground(PlatformColor('systemBackground'), 'widget')]}>
      <Text modifiers={[font({ size: 11, weight: 'semibold' }), foregroundStyle(green)]}>
        NEXT PRAYER
      </Text>
      <Text modifiers={[font({ size: 24, weight: 'bold' })]}>{props.nextPrayer}</Text>
      <Text modifiers={[font({ size: 15 })]}>{props.timeLabel}</Text>
      {countdown ? (
        <Text
          date={countdown}
          dateStyle="timer"
          modifiers={[font({ size: 14 }), foregroundStyle(green)]}
        />
      ) : null}
    </VStack>
  );
};

export default createWidget('PrayerWidget', PrayerWidget, EMPTY_PRAYER_WIDGET_PROPS);
