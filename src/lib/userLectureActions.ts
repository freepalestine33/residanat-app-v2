import { db } from '../db/db';
import { queueSyncChange } from './syncEvents';
import { deleteCustomCard } from './customCards';

export async function deleteUserLecture(id: string) {
  const deletedAt = new Date().toISOString();
  await queueSyncChange('lectures', id, 'delete', {
    id,
    updated_at: deletedAt,
    deleted_at: deletedAt,
  });
  await db.userLectures.delete(id);
}

/** Remove a generated lecture and the cards added or edited on it, so it can be generated again. */
export async function deleteGeneratedLecture(id: string) {
  const rows = await db.customCards.where('lectureId').equals(id).toArray();
  for (const { gid } of rows) await deleteCustomCard(gid);
  await deleteUserLecture(id);
}
