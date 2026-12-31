import { ImagePlus, X } from 'lucide-react';
import { useState } from 'react';
import { api } from '../../lib/api';
import { Notice } from '../ui';

interface Face { x: number; y: number; w: number; h: number; quality: string }
export interface Photo { id: number; file: File; url: string; faces: Face[]; chosen: number; error?: string }

const QUALITY: Record<string, string> = {
  good: 'Clear photo', fair: 'Usable. A sharper, front-facing photo helps.', poor: 'Poor. Matches may be missed, so add a clearer photo if you can.',
};
let nextId = 1;

/** Phones produce very large photos. Shrinking them here saves mobile data and server memory. */
async function shrink(file: File): Promise<File> {
  try {
    const image = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const scale = Math.min(1, 1600 / Math.max(image.width, image.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(image.width * scale);
    canvas.height = Math.round(image.height * scale);
    canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height);
    image.close();
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.9));
    return blob ? new File([blob], 'photo.jpg', { type: 'image/jpeg' }) : file;
  } catch {
    return file;
  }
}

export default function PhotoInput({ photos, onChange, max = 4 }:
  { photos: Photo[]; onChange: (photos: Photo[]) => void; max?: number }) {
  const [checking, setChecking] = useState(false);
  const add = async (files: File[]) => {
    setChecking(true);
    const added: Photo[] = [];
    for (const original of files.slice(0, max - photos.length)) {
      const file = await shrink(original);
      const photo: Photo = { id: nextId++, file, url: URL.createObjectURL(file), faces: [], chosen: 0 };
      try {
        const form = new FormData();
        form.append('photo', file);
        photo.faces = (await api<{ faces: Face[] }>('/lost-found/photo-check', { form })).faces;
      } catch (problem) {
        photo.error = (problem as Error).message;
      }
      added.push(photo);
    }
    onChange([...photos, ...added]);
    setChecking(false);
  };
  const remove = (photo: Photo) => {
    URL.revokeObjectURL(photo.url);
    onChange(photos.filter((p) => p !== photo));
  };
  return (
    <div className="space-y-3">
      {photos.map((photo) => (
        <div key={photo.id} className="flex flex-wrap items-start gap-3 rounded-xl border border-line p-3">
          <div className="relative w-44 shrink-0">
            <img src={photo.url} alt="Chosen" className="w-full rounded" />
            {photo.faces.map((face, i) => (
              <button key={i} type="button" aria-label={`Choose face ${i + 1}`} aria-pressed={i === photo.chosen}
                onClick={() => onChange(photos.map((p) => (p === photo ? { ...p, chosen: i } : p)))}
                className={`absolute rounded border-2 ${i === photo.chosen ? 'border-green-500 ring-2 ring-white' : 'border-white/80 hover:border-accent'}`}
                style={{ left: `${face.x * 100}%`, top: `${face.y * 100}%`, width: `${face.w * 100}%`, height: `${face.h * 100}%` }} />))}
          </div>
          <div className="min-w-40 flex-1 text-sm">
            {photo.error ? <Notice kind="error">{photo.error}</Notice> : <>
              {photo.faces.length > 1 && <p className="font-semibold">{photo.faces.length} faces found. Tap the right person.</p>}
              <p>{QUALITY[photo.faces[photo.chosen].quality]}</p></>}
          </div>
          <button type="button" onClick={() => remove(photo)} aria-label="Remove photo" className="p-1"><X size={18} /></button>
        </div>))}
      {photos.length < max && (
        <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border-2 border-dashed border-line-strong bg-canvas p-6 hover:border-brand text-sm font-medium focus-within:outline-2 focus-within:outline-brand">
          <ImagePlus size={20} aria-hidden /> {checking ? 'Checking the photo…' : photos.length ? 'Add another photo' : 'Add a face photo'}
          <input type="file" accept="image/jpeg,image/png,image/webp" multiple className="sr-only" disabled={checking}
            onChange={(e) => { const files = [...(e.target.files ?? [])]; e.target.value = ''; void add(files); }} />
        </label>)}
    </div>
  );
}
