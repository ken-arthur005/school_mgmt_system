import { z } from 'zod';
import { timestampSchema } from './common';

/**
 * `POST /devices`: called after every sign-in. The id is generated on the device and kept there;
 * the label says what kind of device it is (never personal data).
 */
export const deviceRegisterSchema = z.strictObject({
  id: z.uuid(),
  label: z.string().trim().min(1).max(100),
});
export type DeviceRegister = z.infer<typeof deviceRegisterSchema>;

export const deviceSchema = z.object({
  id: z.uuid(),
  /** Shown as D1, D2… and later used in provisional receipt numbers. */
  code: z.number().int().positive(),
  label: z.string(),
});
export type Device = z.infer<typeof deviceSchema>;

export const deviceListResponseSchema = z.object({
  items: z.array(
    deviceSchema.extend({
      lastUserName: z.string(),
      lastSeenAt: timestampSchema,
    }),
  ),
});
export type DeviceListResponse = z.infer<typeof deviceListResponseSchema>;

/** The header every call from a registered device carries. */
export const DEVICE_HEADER = 'x-device-id';

/** "D3" for code 3. */
export const deviceCode = (code: number): string => `D${code}`;
