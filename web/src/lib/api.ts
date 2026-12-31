import type { CallStatus } from './calls';

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

/** FastAPI returns a string, or a list of field problems. */
export function errorText(detail: unknown, status: number): string {
  if (typeof detail === 'string') return detail;
  if (Array.isArray(detail)) {
    return detail
      .map((item: { loc?: unknown[]; msg?: string }) =>
        `${String(item.loc?.at(-1) ?? 'value').replaceAll('_', ' ')}: ${item.msg ?? 'not valid'}`)
      .join('. ');
  }
  return status >= 500 ? 'The server had a problem. Please try again.' : 'The request could not be completed.';
}

interface Options {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  json?: unknown;
  form?: FormData;
  headers?: Record<string, string>;
  signal?: AbortSignal;
}

export async function api<T>(path: string, { method, json, form, headers, signal }: Options = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      method: method ?? (json !== undefined || form ? 'POST' : 'GET'),
      headers: { ...(json !== undefined && { 'Content-Type': 'application/json' }), ...headers },
      body: json !== undefined ? JSON.stringify(json) : form,
      signal,
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new ApiError(0, 'Cannot reach the server. Check your connection.');
  }
  if (response.status === 204) return undefined as T;
  const body = await response.json().catch(() => null);
  if (!response.ok) throw new ApiError(response.status, errorText(body?.detail, response.status));
  return body as T;
}

export const mediaUrl = (name: string) => `/api/media/${name}`;

export type Level = 'low' | 'moderate' | 'high' | 'critical';
export type Role = 'pilgrim' | 'volunteer' | 'medical' | 'control' | 'admin';
export type Permission =
  | 'cases.view' | 'cases.review' | 'footage.use' | 'alerts.view' | 'alerts.manage' | 'zones.manage' | 'sos.view'
  | 'sos.manage' | 'camps.manage' | 'calls.answer' | 'incidents.work' | 'incidents.manage' | 'announcements.manage' | 'overview.view'
  | 'exports.create' | 'users.manage' | 'audit.view' | 'system.view';
export interface User {
  id: number; name: string; email: string; phone: string | null; role: Role; emergency_name: string | null;
  emergency_phone: string | null; medical_notes: string | null; created_at: string; must_change_password: boolean; on_duty: boolean;
  permissions: Permission[];
}
export interface Announcement {
  id: number; title: string; body: string | null; severity: 'info' | 'warning' | 'critical';
  audience: 'everyone' | 'staff'; author: string; created_at: string; expires_at: string | null;
}
export type IncidentStatus = 'new' | 'verified' | 'in_progress' | 'resolved' | 'dismissed';
export interface Incident {
  id: number; reference: string; kind: string; title: string; description: string; place: string | null; lat: number;
  lon: number; photo: string | null; phone?: string | null; status: IncidentStatus; priority: 'normal' | 'urgent';
  assigned_to: number | null; assignee: string | null; mine: boolean; created_at: string; updated_at: string;
  history: { status: IncidentStatus; at: string; by?: string; note?: string | null }[];
}
export interface PublicIncident { kind: string; title: string; place: string | null; lat: number; lon: number; status: IncidentStatus; updated_at: string }
export interface MySpace {
  cases: { reference: string; kind: 'missing' | 'found'; status: string; name: string | null; place: string | null; created_at: string; confirmed: number; being_reviewed: number }[];
  sos: { reference: string; need: string; status: SosStatus; ambulance: string | null; eta_minutes: number | null; created_at: string }[];
  calls: { reference: string; reason: string; status: CallStatus; doctor: string | null; advice: string | null; sos_reference: string | null; created_at: string }[];
  incidents: { reference: string; kind: string; place: string | null; status: IncidentStatus; created_at: string }[];
  family: { name: string; code: string; members: number } | null;
}

export interface EventInfo {
  name: string; lat: number; lon: number; assistant: 'gemini' | 'built-in'; max_upload_mb: number; demo: boolean;
  traffic: boolean; registration: boolean;
}
export interface Zone {
  id: number; name: string; kind: 'crowd' | 'assembly'; lat: number; lon: number; area_m2: number | null;
}
export interface ZoneCrowd extends Zone {
  people: number | null; level: Level | null; density: number | null; measured_at: string | null;
}
export interface Alert {
  id: number; kind: string; severity: 'info' | 'warning' | 'critical'; title: string; detail: string | null;
  link: string | null; snapshot: string | null; status: 'open' | 'acknowledged' | 'resolved'; updated_at: string;
}
export type Check = 'crowd' | 'weapons' | 'scenes' | 'faces';
export interface Camera {
  id: number; name: string; kind: 'browser' | 'stream'; source: string | null; zone_id: number | null;
  zone_name: string | null; enabled: number; checks: Check[]; status: 'waiting' | 'live' | 'offline' | 'error';
  status_detail: string | null; last_frame_at: string | null; has_preview: boolean;
  last_result: { people?: number; level?: Level; threats: { kind: string; score: number }[]; sightings: number } | null;
}
export interface Place {
  id: string; category: string; name: string | null; local_name: string | null; lat: number; lon: number;
  phone: string | null; hours: string | null; religion: string | null; deity: string | null; website: string | null;
  address: string | null; emergency: boolean; distance_km: number;
}
export interface Camp {
  id: number; name: string; lat: number; lon: number; phone: string | null; beds: number; beds_free: number;
  is_open: number;
}
export interface Sighting {
  id: number; case_id: number; source: 'video' | 'camera' | 'report'; score: number; strength: 'strong' | 'possible';
  frames: number; start_seconds: number | null; end_seconds: number | null; seen_at: string | null;
  place: string | null; lat: number | null; lon: number | null; snapshot: string | null; face: string | null;
  status: 'pending' | 'confirmed' | 'rejected'; created_at: string; camera_name?: string | null;
  case_name?: string | null; reference?: string; note?: string | null; reported_by?: string | null;
  other_id?: number | null; other_reference?: string | null; other_name?: string | null;
  other_contact?: string | null; other_phone?: string | null; other_photo?: string | null;
}
export interface Threat {
  kind: string; title: string; confidence: 'likely' | 'possible'; score: number; frames: number;
  start: number; end: number; snapshot: string;
}
export interface JobResult {
  checks: Check[]; duration: number; frames: number; place: string | null; risk: string;
  timeline: { seconds: number; people?: number; level?: Level }[]; threats: Threat[];
  crowd?: {
    peak: number; average: number; level: Level; method: 'detection' | 'density'; density: number | null;
    hotspots: { area: string; share: number }[]; staffing: { police: number; medics: number };
    original: string; heatmap: string; video: string | null;
  };
  lost_people?: { cases_searched: number; frames_searched: number; sightings: Sighting[] };
}
export interface Job {
  id: string; status: 'queued' | 'running' | 'done' | 'failed'; progress: number; filename: string;
  error: string | null; created_at: string; finished_at: string | null; result?: JobResult | null;
}
export type SosStatus = 'requested' | 'accepted' | 'dispatched' | 'arrived' | 'completed' | 'cancelled';
export interface Sos {
  id: number; reference: string; need: string; name: string | null; phone: string; details: string | null;
  people: number; lat: number; lon: number; status: SosStatus; ambulance: string | null; eta_minutes: number | null;
  history: { status: SosStatus; at: string }[]; created_at: string;
}
export interface Conditions {
  score: number | null; level: Level | null; checked_at: string;
  factors: { name: string; score: number | null; reason: string }[];
  data: {
    warnings?: { age_seconds: number; source: string; items: {
      identifier: string; event: string; severity: string; headline: string | null; headline_hi: string | null;
      instruction: string | null; sender: string | null; effective: string | null; expires: string }[] };
    air?: { age_seconds: number; source: string; aqi: number; pm2_5: number; pm10: number; hours: { time: string; aqi: number }[] };
    weather?: {
      age_seconds: number; source: string;
      now: { temperature: number; feels_like: number; humidity: number; rain: number; wind: number; gusts: number;
        visibility: number | null; summary: string };
      hours: { time: string; temperature: number; rain: number; rain_chance: number | null; gusts: number }[];
      days: { date: string; summary: string; high: number; low: number; rain: number; rain_chance: number | null }[];
    };
    river?: {
      age_seconds: number; source: string; today: number; usual: number; ratio: number | null;
      peak: { date: string; discharge: number }; series: { date: string; discharge: number }[];
    };
    earthquake?: { age_seconds: number; source: string; radius_km: number;
      events: { magnitude: number; place: string; time: string; distance_km: number }[] };
    crowd?: { zones: ZoneCrowd[]; worst: Level | null };
  };
}
