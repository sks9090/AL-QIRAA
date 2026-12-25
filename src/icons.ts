/**
 * Cross-platform icon names.
 *
 * The app names icons with SF Symbol names (iOS). SF Symbols do not
 * exist on Android/web, so passing a bare string to SymbolView renders
 * nothing there — that is why play/pause and every other glyph were
 * invisible on Android. Every SF name used in the app is mapped here
 * to its Material Symbols equivalent, and `symbolName()` hands
 * SymbolView the { ios, android, web } object it needs so the same
 * <Icon name="play.fill" /> renders a real, filled glyph everywhere.
 *
 * scripts/check-icons.mjs fails if a name used in app/ or src/ is
 * missing from this map, or if a Material name is not a real symbol.
 */
import type { AndroidSymbol } from 'expo-symbols';

export const ANDROID_SYMBOL: Record<string, AndroidSymbol> = {
  // Playback — the reported bug: these must never be blank.
  'play.fill': 'play_arrow',
  'play.circle.fill': 'play_circle',
  'pause.fill': 'pause',
  'pause.circle.fill': 'pause_circle',
  'stop.fill': 'stop',
  'backward.fill': 'skip_previous',
  'backward.end.fill': 'skip_previous',
  'forward.end.fill': 'skip_next',
  'forward.fill': 'skip_next',
  'speaker.wave.2': 'volume_up',
  'speaker.wave.2.fill': 'volume_up',
  'waveform': 'graphic_eq',
  'repeat': 'repeat',
  'shuffle': 'shuffle',
  'music.note.list': 'queue_music',
  'music.note': 'music_note',
  'photo': 'image',
  'photo.fill': 'image',
  'list.bullet': 'format_list_bulleted',
  'arrow.down': 'arrow_downward',
  'line.3.horizontal': 'drag_handle',

  // Navigation / chrome
  'chevron.left': 'chevron_left',
  'chevron.right': 'chevron_right',
  'chevron.down': 'expand_more',
  'chevron.up': 'expand_less',
  'arrow.right': 'arrow_forward',
  'arrow.right.circle.fill': 'arrow_circle_right',
  'arrow.up.right': 'arrow_outward',
  'arrow.down.circle': 'download',
  'arrow.down.circle.fill': 'download',
  'arrow.clockwise': 'refresh',
  'globe': 'language',
  'bolt.fill': 'bolt',
  'arrow.counterclockwise': 'restart_alt',
  'arrow.triangle.2.circlepath': 'sync',
  'arrow.uturn.backward.circle.fill': 'undo',
  'ellipsis': 'more_horiz',
  'ellipsis.circle': 'more_horiz',
  'ellipsis.circle.fill': 'more_horiz',
  'xmark': 'close',
  'xmark.circle.fill': 'cancel',
  'magnifyingglass': 'search',
  'slider.horizontal.3': 'tune',
  'square.and.arrow.up': 'share',
  'square.and.arrow.down': 'download',
  'rectangle.portrait.and.arrow.right': 'logout',

  // Reading / library
  'book': 'menu_book',
  'book.fill': 'menu_book',
  'book.closed': 'book',
  'book.closed.fill': 'book',
  'book.pages.fill': 'auto_stories',
  'text.book.closed': 'library_books',
  'text.book.closed.fill': 'library_books',
  'character.book.closed.fill': 'library_books',
  'character': 'translate',
  'bookmark': 'bookmark_border',
  'bookmark.fill': 'bookmark',
  'note.text': 'sticky_note_2',
  'doc.text.fill': 'description',
  'textformat': 'text_fields',
  'textformat.size': 'format_size',
  'target': 'target',
  'pencil': 'edit',
  'trash': 'delete',
  'trash.fill': 'delete',
  'camera.fill': 'photo_camera',

  // Status / feedback
  'checkmark': 'check',
  'checkmark.circle': 'check_circle_outline',
  'checkmark.circle.fill': 'check_circle',
  'checkmark.seal.fill': 'verified',
  'checkmark.shield.fill': 'verified_user',
  'seal': 'workspace_premium',
  'exclamationmark.circle.fill': 'error',
  'info.circle.fill': 'info',
  'circle': 'radio_button_unchecked',
  'circle.dashed': 'radio_button_unchecked',
  'circle.dotted': 'radio_button_unchecked',
  'circle.lefthalf.filled': 'contrast',
  'minus': 'remove',
  'minus.circle': 'remove_circle_outline',
  'plus': 'add',
  'mic.fill': 'mic',
  'arrow.up': 'arrow_upward',
  'wifi.slash': 'wifi_off',
  'app.badge': 'apps',

  // Account / privacy
  'person.fill': 'person',
  'person.2.fill': 'people',
  'person.crop.circle': 'account_circle',
  'person.crop.circle.fill': 'account_circle',
  'person.crop.circle.badge.plus': 'person_add',
  'square.and.pencil': 'edit_note',
  'person.crop.circle.badge.clock': 'account_circle',
  'lock.shield': 'shield',
  'lock.shield.fill': 'shield',
  'lock.rotation': 'lock_reset',
  'lock.fill': 'lock',
  'phone.fill': 'call',
  'eye': 'visibility',
  'eye.fill': 'visibility',
  'eye.slash.fill': 'visibility_off',
  'envelope.fill': 'mail',
  'envelope.badge.fill': 'mark_email_unread',
  // Brand mark has no Material equivalent; ui.tsx draws it as SVG
  // off iOS. This entry only keeps the map total if that path changes.
  'apple.logo': 'phone_iphone',

  // Prayer / time / place
  'clock': 'schedule',
  'clock.fill': 'schedule',
  'clock.arrow.circlepath': 'history',
  'calendar': 'calendar_month',
  'bell': 'notifications',
  'bell.fill': 'notifications',
  'bell.badge.fill': 'notification_important',
  'bell.slash': 'notifications_off',
  'bell.slash.fill': 'notifications_off',
  'location.fill': 'location_on',
  'location.north.fill': 'navigation',
  'location.north.line.fill': 'navigation',
  'location.slash.fill': 'location_off',
  'mappin.and.ellipse': 'place',
  'sun.horizon': 'wb_twilight',
  'sun.horizon.fill': 'wb_twilight',
  'sunrise.fill': 'wb_twilight',
  'sunset.fill': 'wb_twilight',
  'sun.max.fill': 'wb_sunny',
  'sun.min.fill': 'brightness_5',
  'moon.fill': 'dark_mode',
  'moon.stars.fill': 'nights_stay',
  'moon.zzz.fill': 'bedtime',

  // Adhkar categories / misc
  'hands.sparkles': 'volunteer_activism',
  'hands.sparkles.fill': 'volunteer_activism',
  'house': 'home',
  'house.fill': 'home',
  'building.columns.fill': 'mosque',
  'airplane': 'flight',
  'fork.knife': 'restaurant',
  'heart.fill': 'favorite',
  'flame.fill': 'local_fire_department',
  'cross.case.fill': 'medical_services',
  'leaf.fill': 'eco',
  'sparkles': 'auto_awesome',
  'text.bubble': 'chat_bubble',
  'text.bubble.fill': 'chat_bubble',
  'arrow.up.circle.fill': 'arrow_circle_up',
  'questionmark.circle.fill': 'help',
  'star.fill': 'star',
  'graduationcap.fill': 'school',
  'briefcase.fill': 'work',
  'gift.fill': 'redeem',
  'brain.fill': 'psychology',
};

/** Material name for an SF name; never undefined, so never blank. */
export function androidSymbolFor(name: string): AndroidSymbol {
  return ANDROID_SYMBOL[name] ?? 'circle';
}

/** Name object SymbolView needs to render on iOS, Android and web. */
export function symbolName(name: string): {
  ios: string; android: AndroidSymbol; web: AndroidSymbol;
} {
  const android = androidSymbolFor(name);
  return { ios: name, android, web: android };
}
