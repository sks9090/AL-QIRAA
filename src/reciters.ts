/**
 * Reciters whose per-ayah audio was verified streaming (first and
 * last ayah checked) at the bitrate listed — some editions only
 * exist at 64kbps, and requesting 128 for them returns 403, which
 * is why two of the original five silently failed before.
 * Arabic names are the reciters' own names for the medallion.
 */
export type Reciter = { id: string; label: string; arabic: string; bitrate: 64 | 128 };

export const RECITERS: Reciter[] = [
  { id: 'ar.alafasy', label: 'Mishary Alafasy', arabic: 'مشاري العفاسي', bitrate: 128 },
  { id: 'ar.abdurrahmaansudais', label: 'Abdurrahman As-Sudais', arabic: 'عبد الرحمن السديس', bitrate: 64 },
  { id: 'ar.mahermuaiqly', label: 'Maher Al-Muaiqly', arabic: 'ماهر المعيقلي', bitrate: 128 },
  { id: 'ar.saoodshuraym', label: 'Saud Ash-Shuraim', arabic: 'سعود الشريم', bitrate: 64 },
  { id: 'ar.husary', label: 'Mahmoud Al-Husary', arabic: 'محمود خليل الحصري', bitrate: 128 },
  { id: 'ar.minshawi', label: 'Mohamed Al-Minshawi', arabic: 'محمد صديق المنشاوي', bitrate: 128 },
  { id: 'ar.abdulbasitmurattal', label: 'Abdul Basit (Murattal)', arabic: 'عبد الباسط عبد الصمد', bitrate: 64 },
  { id: 'ar.hudhaify', label: 'Ali Al-Hudhaify', arabic: 'علي الحذيفي', bitrate: 128 },
  { id: 'ar.shaatree', label: 'Abu Bakr Ash-Shatri', arabic: 'أبو بكر الشاطري', bitrate: 128 },
  { id: 'ar.hanirifai', label: 'Hani Ar-Rifai', arabic: 'هاني الرفاعي', bitrate: 64 },
  { id: 'ar.ahmedajamy', label: 'Ahmed Al-Ajamy', arabic: 'أحمد بن علي العجمي', bitrate: 128 },
  { id: 'ar.muhammadayyoub', label: 'Muhammad Ayyub', arabic: 'محمد أيوب', bitrate: 128 },
  { id: 'ar.muhammadjibreel', label: 'Muhammad Jibreel', arabic: 'محمد جبريل', bitrate: 128 },
  { id: 'ar.abdullahbasfar', label: 'Abdullah Basfar', arabic: 'عبد الله بصفر', bitrate: 64 },
  { id: 'ar.aymanswoaid', label: 'Ayman Sowaid', arabic: 'أيمن سويد', bitrate: 64 },
  { id: 'ar.husarymujawwad', label: 'Al-Husary (Mujawwad)', arabic: 'الحصري المجود', bitrate: 128 },
  { id: 'ar.minshawimujawwad', label: 'Al-Minshawi (Mujawwad)', arabic: 'المنشاوي المجود', bitrate: 64 },
  { id: 'ar.abdulsamad', label: 'Abdul Samad', arabic: 'عبد الصمد', bitrate: 64 },
];

export const reciterBitrate = (id: string): number =>
  RECITERS.find(r => r.id === id)?.bitrate ?? 128;
