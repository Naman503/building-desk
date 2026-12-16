import type { Category } from '@building-desk/shared';
import {
  Bug,
  Building2,
  DoorOpen,
  Droplets,
  KeyRound,
  type LucideIcon,
  Refrigerator,
  Thermometer,
  Wrench,
  Zap,
} from 'lucide-react-native';

/** One icon per kind of problem. The portal uses the same names from lucide-react. */
export const categoryIcon: Record<Category, LucideIcon> = {
  plumbing: Droplets,
  electrical: Zap,
  hvac: Thermometer,
  appliance: Refrigerator,
  structural: DoorOpen,
  pest_control: Bug,
  security: KeyRound,
  common_area: Building2,
  other: Wrench,
};
