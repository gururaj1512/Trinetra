import type { IncidentStatus, Role, SosStatus } from './api';
import type { Tone } from '../components/ui';

export const ROLE_NAMES: Record<Role, string> = {
  pilgrim: 'Pilgrim', volunteer: 'Volunteer', medical: 'Medical team', control: 'Control room', admin: 'Administrator',
};
export const ROLE_TEXT: Record<Role, string> = {
  pilgrim: 'Own reports, SOS requests, family group and notifications.',
  volunteer: 'Sees open lost and found reports without contact details, reports sightings, solves problems and calls a doctor for others.',
  medical: 'Answers video calls and SOS requests, sends ambulances and manages camps.',
  control: 'Reviews matches, watches cameras and alerts, assigns problems and publishes announcements.',
  admin: 'Everything above, plus accounts, the activity log, exports and system status.',
};
/** The page each role starts on after signing in. */
export const ROLE_HOME: Record<Role, string> = {
  pilgrim: '/account', volunteer: '/incidents', medical: '/medical', control: '/monitoring', admin: '/admin',
};
export const INCIDENT_KINDS = [
  ['crowding', 'Dangerous crowding'], ['blocked_path', 'Blocked path'], ['water', 'No drinking water'],
  ['sanitation', 'Toilets or waste'], ['electrical', 'Electrical danger'], ['unattended_item', 'Unattended item'],
  ['fire_risk', 'Fire risk'], ['harassment', 'Harassment'], ['other', 'Something else'],
] as const;
export const incidentName = (kind: string) => INCIDENT_KINDS.find(([id]) => id === kind)?.[1] ?? kind;
export const INCIDENT_STATUS: Record<IncidentStatus, [string, Tone]> = {
  new: ['New', 'info'], verified: ['Checked', 'warn'], in_progress: ['Being handled', 'brand'],
  resolved: ['Solved', 'good'], dismissed: ['Closed', 'neutral'],
};
export const SOS_NEEDS = [
  ['ambulance', 'Ambulance'], ['medical', 'First aid or doctor'], ['crowd', 'Crowd crush'], ['fire', 'Fire'],
  ['security', 'Threat or violence'],
] as const;
export const sosName = (need: string) => SOS_NEEDS.find(([id]) => id === need)?.[1] ?? need;
export const SOS_STATUS: Record<SosStatus, [string, Tone]> = {
  requested: ['Waiting for an answer', 'danger'], accepted: ['Accepted', 'warn'], dispatched: ['On the way', 'brand'],
  arrived: ['Arrived', 'good'], completed: ['Completed', 'neutral'], cancelled: ['Cancelled', 'neutral'],
};
export const CASE_STATUS: Record<string, [string, Tone]> = {
  open: ['Searching', 'brand'], reunited: ['Reunited', 'good'], closed: ['Closed', 'neutral'], withdrawn: ['Withdrawn', 'neutral'],
};
