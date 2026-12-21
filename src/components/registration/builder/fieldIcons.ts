import {
  AlignLeft,
  Calendar,
  Camera,
  CheckSquare,
  CircleDot,
  Flag,
  Hash,
  Heading,
  ListChecks,
  ListFilter,
  Lock,
  Mail,
  PencilLine,
  Paperclip,
  Phone,
  Star,
  ToggleLeft,
  Type,
  Users,
} from "lucide-react";
import type { FieldConfig, RegistrationFieldType } from "@/lib/registration/fieldTypes";
import { PHOTO_PRESET, isPhotoField } from "@/lib/registration/photo";

export const FIELD_ICONS = {
  text: Type,
  textarea: AlignLeft,
  email: Mail,
  phone: Phone,
  number: Hash,
  date: Calendar,
  select: ListFilter,
  multiselect: ListChecks,
  radio: CircleDot,
  checkbox: CheckSquare,
  boolean: ToggleLeft,
  rating: Star,
  federation: Flag,
  player_federation_ids: Hash,
  club: Users,
  file: Paperclip,
  section_header: Heading,
} satisfies Record<RegistrationFieldType, typeof Type>;

export function fieldIcon(type: string) {
  if (type === PHOTO_PRESET) return Camera;
  if (type === "custom") return PencilLine;
  return Object.hasOwn(FIELD_ICONS, type) ? FIELD_ICONS[type as RegistrationFieldType] : Lock;
}

/** Icon for a saved field; image-only file fields show the Photo icon. */
export function builderFieldIcon(field: { type: RegistrationFieldType; config?: FieldConfig }) {
  return isPhotoField(field) ? Camera : FIELD_ICONS[field.type];
}
