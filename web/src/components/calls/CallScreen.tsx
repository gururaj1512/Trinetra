import { Dialog } from 'radix-ui';
import { Mic, MicOff, PhoneOff, SwitchCamera, UserRound, Video, VideoOff } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { cn } from '../../lib/cn';
import { clock } from '../../lib/format';
import { openCamera } from '../../lib/calls';

function Picture({ stream, muted, className, label }: { stream: MediaStream | null; muted?: boolean; className?: string; label: string }) {
  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => { if (video.current && video.current.srcObject !== stream) video.current.srcObject = stream; }, [stream]);
  return <video ref={video} autoPlay playsInline muted={muted} aria-label={label} className={className} />;
}

/** True while the other camera sends a picture. Someone may join with sound only, or switch the camera off. */
function useHasPicture(stream: MediaStream | null) {
  const [has, setHas] = useState(false);
  useEffect(() => {
    const track = stream?.getVideoTracks()[0];
    const update = () => setHas(Boolean(track && !track.muted && track.readyState === 'live'));
    update();
    track?.addEventListener('mute', update);
    track?.addEventListener('unmute', update);
    return () => { track?.removeEventListener('mute', update); track?.removeEventListener('unmute', update); };
  }, [stream]);
  return has;
}

function Duration({ since }: { since: string }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => { const timer = window.setInterval(() => setNow(Date.now()), 1000); return () => window.clearInterval(timer); }, []);
  return <span className="tabular-nums">{clock(Math.max(0, (now - new Date(since).getTime()) / 1000))}</span>;
}

function Round({ label, onClick, off, danger, children }: { label: string; onClick: () => void; off?: boolean; danger?: boolean; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="grid justify-items-center gap-1.5 text-xs font-medium text-white">
      <span className={cn('grid size-14 place-items-center rounded-full transition-colors', danger ? 'bg-[#c62b32] hover:bg-[#a92026]' : off ? 'bg-white text-[#0a1b24]' : 'bg-white/15 hover:bg-white/25')}>{children}</span>
      {label}</button>);
}

/** The whole window during a call, the same for both people. */
export default function CallScreen({ title, note, local, remote, connected, answeredAt, facing, onEnd, onNewCamera, panel }: {
  title: string; note: string; local: MediaStream | null; remote: MediaStream | null; connected: boolean; answeredAt: string | null;
  facing: 'user' | 'environment'; onEnd: () => void; onNewCamera: (stream: MediaStream) => void; panel?: ReactNode;
}) {
  const [muted, setMuted] = useState(false);
  const [dark, setDark] = useState(false);
  const [back, setBack] = useState(facing === 'environment');
  const [cameras, setCameras] = useState(0);
  const hasPicture = useHasPicture(remote);
  const camera = local?.getVideoTracks()[0];
  useEffect(() => { void navigator.mediaDevices?.enumerateDevices().then((all) => setCameras(all.filter((d) => d.kind === 'videoinput').length)); }, [local]);
  const toggle = (kind: 'audio' | 'video', off: boolean) => local?.getTracks().filter((t) => t.kind === kind).forEach((t) => { t.enabled = !off; });
  const turn = async () => {
    camera?.stop(); // phones open one camera at a time
    const next = await openCamera(back ? 'user' : 'environment').catch(() => null);
    if (!next) return;
    if (muted) next.getAudioTracks().forEach((t) => { t.enabled = false; });
    setBack(!back);
    setDark(false);
    onNewCamera(next);
  };
  return (
    <Dialog.Root open>
      <Dialog.Portal>
        <Dialog.Content aria-describedby={undefined} onEscapeKeyDown={(e) => e.preventDefault()} onPointerDownOutside={(e) => e.preventDefault()} onInteractOutside={(e) => e.preventDefault()}
          className={cn('fixed inset-0 z-50 grid bg-[#0a1b24] text-white outline-none', panel && 'max-lg:grid-rows-[minmax(0,1fr)_auto] lg:grid-cols-[minmax(0,1fr)_24rem]')}>
          <div className="relative min-h-0 overflow-hidden">
            <Picture stream={remote} label="Picture from the other person" className={cn('absolute inset-0 size-full object-contain', !(connected && hasPicture) && 'opacity-0')} />
            {!(connected && hasPicture) && <div className="absolute inset-0 grid place-content-center justify-items-center gap-4 p-8 pb-32 text-center">
              <span className={cn('grid size-28 place-items-center rounded-full bg-white/10', !connected && 'animate-pulse')}><UserRound size={52} aria-hidden /></span>
              <p className="max-w-xs text-lg">{connected ? 'Connected with sound only' : note}</p></div>}
            <div className="absolute inset-x-0 top-0 flex items-start justify-between gap-4 bg-linear-to-b from-black/75 via-black/45 to-transparent p-4 pb-10 sm:p-6 sm:pb-12">
              <div><Dialog.Title className="notranslate text-2xl leading-tight">{title}</Dialog.Title>
                <p role="status" className="mt-1 w-fit rounded-full bg-black/55 px-2.5 py-0.5 text-sm font-medium">{connected && answeredAt ? <Duration since={answeredAt} /> : note}</p></div>
              {local && <div className="w-24 shrink-0 overflow-hidden rounded-xl border border-white/25 bg-black sm:w-40">
                {camera && !dark ? <Picture stream={local} muted label="Your own picture" className={cn('aspect-4/3 w-full object-cover', !back && '-scale-x-100')} />
                  : <p className="grid aspect-4/3 place-items-center p-2 text-center text-xs text-white/80">Your camera is off</p>}</div>}
            </div>
            <div className="absolute inset-x-0 bottom-0 flex justify-center gap-5 bg-linear-to-t from-black/60 to-transparent p-4 pt-12 sm:gap-7 sm:p-6 sm:pt-14">
              <Round label={muted ? 'Unmute' : 'Mute'} off={muted} onClick={() => { toggle('audio', !muted); setMuted(!muted); }}>{muted ? <MicOff aria-hidden /> : <Mic aria-hidden />}</Round>
              {camera && <Round label={dark ? 'Camera on' : 'Camera off'} off={dark} onClick={() => { toggle('video', !dark); setDark(!dark); }}>{dark ? <VideoOff aria-hidden /> : <Video aria-hidden />}</Round>}
              {camera && cameras > 1 && <Round label="Turn camera" onClick={() => void turn()}><SwitchCamera aria-hidden /></Round>}
              <Round label="Hang up" danger onClick={onEnd}><PhoneOff aria-hidden /></Round>
            </div>
          </div>
          {panel && <div className="min-h-0 overflow-y-auto bg-surface p-5 text-ink max-lg:max-h-[42dvh] max-lg:rounded-t-2xl">{panel}</div>}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>);
}
