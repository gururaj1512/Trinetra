import type { RequestStatus } from './types.ts';

export const REQUEST_KINDS: Record<string, string> = {
  sos: 'SOS',
  injury: 'Injury or fall',
  breathing: 'Trouble breathing',
  heart: 'Chest pain',
  heat: 'Heat, fever or fainting',
  pregnancy: 'Pregnancy',
  other: 'Something else',
};

export const STATUS_TEXT: Record<RequestStatus, string> = {
  pending: 'Request received',
  assigned: 'Ambulance assigned',
  en_route: 'On the way',
  arrived: 'Arrived',
  completed: 'Completed',
  cancelled: 'Cancelled',
};
