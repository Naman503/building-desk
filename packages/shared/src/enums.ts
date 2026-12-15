export const ROLES = ['tenant', 'technician', 'manager'] as const;
export type Role = (typeof ROLES)[number];
export const STAFF_ROLES = ['technician', 'manager'] as const satisfies readonly Role[];

export const REQUEST_STATUSES = [
  'open',
  'assigned',
  'in_progress',
  'on_hold',
  'resolved',
  'closed',
  'cancelled',
] as const;
export type RequestStatus = (typeof REQUEST_STATUSES)[number];

/** Statuses where work is still expected. */
export const ACTIVE_STATUSES = [
  'open',
  'assigned',
  'in_progress',
  'on_hold',
] as const satisfies readonly RequestStatus[];

export const CATEGORIES = [
  'plumbing',
  'electrical',
  'hvac',
  'appliance',
  'structural',
  'pest_control',
  'security',
  'common_area',
  'other',
] as const;
export type Category = (typeof CATEGORIES)[number];

export const URGENCIES = ['low', 'medium', 'high', 'emergency'] as const;
export type Urgency = (typeof URGENCIES)[number];

export const STATUS_LABELS: Record<RequestStatus, string> = {
  open: 'Open',
  assigned: 'Assigned',
  in_progress: 'In progress',
  on_hold: 'On hold',
  resolved: 'Resolved',
  closed: 'Closed',
  cancelled: 'Cancelled',
};

export const CATEGORY_LABELS: Record<Category, string> = {
  plumbing: 'Plumbing',
  electrical: 'Electrical',
  hvac: 'Heating & cooling',
  appliance: 'Appliance',
  structural: 'Walls, doors & windows',
  pest_control: 'Pest control',
  security: 'Locks & security',
  common_area: 'Common area',
  other: 'Other',
};

export const URGENCY_LABELS: Record<Urgency, string> = {
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  emergency: 'Emergency',
};
