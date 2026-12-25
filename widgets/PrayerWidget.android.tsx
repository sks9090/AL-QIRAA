/**
 * Android home-screen prayer widget (expo-widgets, Jetpack Compose).
 *
 * Android has no timeline API in expo-widgets and no live-ticking
 * timer text, so this shows the next prayer + its time and is refreshed
 * by updateSnapshot on every app open / settings change (see
 * widgets/syncPrayerWidget.ts). The iOS Lock Screen widget and Live
 * Activity carry the ticking countdown; Android lock-screen widgets
 * are not a stock Android surface.
 *
 * Only ever loaded in a development/production build. The component
 * body must stay self-contained ('widget' directive serialisation).
 */
import { Column, Text } from '@expo/ui/jetpack-compose';
import { background, fillMaxSize, paddingAll } from '@expo/ui/jetpack-compose/modifiers';
import { createWidget } from 'expo-widgets';
import { EMPTY_PRAYER_WIDGET_PROPS, type PrayerWidgetProps } from './types';

const PrayerWidget = (props: PrayerWidgetProps) => {
  'widget';

  const synced = props.nextPrayerAt > 0 && props.nextPrayer.length > 0;

  return (
    <Column
      modifiers={[fillMaxSize(), background('#06281A'), paddingAll(16)]}
      verticalArrangement="center">
      <Text color="#00BF62" style={{ fontSize: 11, fontWeight: 'bold' }}>
        NEXT PRAYER
      </Text>
      {synced ? (
        <>
          <Text color="#FFFFFF" style={{ fontSize: 26, fontWeight: 'bold' }}>
            {props.nextPrayer}
          </Text>
          <Text color="#FFFFFF" style={{ fontSize: 16 }}>
            {props.timeLabel}
          </Text>
          {props.followingPrayer ? (
            <Text color="#B9E7CF" style={{ fontSize: 13 }}>
              {`Then ${props.followingPrayer} ${props.followingTimeLabel}`}
            </Text>
          ) : null}
          {props.city ? (
            <Text color="#B9E7CF" style={{ fontSize: 12 }}>
              {props.city}
            </Text>
          ) : null}
        </>
      ) : (
        <Text color="#FFFFFF" style={{ fontSize: 14 }}>
          Open ALQIRAA to set prayer times
        </Text>
      )}
    </Column>
  );
};

export default createWidget('PrayerWidget', PrayerWidget, EMPTY_PRAYER_WIDGET_PROPS);
