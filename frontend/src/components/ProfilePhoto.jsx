import React, { useState } from 'react';
import { Camera } from 'lucide-react';

export const defaultAvatar = '/images/default-avatar.jpg';
const photoTypes = 'image/jpeg,image/png,image/webp';

export function useProfilePhoto(storageKey) {
  const [photo, setPhoto] = useState(() => {
    try { return localStorage.getItem(storageKey) || ''; } catch { return ''; }
  });
  const [photoError, setPhotoError] = useState('');

  function selectPhoto(event) {
    const file = event.target.files[0];
    event.target.value = '';
    if (!file) return;
    if (!photoTypes.split(',').includes(file.type)) {
      setPhotoError('Choose a JPEG, PNG, or WebP image.');
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setPhotoError('Choose a photo no larger than 2 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => setPhotoError('The photo could not be opened.');
    reader.onload = () => {
      try {
        localStorage.setItem(storageKey, reader.result);
        setPhoto(reader.result);
        setPhotoError('');
      } catch {
        setPhotoError('The photo could not be saved in this browser.');
      }
    };
    reader.readAsDataURL(file);
  }

  return { photo, photoError, selectPhoto };
}

export function ProfilePhotoField({ photo, photoError, selectPhoto, className }) {
  return <>
    <label className={className}><Camera size={18} aria-hidden="true" /> {photo ? 'Change profile photo' : 'Add profile photo'}
      <input type="file" accept={photoTypes} onChange={selectPhoto} />
    </label>
    {photoError && <p role="alert">{photoError}</p>}
  </>;
}
