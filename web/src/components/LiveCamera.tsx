import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { api, messageOf } from '../lib/api.ts';
import { percent } from '../lib/format.ts';
import { useI18n } from '../lib/i18n.tsx';
import type { Box, CameraZone, LiveResult } from '../lib/types.ts';
import { CHECKS } from '../pages/Monitoring.tsx';
import { Button, ErrorNote, Field, LevelBadge, Note } from './ui.tsx';

const PAUSE_MS = 1500;
const SEND_WIDTH = 1280;

/** Uses a camera of this device. One frame at a time goes to the server, the next only after its answer. */
export function LiveCamera({ zones }: { zones: CameraZone[] }) {
  const { t } = useI18n();
  const video = useRef<HTMLVideoElement>(null);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [cameras, setCameras] = useState<MediaDeviceInfo[]>([]);
  const [checks, setChecks] = useState<string[]>(['crowd', 'faces', 'weapons']);
  const [zone, setZone] = useState('');
  const [result, setResult] = useState<LiveResult | null>(null);
  const [error, setError] = useState('');

  const start = async (deviceId?: string) => {
    setError('');
    try {
      const next = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 1920 }, ...(deviceId ? { deviceId: { exact: deviceId } } : { facingMode: 'environment' }) },
      });
      setStream(next);
      setCameras((await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput'));
    } catch {
      setError(t('The camera could not start. Allow it in your browser settings and close other apps that use it.'));
    }
  };

  useEffect(() => {
    if (video.current) video.current.srcObject = stream;
    return () => stream?.getTracks().forEach((track) => track.stop());
  }, [stream]);

  const wanted = checks.join(',');
  useEffect(() => {
    if (!stream || !wanted) return;
    const stop = new AbortController();
    const canvas = document.createElement('canvas');
    let timer = 0;
    const check = async () => {
      const source = video.current;
      if (source && source.videoWidth > 0) {
        const scale = Math.min(1, SEND_WIDTH / source.videoWidth);
        canvas.width = source.videoWidth * scale;
        canvas.height = source.videoHeight * scale;
        canvas.getContext('2d')!.drawImage(source, 0, 0, canvas.width, canvas.height);
        const frame = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.85));
        if (stop.signal.aborted) return;
        if (frame) {
          const form = new FormData();
          form.append('frame', frame, 'frame.jpg');
          form.append('checks', wanted);
          if (zone) form.append('zone_id', zone);
          try {
            setResult(await api<LiveResult>('/live/frame', { form, signal: stop.signal }));
            setError('');
          } catch (problem) {
            if (stop.signal.aborted) return;
            setError(messageOf(problem));
          }
        }
      }
      if (!stop.signal.aborted) timer = window.setTimeout(check, PAUSE_MS);
    };
    void check();
    return () => {
      stop.abort();
      clearTimeout(timer);
    };
  }, [stream, wanted, zone]);

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
      <div className="space-y-3">
        <div className="relative overflow-hidden rounded-2xl bg-stone-900">
          <video ref={video} autoPlay muted playsInline className="block min-h-60 w-full" />
          {stream && result && (
            <>
              {result.crowd?.boxes.map((box, i) => <Outline key={`c${i}`} box={box} look="border border-green-400" />)}
              {result.faces?.boxes.map((box, i) => <Outline key={`f${i}`} box={box} look="border-2 border-sky-400" />)}
              {result.weapons?.map((w, i) => (
                <Outline key={`w${i}`} box={w.box} look="border-4 border-red-500" label={`${t('possible')} ${t(w.label)} ${percent(w.score)}`} />
              ))}
            </>
          )}
          {!stream && (
            <div className="absolute inset-0 grid place-items-center">
              <Button onClick={() => start()}>{t('Start the camera')}</Button>
            </div>
          )}
        </div>
        <ErrorNote message={error} />
        {stream && (
          <Button
            look="plain"
            onClick={() => {
              setStream(null);
              setResult(null);
            }}
          >
            {t('Stop the camera')}
          </Button>
        )}
      </div>
      <div className="space-y-4">
        {result?.crowd && (
          <section className="card">
            <p className="text-sm text-stone-600">{t('People in view')}</p>
            <p className="font-display text-4xl font-semibold tabular-nums">{result.crowd.people}</p>
            <LevelBadge level={result.crowd.level} />
          </section>
        )}
        {result?.faces?.matches.map((hit) => (
          <Note key={hit.case_id} tone="warning">
            {t('Possible match for')}{' '}
            <Link to={`/lost-found/${hit.case_id}`} className="notranslate font-semibold underline">
              {hit.name || `${t('Report')} ${hit.case_id}`}
            </Link>{' '}
            ({percent(hit.score)})
          </Note>
        ))}
        <section className="card space-y-4">
          {cameras.length > 1 && (
            <Field label={t('Camera')}>
              <select className="field" onChange={(e) => start(e.target.value)}>
                {cameras.map((camera, i) => (
                  <option key={camera.deviceId} value={camera.deviceId}>
                    {camera.label || `${t('Camera')} ${i + 1}`}
                  </option>
                ))}
              </select>
            </Field>
          )}
          <Field label={t('Zone')} hint={t('Updates the crowd level of this zone.')}>
            <select className="field" value={zone} onChange={(e) => setZone(e.target.value)}>
              <option value="">{t('None')}</option>
              {zones.map((z) => (
                <option key={z.id} value={z.id}>
                  {z.name}
                </option>
              ))}
            </select>
          </Field>
          <fieldset className="space-y-2">
            <legend className="mb-1 text-sm font-medium">{t('Checks')}</legend>
            {CHECKS.map(([id, label]) => (
              <label key={id} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={checks.includes(id)}
                  className="size-5 accent-saffron-700"
                  onChange={(e) => setChecks(e.target.checked ? [...checks, id] : checks.filter((c) => c !== id))}
                />
                {t(label)}
              </label>
            ))}
          </fieldset>
        </section>
      </div>
    </div>
  );
}

function Outline({ box: [x, y, w, h], look, label }: { box: Box; look: string; label?: string }) {
  return (
    <div className={`absolute rounded ${look}`} style={{ left: `${x * 100}%`, top: `${y * 100}%`, width: `${w * 100}%`, height: `${h * 100}%` }}>
      {label && <span className="absolute -top-6 left-0 rounded bg-red-700 px-1 text-xs whitespace-nowrap text-white">{label}</span>}
    </div>
  );
}
