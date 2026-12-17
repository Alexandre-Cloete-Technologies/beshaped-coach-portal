import { getBackendFunctions, httpsCallable } from '@/lib/firebase/functions';
import type { Messages } from '@/lib/i18n/messages';

/**
 * Archiving and erasing clients through the backend callables (beshaped-backend `setClientArchived`,
 * `deleteClient`). Both need the Admin SDK (Auth account, every collection, Storage), so the portal never does
 * this from the browser.
 * - Archive: a coach (own clients) or admin. Turns off the client's sign-in and hides them; keeps all data.
 * - Delete permanently: admins only. Erases the Auth account, every doc they own and their Storage files.
 */

export async function setClientArchived(uid: string, archived: boolean): Promise<void> {
  await httpsCallable<{ uid: string; archived: boolean }, { uid: string; archived: boolean }>(
    getBackendFunctions(),
    'setClientArchived'
  )({ uid, archived });
}

export async function deleteClientPermanently(uid: string): Promise<{ deletedDocs: number; deletedFiles: number }> {
  const result = await httpsCallable<{ uid: string }, { uid: string; deletedDocs: number; deletedFiles: number }>(
    getBackendFunctions(),
    'deleteClient'
  )({ uid });
  return result.data;
}

/** A message a coach can act on. The callable's HttpsError message is its error code. */
export function clientRemovalErrorMessage(error: unknown, copy: Messages['clientsPage']['removalErrors']): string {
  const code = (error as { message?: string } | null)?.message ?? '';
  return (copy as Record<string, string>)[code] ?? copy.unknown;
}
