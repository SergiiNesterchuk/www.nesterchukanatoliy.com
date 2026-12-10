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
  // Чекають підтвердження власника — див. звіт:
  // R3sggjXfves — набір бордоської суміші
  // yXwPjVnU8AY — стаття про бордоську суміш
};
