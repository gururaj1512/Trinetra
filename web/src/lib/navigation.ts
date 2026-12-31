import {
  Activity, Ambulance, CloudSun, HeartHandshake, House, Landmark, LayoutDashboard, MapPinned, Megaphone, MonitorDot,
  ScanFace, ServerCog, Siren, Stethoscope, TriangleAlert, UserRound, Users, Video, Wrench, type LucideIcon,
} from 'lucide-react';
import type { Permission, User } from './api';

export interface NavItem { to: string; text: string; icon: LucideIcon; about?: string; needs?: Permission }
export interface NavGroup { title: string; items: NavItem[] }

export const PUBLIC_ITEMS: NavItem[] = [
  { to: '/lost-found', text: 'Lost & Found', icon: ScanFace, about: 'Report someone missing or found. Photos are compared with other reports and camera footage.' },
  { to: '/map', text: 'Map', icon: MapPinned, about: 'Find hospitals, water, toilets and police, and walk the less crowded way.' },
  { to: '/family', text: 'Family', icon: HeartHandshake, about: 'Share your location in a private group and see when someone is too far away.' },
  { to: '/conditions', text: 'Conditions', icon: CloudSun, about: 'Official warnings, weather, air, river and crowding in one place.' },
  { to: '/sacred-sites', text: 'Sacred sites', icon: Landmark, about: 'Temples and ghats around the Sangam, with directions.' },
  { to: '/report', text: 'Report a problem', icon: TriangleAlert, about: 'Dry taps, blocked paths, loose wires. The control room sends someone.' },
  { to: '/doctor', text: 'Video call a doctor', icon: Stethoscope, about: 'The first free member of the medical team picks up, sees the problem and tells you what to do.' },
  { to: '/sos', text: 'SOS', icon: Siren, about: 'Send your location to the medical team and follow the ambulance.' },
];
const WORK: NavGroup[] = [
  { title: 'Work', items: [
    { to: '/monitoring', text: 'Control room', icon: MonitorDot, needs: 'footage.use' },
    { to: '/analysis', text: 'Analyse footage', icon: Video, needs: 'footage.use' },
    { to: '/medical', text: 'Medical desk', icon: Ambulance, needs: 'sos.view' },
    { to: '/lost-found?tab=review', text: 'People search', icon: ScanFace, needs: 'cases.view' },
    { to: '/incidents', text: 'Problems', icon: Wrench, needs: 'incidents.work' },
    { to: '/doctor', text: 'Call a doctor', icon: Stethoscope, needs: 'cases.view' },
  ] },
  { title: 'Manage', items: [
    { to: '/admin', text: 'Overview', icon: LayoutDashboard, needs: 'overview.view' },
    { to: '/admin/announcements', text: 'Announcements', icon: Megaphone, needs: 'announcements.manage' },
    { to: '/admin/people', text: 'People and roles', icon: Users, needs: 'users.manage' },
    { to: '/admin/activity', text: 'Activity log', icon: Activity, needs: 'audit.view' },
    { to: '/admin/system', text: 'System status', icon: ServerCog, needs: 'system.view' },
  ] },
];
export const HOME: NavItem = { to: '/', text: 'Home', icon: House };
export const MINE: NavItem = { to: '/account', text: 'My space', icon: UserRound };

export const isStaff = (user: User | null) => Boolean(user && user.role !== 'pilgrim');

/** The staff menu holds only the pages that this person's role can open. */
export function workGroups(user: User | null): NavGroup[] {
  return WORK
    .map((group) => ({ ...group, items: group.items.filter((item) => item.needs && user?.permissions.includes(item.needs)) }))
    .filter((group) => group.items.length > 0);
}
