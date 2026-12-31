import { useCallback, useEffect, useRef, useState } from 'react';
import { api, type Role } from './api';
import type { Tone } from '../components/ui';

export type CallStatus = 'ringing' | 'active' | 'ended' | 'missed' | 'cancelled';
export interface Call {
  reference: string; reason: string; caller_role: Role | null; name: string | null; details: string | null;
  place: string | null; lat: number | null; lon: number | null; status: CallStatus; doctor: string | null;
  advice: string | null; sos_reference: string | null; created_at: string; answered_at: string | null; ended_at: string | null;
  /** Staff only */
  id?: number; phone?: string; answered_by?: number | null; ended_by?: string | null; called_back_by?: string | null;
}
export interface SavedCall { reference: string; token: string | null }
export type Side = 'caller' | 'doctor';

export const CALL_REASONS = [
  ['injury', 'Injury or bleeding'], ['breathing', 'Chest pain or trouble breathing'], ['unconscious', 'Fainted or not responding'],
  ['illness', 'Fever, heat or stomach illness'], ['child', 'A child is unwell'], ['other', 'Something else'],
] as const;
export const reasonName = (reason: string) => CALL_REASONS.find(([id]) => id === reason)?.[1] ?? reason;
export const CALL_STATUS: Record<CallStatus, [string, Tone]> = {
  ringing: ['Ringing', 'danger'], active: ['In call', 'brand'], ended: ['Finished', 'good'],
  missed: ['Not answered', 'danger'], cancelled: ['Caller hung up', 'neutral'],
};

const isOpen = (call: Call) => call.status === 'ringing' || call.status === 'active';

export type LineState = 'connecting' | 'open' | 'elsewhere' | 'refused';

/** Keep one WebSocket open, and open it again after a break. */
export function useLine(path: string | null, hello: object | null, onMessage: (message: Record<string, unknown>) => void) {
  const [state, setState] = useState<LineState>('connecting');
  const socket = useRef<WebSocket | null>(null);
  const callback = useRef(onMessage);
  const greeting = JSON.stringify(hello);
  useEffect(() => { callback.current = onMessage; });
  useEffect(() => {
    if (!path) return;
    let timer = 0, tries = 0, over = false;
    const open = () => {
      const line = new WebSocket(`${location.origin.replace(/^http/, 'ws')}/api${path}`);
      socket.current = line;
      line.onopen = () => { tries = 0; if (greeting !== 'null') line.send(greeting); setState('open'); };
      line.onmessage = (event) => callback.current(JSON.parse(event.data as string) as Record<string, unknown>);
      line.onclose = ({ code }) => {
        if (over) return;
        if (code === 4001) return setState('elsewhere');
        if (code === 1008) return setState('refused');
        setState('connecting');
        timer = window.setTimeout(open, Math.min(1000 * 2 ** tries++, 10_000));
      };
    };
    open();
    return () => { over = true; window.clearTimeout(timer); socket.current?.close(); };
  }, [path, greeting]);
  const send = useCallback((data: object) => {
    if (socket.current?.readyState === WebSocket.OPEN) socket.current.send(JSON.stringify(data));
  }, []);
  return { state, send };
}

/** Camera and microphone. Falls back to sound only, so that a missing camera never stops a call. */
export async function openCamera(facing: 'user' | 'environment'): Promise<MediaStream> {
  if (!navigator.mediaDevices) throw new Error('Video calls need a secure (https) address. Call 108 instead.');
  const audio = { echoCancellation: true, noiseSuppression: true };
  try {
    return await navigator.mediaDevices.getUserMedia({ audio, video: { facingMode: facing, width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 20 } } });
  } catch {
    try {
      return await navigator.mediaDevices.getUserMedia({ audio });
    } catch {
      throw new Error('Allow the microphone and camera in your browser, then try again. If it is urgent, call 108.');
    }
  }
}

const MAX_BITRATE = 700_000; // enough for a face or a wound, light enough for a crowded mobile network
type Signal = { type: 'offer'; id: string; sdp: string } | { type: 'answer'; id: string; sdp: string } | { type: 'ice'; id: string; candidate: RTCIceCandidateInit } | { type: 'restart' };

/**
 * One call as one side sees it. The caller always makes the offer; the doctor asks for a new one when none arrives.
 * So a reload or a lost network on either side leads to a fresh connection instead of a frozen picture.
 */
export function useCall({ reference, token }: SavedCall, side: Side, local: MediaStream | null, ready: boolean) {
  const [call, setCall] = useState<Call | null>(null);
  const [together, setTogether] = useState(false);
  const [team, setTeam] = useState<{ on_duty: number; free: number } | null>(null);
  const [remote, setRemote] = useState<MediaStream | null>(null);
  const [connected, setConnected] = useState(false);
  const [failures, setFailures] = useState(0);
  const peer = useRef<{ id: string; pc: RTCPeerConnection; early: RTCIceCandidateInit[] } | null>(null);
  const sendRef = useRef<(data: Signal) => void>(() => {});
  const work = useRef(Promise.resolve()); // connection messages are handled one after the other
  const localRef = useRef(local);
  useEffect(() => { localRef.current = local; });

  const hangUpPeer = useCallback(() => { peer.current?.pc.close(); peer.current = null; setConnected(false); }, []);

  const makePeer = useCallback(async (id: string) => {
    const iceServers = await api<RTCIceServer[]>(`/calls/${reference}/ice`, { headers: token ? { 'X-Call-Token': token } : {} });
    hangUpPeer();
    const pc = new RTCPeerConnection({ iceServers });
    const current = { id, pc, early: [] };
    peer.current = current;
    pc.onicecandidate = ({ candidate }) => { if (candidate) sendRef.current({ type: 'ice', id, candidate: candidate.toJSON() }); };
    pc.ontrack = ({ streams }) => setRemote(streams[0] ?? null);
    pc.onconnectionstatechange = () => {
      if (peer.current !== current) return;
      setConnected(pc.connectionState === 'connected');
      if (pc.connectionState === 'connected') void limitBitrate(pc);
      if (pc.connectionState === 'failed') window.setTimeout(() => { if (peer.current === current) { hangUpPeer(); setFailures((n) => n + 1); } }, 1000);
    };
    return current;
  }, [reference, token, hangUpPeer]);

  const offer = useCallback(async () => {
    const { id, pc } = await makePeer(crypto.randomUUID());
    const stream = localRef.current;
    for (const kind of ['audio', 'video'] as const) {
      const track = stream?.getTracks().find((t) => t.kind === kind);
      if (track && stream) pc.addTrack(track, stream);
      else pc.addTransceiver(kind, { direction: 'recvonly' });
    }
    await pc.setLocalDescription();
    sendRef.current({ type: 'offer', id, sdp: pc.localDescription!.sdp });
  }, [makePeer]);

  const next = useCallback((step: () => Promise<void>) => {
    work.current = work.current.then(step).catch((problem: unknown) => console.warn('video connection', problem));
  }, []);

  const receive = useCallback(async (signal: Signal) => {
    if (signal.type === 'restart') return side === 'caller' ? offer() : undefined;
    if (signal.type === 'offer') {
      const current = await makePeer(signal.id);
      await current.pc.setRemoteDescription({ type: 'offer', sdp: signal.sdp });
      const stream = localRef.current;
      stream?.getTracks().forEach((track) => current.pc.addTrack(track, stream));
      await current.pc.setLocalDescription();
      sendRef.current({ type: 'answer', id: signal.id, sdp: current.pc.localDescription!.sdp });
      await Promise.all(current.early.splice(0).map((c) => current.pc.addIceCandidate(c)));
      return;
    }
    const current = peer.current;
    if (!current || current.id !== signal.id) return; // from a connection that was replaced
    if (signal.type === 'answer') {
      await current.pc.setRemoteDescription({ type: 'answer', sdp: signal.sdp });
      await Promise.all(current.early.splice(0).map((c) => current.pc.addIceCandidate(c)));
    } else if (current.pc.remoteDescription) await current.pc.addIceCandidate(signal.candidate);
    else current.early.push(signal.candidate);
  }, [side, offer, makePeer]);

  const line = useLine(ready ? `/calls/${reference}/line` : null, { token }, (message) => {
    if (message.type === 'call') {
      const latest = message.call as Call;
      setCall(latest);
      setTogether(Boolean(message.other_connected));
      if (!isOpen(latest)) hangUpPeer();
    }
    if (message.type === 'team') setTeam(message as unknown as { on_duty: number; free: number });
    if (message.type === 'signal') next(() => receive(message.data as Signal));
  });
  useEffect(() => { sendRef.current = line.send; });

  const status = call?.status;
  const live = status === 'active' && together && line.state === 'open';
  useEffect(() => {
    if (!live || peer.current) return;
    if (side === 'caller') { next(offer); return; }
    const timer = window.setInterval(() => { if (!peer.current) sendRef.current({ type: 'restart' }); }, 2500);
    return () => window.clearInterval(timer);
  }, [live, failures, side, next, offer]);
  const over = call !== null && !isOpen(call);
  useEffect(() => hangUpPeer, [hangUpPeer]);

  const replaceVideo = useCallback(async (track: MediaStreamTrack) => {
    await peer.current?.pc.getSenders().find((s) => s.track?.kind === 'video')?.replaceTrack(track);
  }, []);
  return { call, team, remote, connected: connected && !over, together, line: line.state, over, replaceVideo };
}

async function limitBitrate(pc: RTCPeerConnection) {
  const sender = pc.getSenders().find((s) => s.track?.kind === 'video');
  if (!sender) return;
  const settings = sender.getParameters();
  for (const encoding of settings.encodings ?? []) encoding.maxBitrate = MAX_BITRATE;
  await sender.setParameters(settings).catch(() => {});
}

/** Show in the browser tab that someone is calling. Returns the way back. */
export function flashTitle(): () => void {
  const before = document.title;
  document.title = 'Incoming video call · Trinetra';
  return () => { if (document.title.startsWith('Incoming')) document.title = before; };
}

let sound: AudioContext | null = null;
/** Browsers allow sound only after a tap or key press on the page, so prepare it on the first one. */
export function prepareSound() {
  sound ??= new AudioContext();
  void sound.resume();
}

/** Ring until the returned function is called: loud and two-toned for the team, soft for the person who waits. */
export function ring(kind: 'incoming' | 'waiting'): () => void {
  prepareSound();
  const context = sound!, incoming = kind === 'incoming';
  const play = () => {
    if (context.state !== 'running') return;
    for (const [i, tone] of (incoming ? [880, 660, 880, 660] : [440]).entries()) {
      const at = context.currentTime + i * 0.22, length = incoming ? 0.2 : 0.9;
      const oscillator = context.createOscillator(), volume = context.createGain();
      oscillator.frequency.value = tone;
      volume.gain.setValueAtTime(0.0001, at);
      volume.gain.exponentialRampToValueAtTime(incoming ? 0.25 : 0.05, at + 0.03);
      volume.gain.exponentialRampToValueAtTime(0.0001, at + length);
      oscillator.connect(volume).connect(context.destination);
      oscillator.start(at);
      oscillator.stop(at + length);
    }
    if (incoming) navigator.vibrate?.([300, 150, 300]);
  };
  play();
  const timer = window.setInterval(play, incoming ? 2000 : 3000);
  return () => { window.clearInterval(timer); if (incoming) navigator.vibrate?.(0); };
}
