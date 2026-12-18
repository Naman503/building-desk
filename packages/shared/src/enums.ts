/** `admin` runs system settings (AI providers); it sees no buildings and no requests. */
export const ROLES = ['tenant', 'technician', 'manager', 'admin'] as const;
export type Role = (typeof ROLES)[number];
export const ROLE_LABELS: Record<Role, string> = {
  tenant: 'Tenant',
  technician: 'Technician',
  manager: 'Manager',
  admin: 'Admin',
};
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

/** When the tenant would like the technician to come. */
export const BEST_TIMES = ['morning', 'afternoon', 'evening', 'any'] as const;
export type BestTime = (typeof BEST_TIMES)[number];

/** The shape the tenant app draws for a building. */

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

export const BEST_TIME_LABELS: Record<BestTime, string> = {
  morning: 'Morning',
  afternoon: 'Afternoon',
  evening: 'Evening',
  any: 'Any time',
};

export const URGENCY_LABELS: Record<Urgency, string> = {
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  emergency: 'Emergency',
};

/** Photo limits, enforced by the API and checked early by the apps. */
/** A photo is "processing" from upload until its cleaned copy and thumbnail are ready. */
export const PHOTO_STATUSES = ['processing', 'ready'] as const;
export type PhotoStatus = (typeof PHOTO_STATUSES)[number];

export const PHOTO_LIMITS = {
  maxBytes: 8 * 1024 * 1024,
  maxPerRequest: 5,
  /** Detected from the file's bytes, not its name or declared type. */
  acceptedTypes: ['image/jpeg', 'image/png', 'image/webp'],
} as const;

/** Where AI suggestions come from. `local` is any OpenAI-compatible server, such as Ollama. */
export const AI_PROVIDERS = ['anthropic', 'openai', 'gemini', 'local'] as const;
export type AiProvider = (typeof AI_PROVIDERS)[number];
export const AI_PROVIDER_LABELS: Record<AiProvider, string> = {
  anthropic: 'Anthropic (Claude)',
  openai: 'OpenAI',
  gemini: 'Google Gemini',
  local: 'Local model',
};
/** The AI features an admin can switch on and off. */
export const AI_FEATURES = ['triage', 'duplicates', 'helpers'] as const;
export type AiFeature = (typeof AI_FEATURES)[number];
