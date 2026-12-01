import { EventEmitter } from "../utils/EventEmitter";

/** Emitted whenever in-memory dismissal state changes (dismiss or prestige reset). */
export const PostResetRecoveryEvents = new EventEmitter<[]>();

let dismissedAugResetTimestamp: number | null = null;

export function getDismissedAugResetTimestamp(): number | null {
  return dismissedAugResetTimestamp;
}

export function setDismissedAugResetTimestamp(timestamp: number | null): void {
  dismissedAugResetTimestamp = timestamp;
  PostResetRecoveryEvents.emit();
}

/** Clears any in-memory dismissal so the recovery banner can appear on a new reset. */
export function resetPostResetBannerDismissal(): void {
  dismissedAugResetTimestamp = null;
  PostResetRecoveryEvents.emit();
}
