import {
  ref,
  uploadBytes,
  getDownloadURL,
  listAll,
} from 'firebase/storage';
import { storage } from './config';

/**
 * Upload a file to Firebase Storage
 */
export const uploadFile = async (
  file: File,
  path: string
): Promise<string> => {
  try {
    const storageRef = ref(storage, path);
    const snapshot = await uploadBytes(storageRef, file);
    const downloadURL = await getDownloadURL(snapshot.ref);
    return downloadURL;
  } catch (error) {
    console.error('Error uploading file:', error);
    throw error;
  }
};

/**
 * List all files in a directory with their download URLs
 */
export const listFilesWithUrls = async (
  path: string
): Promise<{ name: string; url: string }[]> => {
  try {
    const { items } = await listAll(ref(storage, path));
    const urls = await Promise.all(
      items.map(async (item) => ({
        name: item.name,
        url: await getDownloadURL(item),
      }))
    );
    return urls;
  } catch (error) {
    console.error('Error listing files with URLs:', error);
    throw error;
  }
};
