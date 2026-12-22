import type { HostelPhotoCategory, SignupAccountType, SignupHostelInput } from '@atlease/shared';

/**
 * What the sign up form collected, kept in memory while the person verifies their number on the
 * next screen. Never stored on the phone.
 */
export interface SignupDraft {
  accountType: SignupAccountType;
  name: string;
  phone: string;
  hostel?: SignupHostelInput;
  /** Local photos, uploaded once the account exists. */
  photos: Array<{ uri: string; category: HostelPhotoCategory }>;
}

let draft: SignupDraft | null = null;

export const setSignupDraft = (next: SignupDraft) => {
  draft = next;
};
export const getSignupDraft = () => draft;
export const clearSignupDraft = () => {
  draft = null;
};
