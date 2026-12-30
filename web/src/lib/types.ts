export type Role = 'pilgrim' | 'admin' | 'medical';
export type CrowdLevel = 'low' | 'moderate' | 'high' | 'critical';
export type HazardLevel = 'low' | 'moderate' | 'high' | 'severe';

export interface User {
  id: number;
  name: string;
  email: string;
  phone: string;
  role: Role;
}

export interface Alert {
  id: number;
  kind: string;
  severity: 'info' | 'warning' | 'critical';
  title: string;
  body: string;
  link: string;
  acknowledged: boolean;
  created_at: string;
}

export interface Advisory {
  id: number;
  kind: 'closure' | 'diversion' | 'notice';
  title: string;
  lat: number;
  lon: number;
}

export interface Zone {
  id: number;
  name: string;
  lat: number;
  lon: number;
  visible_area_m2: number | null;
  people: number | null;
  density: number | null;
  level: CrowdLevel | null;
  measured_at: string | null;
}

export interface CameraZone extends Zone {
  camera_url: string;
  camera_error: string;
}

export interface CaseHit {
  case_id: number;
  name: string;
  score: number;
  file: string;
}

export interface CrowdResult {
  peak: number;
  typical: number;
  series: { second: number; people: number }[];
  movement: { direction: string; against_percent: number; opposing: boolean; speed_percent: number } | null;
  level: CrowdLevel;
  density: number | null;
  basis: 'density' | 'coverage';
  staffing: { officers: number; medics: number; rule: string };
  people_image: string;
  heatmap_image: string;
}

export interface WeaponEvent {
  label: string;
  score: number;
  likely: boolean;
  first_second: number;
  last_second: number;
  samples: number;
  image: string;
}

export interface Analysis {
  id: number;
  zone_id: number | null;
  filename: string;
  checks: string[];
  detail: string;
  status: 'queued' | 'running' | 'done' | 'failed';
  progress: number;
  error: string | null;
  result: {
    kind: 'photo' | 'video';
    frames: number;
    duration: number;
    crowd?: CrowdResult;
    weapons?: WeaponEvent[];
    faces?: { people: number; matches: CaseHit[] };
  } | null;
  created_at: string;
}

export type Box = [number, number, number, number];

export interface LiveResult {
  crowd?: { people: number; level: CrowdLevel; density: number | null; boxes: Box[] };
  weapons?: { label: string; score: number; box: Box }[];
  faces?: { boxes: Box[]; matches: CaseHit[] };
}

export interface Match {
  id: number;
  other_case_id: number | null;
  zone_name: string | null;
  source: string;
  file: string;
  score: number;
  strength: 'strong' | 'possible' | 'details';
  first_second: number | null;
  last_second: number | null;
  seen_at: string;
  decision: 'pending' | 'confirmed' | 'rejected';
}

export interface Case {
  id: number;
  kind: 'missing' | 'found';
  name: string;
  age: number | null;
  gender: string;
  clothing: string;
  description: string;
  place: string;
  lat: number | null;
  lon: number | null;
  seen_at: string | null;
  contact_phone: string;
  status: 'open' | 'located' | 'closed';
  created_at: string;
  photos: { id: number; file: string; quality: number }[];
  matches: Match[];
  under_review: number;
  staff_notes: string;
}

export interface PhotoCheck {
  ok: boolean;
  quality: number;
  faces: number;
  advice: string[];
}

export interface FaceHit {
  kind: 'missing' | 'found' | 'footage';
  case_id: number | null;
  label: string;
  file: string;
  score: number;
  strength: 'strong' | 'possible';
  seen_at: string;
}

export interface Member {
  user_id: number;
  name: string;
  phone: string;
  lat: number | null;
  lon: number | null;
  accuracy_m: number | null;
  updated_at: string | null;
  fresh: boolean;
  distance_m: number | null;
}

export interface Group {
  id: number;
  name: string;
  code: string;
  alert_distance_m: number;
  is_owner: boolean;
  members: Member[];
}

export interface Ambulance {
  id: number;
  name: string;
  phone: string;
  lat: number | null;
  lon: number | null;
  located_at: string | null;
  active: boolean;
  busy: boolean;
}

export type RequestStatus = 'pending' | 'assigned' | 'en_route' | 'arrived' | 'completed' | 'cancelled';

export interface MedicalRequest {
  id: number;
  kind: string;
  description: string;
  phone: string;
  lat: number;
  lon: number;
  status: RequestStatus;
  history: { status: RequestStatus; at: string; by: string }[];
  created_at: string;
  requester: string;
  ambulance: Ambulance | null;
  eta_minutes: number | null;
}

export interface Hazard {
  kind: string;
  level: HazardLevel;
  value: string;
  reason: string;
  source: string;
  advice: string;
}

export interface Outlook {
  level: HazardLevel | null;
  summary: string;
  hazards: Hazard[];
  unavailable: string[];
  current: { temperature_2m: number; relative_humidity_2m: number; wind_speed_10m: number } | null;
  hours: { time: string; temperature: number; rain: number; code: number }[];
  river: { date: string; flow: number; forecast: boolean }[];
  earthquakes: { magnitude: number; place: string; time: number; distance_km: number }[];
  data_age_seconds: number;
}

export interface Place {
  name: string;
  name_hi?: string;
  detail?: string;
  kind: string;
  lat: number;
  lon: number;
}

export interface Hospital {
  name: string;
  lat: number;
  lon: number;
  phone: string;
  emergency: boolean;
  distance_km: number;
}

export interface Route {
  mode: 'foot' | 'car';
  distance_m: number;
  duration_s: number;
  geometry: { type: 'LineString'; coordinates: [number, number][] };
  warnings: string[];
  avoided: string[];
  steps: { type: string; turn: string; road: string; distance_m: number; lat: number; lon: number }[];
}
