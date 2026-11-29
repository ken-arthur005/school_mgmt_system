import { z } from 'zod';
import { photoUrlSchema } from './common';

/** Photos are shrunk on the phone to a JPEG no longer than this on either side. */
export const PHOTO_MAX_PIXELS = 512;
/** The API refuses anything bigger; a 512 px JPEG is far smaller. */
export const PHOTO_MAX_BYTES = 300 * 1024;
export const PHOTO_CONTENT_TYPE = 'image/jpeg';

export const photoResponseSchema = z.object({ photoUrl: photoUrlSchema });
export type PhotoResponse = z.infer<typeof photoResponseSchema>;

/**
 * `POST /photos/links`: short-lived links for photos of people the caller may see. The device's
 * offline copy holds who has a photo, never the picture; links need the internet.
 */
export const photoLinksRequestSchema = z.strictObject({
  items: z
    .array(z.object({ kind: z.enum(['student', 'guardian']), id: z.uuid() }))
    .min(1)
    .max(100),
});
export type PhotoLinksRequest = z.infer<typeof photoLinksRequestSchema>;

/** Only people with a photo the caller may see are listed. */
export const photoLinksResponseSchema = z.object({
  links: z.array(z.object({ id: z.uuid(), url: z.url() })),
});
export type PhotoLinksResponse = z.infer<typeof photoLinksResponseSchema>;
