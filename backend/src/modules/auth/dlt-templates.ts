/**
 * atLease SMS as registered on the DLT portal (header ATLEAS). Operators deliver a text only when it
 * matches its registered template word for word, so these live in code, not in server settings.
 * Change them only after the DLT portal has approved the new text, and update both together.
 */
export const DLT = {
  senderId: 'ATLEAS',
  entityId: '1301159531158036635',
  otp: {
    templateId: '1777179808839087306',
    /** {otp} is the code. The text promises 10 minutes: keep OTP_TTL_SECONDS at 600. */
    text: '{otp} is your atLease verification code. It is valid for 10 minutes. Please do not share it with anyone. - atLease',
  },
} as const;
