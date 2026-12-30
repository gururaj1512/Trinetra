import { Camera, X } from 'lucide-react';
import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { PlacePicker } from '../components/PlacePicker.tsx';
import { Button, buttonClass, ErrorNote, Field, Note, Page, Tabs, useAction } from '../components/ui.tsx';
import { api, messageOf } from '../lib/api.ts';
import { useAuth } from '../lib/auth.tsx';
import type { Spot } from '../lib/geo.ts';
import { useI18n } from '../lib/i18n.tsx';
import type { Case, PhotoCheck } from '../lib/types.ts';

interface Photo {
  id: number;
  file: File;
  url: string;
  check?: PhotoCheck;
  error?: string;
}

let nextId = 1;

export default function Report() {
  const { t } = useI18n();
  const { user } = useAuth();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const kind = params.get('kind') === 'found' ? 'found' : 'missing';
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [spot, setSpot] = useState<Spot | null>(null);
  const { busy, error, run } = useAction();

  const patch = (id: number, change: Partial<Photo>) =>
    setPhotos((old) => old.map((p) => (p.id === id ? { ...p, ...change } : p)));

  const add = (files: FileList) => {
    for (const file of [...files].slice(0, 5 - photos.length)) {
      const photo: Photo = { id: nextId++, file, url: URL.createObjectURL(file) };
      setPhotos((old) => [...old, photo]);
      const form = new FormData();
      form.append('photo', file);
      api<PhotoCheck>('/cases/check-photo', { form })
        .then((check) => patch(photo.id, { check }))
        .catch((problem) => patch(photo.id, { error: messageOf(problem) }));
    }
  };

  const usable = photos.filter((p) => p.check?.ok);
  const checking = photos.some((p) => !p.check && !p.error);

  const submit = (form: FormData) =>
    run(async () => {
      form.set('kind', kind);
      form.set('consent', 'true');
      for (const name of ['age', 'seen_at']) if (!form.get(name)) form.delete(name);
      const seen = form.get('seen_at');
      if (seen) form.set('seen_at', new Date(String(seen)).toISOString());
      if (spot) {
        form.set('lat', String(spot.lat));
        form.set('lon', String(spot.lon));
      }
      usable.forEach((photo) => form.append('photos', photo.file));
      const saved = await api<Case>('/cases', { form });
      navigate(`/lost-found/${saved.id}`, { replace: true });
    });

  return (
    <Page
      title={t(kind === 'missing' ? 'Report a missing person' : 'Report a found person')}
      intro={t(
        kind === 'missing'
          ? 'Add photos if you can. For a small child, also tell the nearest police officer now.'
          : 'Stay with the person if you can and take them to the nearest help desk.',
      )}
    >
      <div className="max-w-2xl">
        <Tabs
          value={kind}
          onChange={(value) => setParams({ kind: value }, { replace: true })}
          items={[
            ['missing', t('Someone is missing')],
            ['found', t('I found someone')],
          ]}
        />
        <form
          className="space-y-6"
          onSubmit={(event) => {
            event.preventDefault();
            void submit(new FormData(event.currentTarget));
          }}
        >
          <fieldset className="card space-y-4">
            <legend className="sr-only">{t('Photos')}</legend>
            <h2 className="text-lg">{t('Photos')}</h2>
            <p className="text-sm text-stone-600">
              {t('Up to 5 clear photos of only this person. Two or three from different days give the best result.')}
            </p>
            {photos.length > 0 && (
              <ul className="grid gap-3 sm:grid-cols-2">
                {photos.map((photo) => (
                  <PhotoRow
                    key={photo.id}
                    photo={photo}
                    onRemove={() => {
                      URL.revokeObjectURL(photo.url);
                      setPhotos((old) => old.filter((p) => p.id !== photo.id));
                    }}
                  />
                ))}
              </ul>
            )}
            {photos.length < 5 && (
              <label className={`${buttonClass('plain')} relative focus-within:outline-2`}>
                <Camera className="size-4" aria-hidden /> {t('Add photos')}
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  className="absolute inset-0 opacity-0"
                  onChange={(e) => {
                    if (e.target.files) add(e.target.files);
                    e.target.value = '';
                  }}
                />
              </label>
            )}
          </fieldset>

          <fieldset className="card grid gap-4 sm:grid-cols-2">
            <legend className="sr-only">{t('About the person')}</legend>
            <h2 className="text-lg sm:col-span-2">{t('About the person')}</h2>
            <Field label={t('Name')} hint={kind === 'found' ? t('If they can tell you.') : undefined}>
              <input name="name" maxLength={80} className="field" />
            </Field>
            <Field label={t(kind === 'found' ? 'Age, about' : 'Age')}>
              <input name="age" type="number" min={0} max={120} inputMode="numeric" className="field" />
            </Field>
            <Field label={t('Gender')}>
              <select name="gender" className="field">
                <option value="">{t('Not given')}</option>
                <option value="female">{t('female')}</option>
                <option value="male">{t('male')}</option>
                <option value="other">{t('other')}</option>
              </select>
            </Field>
            <Field label={t('Clothing')} hint={t('Colour and type, such as green saree.')}>
              <input name="clothing" maxLength={200} className="field" />
            </Field>
            <div className="sm:col-span-2">
              <Field label={t('Anything else')} hint={t('Language, health needs, marks or belongings.')}>
                <textarea name="description" rows={3} maxLength={2000} className="field" />
              </Field>
            </div>
          </fieldset>

          <fieldset className="card grid gap-4 sm:grid-cols-2">
            <legend className="sr-only">{t('Where and when')}</legend>
            <h2 className="text-lg sm:col-span-2">{t(kind === 'missing' ? 'Last seen' : 'Where they are now')}</h2>
            <Field label={t('Place')} hint={t('A gate, ghat, sector or help desk.')}>
              <input name="place" maxLength={120} className="field" />
            </Field>
            <Field label={t('Time')}>
              <input name="seen_at" type="datetime-local" className="field" />
            </Field>
            <Field label={t('Phone to call')}>
              <input name="contact_phone" type="tel" maxLength={20} defaultValue={user?.phone} className="field" />
            </Field>
            <details className="sm:col-span-2">
              <summary className="text-sm font-semibold text-saffron-800">{t('Mark the place on a map (optional)')}</summary>
              <div className="mt-3">
                <PlacePicker value={spot} onChange={setSpot} />
              </div>
            </details>
          </fieldset>

          <label className="flex gap-3 text-sm">
            <input type="checkbox" required className="mt-0.5 size-5 shrink-0 accent-saffron-700" />
            <span>
              {t(
                'I agree that the photo and details are used to find this person. Staff can see them. I can delete the report at any time, and that removes the photos too.',
              )}
            </span>
          </label>
          {photos.length > usable.length && !checking && (
            <Note tone="warning">{t('Only photos marked as good will be sent.')}</Note>
          )}
          <ErrorNote message={error} />
          <Button type="submit" busy={busy || checking} className="w-full sm:w-auto">
            {t(checking ? 'Checking photos' : 'Send report')}
          </Button>
        </form>
      </div>
    </Page>
  );
}

function PhotoRow({ photo, onRemove }: { photo: Photo; onRemove: () => void }) {
  const { t } = useI18n();
  const advice = photo.error ? [photo.error] : (photo.check?.advice ?? []);
  return (
    <li className="flex gap-3 rounded-xl border border-stone-200 p-2 text-sm">
      <img src={photo.url} alt="" className="size-24 shrink-0 rounded-lg object-cover" />
      <div className="min-w-0 flex-1">
        <p className="font-semibold">
          {t(photo.error ? 'Could not check' : !photo.check ? 'Checking' : photo.check.ok ? (advice.length ? 'Usable' : 'Good photo') : 'Not usable')}
        </p>
        {advice.map((line) => (
          <p key={line} className="text-stone-600">
            {t(line)}
          </p>
        ))}
      </div>
      <button type="button" onClick={onRemove} aria-label={t('Remove photo')} className="self-start p-1">
        <X className="size-4" aria-hidden />
      </button>
    </li>
  );
}
