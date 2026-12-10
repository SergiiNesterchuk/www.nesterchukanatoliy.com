/**
 * Метадані YouTube-відео, вбудованих в описи товарів і статті блогу (для VideoObject).
 *
 * uploadDate обов'язкова для Google. Беремо справжню дату публікації з YouTube
 * (напр. `yt-dlp --print "%(upload_date)s" <url>`), не вигадуємо.
 * Відео, якого тут немає, просто не отримує VideoObject.
 */
export interface YouTubeVideoMeta {
  name: string;
  /** ISO 8601 з часовою зоною, напр. "2024-03-11T08:30:56Z" */
  uploadDate: string;
  description?: string;
}

export const YOUTUBE_VIDEOS: Record<string, YouTubeVideoMeta> = {
  // Сторінка набору бордоської суміші
  R3sggjXfves: {
    name: "Детальна відео інструкція по приготуванню Бордоської 3% рідини",
    uploadDate: "2026-12-06T10:00:09Z",
  },
  // Стаття «Як приготувати Бордоську суміш»
  yXwPjVnU8AY: {
    name: "Приготування бордоської 3% рідини",
    uploadDate: "2024-03-11T08:30:56Z",
  },
};
