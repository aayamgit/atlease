import {
  HOSTEL_CATEGORIES,
  HOSTEL_CATEGORY_LABELS,
  HOSTEL_PHOTO_CATEGORIES,
  HOSTEL_PHOTO_CATEGORY_LABELS,
  INDIA_DISTRICTS,
  INDIA_STATES,
  MAX_PHOTOS_BY_CATEGORY,
  signupHostelSchema,
  UNIT_TYPE_LABELS,
  UNIT_TYPES,
  type HostelCategory,
  type HostelDTO,
  type HostelPhotoCategory,
  type HostelPhotoDTO,
  type SignupHostelInput,
  type UnitType,
} from '@atlease/shared';
import { Alert } from 'react-native';
import { FormSection, PhoneListField, PhotoPickerField, SelectField } from '@/components/form';
import { OptionGroup, TextField } from '@/components/ui';
import { hostelPhotoSource, pickPhotos, PhotosUnavailableError } from '@/lib/photos';

export interface HostelFormState {
  name: string;
  unitType: UnitType | null;
  category: HostelCategory | null;
  /** Does the place serve food? Turns the mess (menu, meals) on. */
  mess: 'yes' | 'no' | null;
  totalRooms: string;
  totalBeds: string;
  line1: string;
  state: string | null;
  district: string | null;
  city: string;
  pincode: string;
  phones: string[];
  email: string;
  website: string;
  /** Local photo uris by the part of the hostel they show. */
  photos: Record<HostelPhotoCategory, string[]>;
}

export const noPhotos = (): Record<HostelPhotoCategory, string[]> => ({ exterior: [], rooms: [], mess: [], office: [], lobby: [], washroom: [] });

/** All chosen photos with their category, in the order the sections are shown. */
export const photoList = (photos: HostelFormState['photos']) =>
  HOSTEL_PHOTO_CATEGORIES.flatMap((category) => (photos[category] ?? []).map((uri) => ({ uri, category })));

export const emptyHostelForm = (phone = ''): HostelFormState => ({
  name: '',
  unitType: null,
  category: null,
  mess: null,
  totalRooms: '',
  totalBeds: '',
  line1: '',
  state: null,
  district: null,
  city: '',
  pincode: '',
  phones: [phone],
  email: '',
  website: '',
  photos: noPhotos(),
});

const PHOTO_HINTS: Record<HostelPhotoCategory, string> = {
  exterior: 'Building from outside, gate, entrance',
  rooms: 'Bedrooms, beds, study tables',
  mess: 'Dining area and kitchen',
  office: 'Reception or warden office',
  lobby: 'Lobby, common room, TV area',
  washroom: 'Bathrooms and toilets',
};

const UNIT_OPTIONS = UNIT_TYPES.map((value) => ({ value, label: UNIT_TYPE_LABELS[value] }));
const CATEGORY_OPTIONS = HOSTEL_CATEGORIES.map((value) => ({ value, label: HOSTEL_CATEGORY_LABELS[value] }));

const toCount = (text: string) => (text.trim() === '' ? undefined : Number(text.replace(/\D/g, '')));

/**
 * Checks the form. Returns the hostel to send, or errors keyed by field path
 * ("name", "address.state", "contactPhones.1", ...).
 */
export function validateHostelForm(
  f: HostelFormState,
): { ok: true; hostel: SignupHostelInput } | { ok: false; errors: Record<string, string> } {
  const phones = f.phones.map((p) => p.trim()).filter(Boolean);
  // The address can be added later: leave it out when nothing of it is filled in.
  const anyAddress = Boolean(f.line1.trim() || f.state || f.district || f.city.trim() || f.pincode.trim());
  const parsed = signupHostelSchema.safeParse({
    name: f.name,
    unitType: f.unitType ?? undefined,
    category: f.category ?? undefined,
    totalRooms: toCount(f.totalRooms),
    totalBeds: toCount(f.totalBeds),
    ...(f.mess ? { messEnabled: f.mess === 'yes' } : {}),
    address: anyAddress
      ? {
          line1: f.line1,
          state: f.state ?? '',
          district: f.district ?? undefined,
          city: f.city,
          pincode: f.pincode,
        }
      : undefined,
    contactPhones: phones.length > 0 ? phones : undefined,
    email: f.email.trim() || undefined,
    website: f.website.trim() || undefined,
  });
  if (parsed.success && f.mess) return { ok: true, hostel: parsed.data };
  const errors: Record<string, string> = {};
  if (!f.mess) errors.messEnabled = 'Choose whether food is served';
  if (parsed.success) return { ok: false, errors };
  for (const issue of parsed.error.issues) {
    const key = issue.path.map(String).join('.');
    errors[key] ??= key === 'address.state' ? 'Choose a state' : issue.message;
  }
  return { ok: false, errors };
}

/** The form filled in from a saved hostel, for editing. New photos start empty. */
export function formFromHostel(h: HostelDTO): HostelFormState {
  return {
    name: h.name,
    unitType: h.unitType,
    category: h.category,
    mess: h.messEnabled ? 'yes' : 'no',
    totalRooms: h.totalRooms ? String(h.totalRooms) : '',
    totalBeds: h.totalBeds ? String(h.totalBeds) : '',
    line1: h.address?.line1 ?? '',
    state: h.address?.state ?? null,
    district: h.address?.district ?? null,
    city: h.address?.city ?? '',
    pincode: h.address?.pincode ?? '',
    phones: h.contactPhones.length > 0 ? h.contactPhones.map((p) => p.replace(/^\+91/, '')) : [''],
    email: h.email ?? '',
    website: h.website ?? '',
    photos: noPhotos(),
  };
}

/**
 * The hostel fields, shared by "Add hostel", "Edit hostel" and owner sign up. `errors` keys are
 * field paths. When editing, `savedPhotos` are the hostel's photos on the server.
 */
export function HostelFormFields({
  value: f,
  onChange,
  errors,
  savedPhotos = [],
  onDeleteSaved,
}: {
  value: HostelFormState;
  onChange: (next: HostelFormState) => void;
  errors: Record<string, string>;
  savedPhotos?: readonly HostelPhotoDTO[];
  onDeleteSaved?: (photoId: string) => void;
}) {
  const set = <K extends keyof HostelFormState>(key: K, v: HostelFormState[K]) => onChange({ ...f, [key]: v });
  const districts = f.state ? (INDIA_DISTRICTS[f.state] ?? []) : [];
  // Every category always has a list, even in a form started before a category existed.
  const photos = { ...noPhotos(), ...f.photos };
  const saved = (category: HostelPhotoCategory) => savedPhotos.filter((p) => p.category === category);
  /** Room left in a category once saved photos are counted. */
  const room = (category: HostelPhotoCategory) => MAX_PHOTOS_BY_CATEGORY[category] - saved(category).length;

  const setPhotos = (category: HostelPhotoCategory, uris: string[]) =>
    onChange({ ...f, photos: { ...photos, [category]: uris.slice(0, Math.max(0, room(category))) } });

  const addPhotos = async (category: HostelPhotoCategory) => {
    const current = photos[category];
    try {
      const picked = await pickPhotos(room(category) - current.length);
      if (picked.length) setPhotos(category, [...current, ...picked.filter((u) => !current.includes(u))]);
    } catch (err) {
      Alert.alert('Could not add photos', err instanceof PhotosUnavailableError ? err.message : 'Please try again.');
    }
  };

  const phoneErrors: Record<string, string> = {};
  for (const [key, message] of Object.entries(errors)) {
    if (key === 'contactPhones') phoneErrors[''] = message;
    else if (key.startsWith('contactPhones.')) phoneErrors[key.slice('contactPhones.'.length)] = message;
  }

  return (
    <>
      <FormSection title="Hostel details">
        <TextField label="Hostel name" value={f.name} onChangeText={(v) => set('name', v)} placeholder="e.g. Aashiyana Boys Hostel" error={errors.name} />
        <OptionGroup label="Unit type" options={UNIT_OPTIONS} value={f.unitType} onChange={(v) => set('unitType', v)} error={errors.unitType} />
        <OptionGroup
          label="Mess / food included?"
          options={[
            { value: 'yes', label: 'Yes, food is served' },
            { value: 'no', label: 'No mess' },
          ]}
          value={f.mess}
          onChange={(v) => set('mess', v)}
          error={errors.messEnabled}
        />
        <OptionGroup label="For" options={CATEGORY_OPTIONS} value={f.category} onChange={(v) => set('category', v)} error={errors.category} />
      </FormSection>

      <FormSection title="Rooms and occupancy">
        <TextField
          label="Number of rooms"
          value={f.totalRooms}
          onChangeText={(v) => set('totalRooms', v.replace(/\D/g, ''))}
          keyboardType="number-pad"
          maxLength={5}
          placeholder="e.g. 20"
          error={errors.totalRooms}
        />
        <TextField
          label="Occupancy (total beds)"
          value={f.totalBeds}
          onChangeText={(v) => set('totalBeds', v.replace(/\D/g, ''))}
          keyboardType="number-pad"
          maxLength={5}
          placeholder="e.g. 48"
          hint="How many people can stay in total"
          error={errors.totalBeds}
        />
      </FormSection>

      <FormSection title="Address · optional, you can add it later">
        <SelectField
          label="State"
          value={f.state}
          options={INDIA_STATES}
          placeholder="Select state"
          onChange={(v) =>
            onChange({ ...f, state: v, district: v === f.state ? f.district : null })
          }
          error={errors['address.state']}
        />
        <SelectField
          label="District"
          value={f.district}
          options={districts}
          placeholder={f.state ? 'Select district' : 'Select a state first'}
          onChange={(v) => set('district', v)}
          disabled={!f.state}
          allowCustom
          error={errors['address.district']}
        />
        <TextField
          label="City / town"
          value={f.city}
          onChangeText={(v) => set('city', v)}
          placeholder="e.g. Indore"
          autoCapitalize="words"
          error={errors['address.city']}
        />
        <TextField
          label="Street / area"
          value={f.line1}
          onChangeText={(v) => set('line1', v)}
          placeholder="House no., street, landmark"
          error={errors['address.line1']}
        />
        <TextField
          label="Pincode"
          value={f.pincode}
          onChangeText={(v) => set('pincode', v.replace(/\D/g, ''))}
          keyboardType="number-pad"
          maxLength={6}
          error={errors['address.pincode']}
        />
      </FormSection>

      <FormSection title="Contact">
        <PhoneListField label="Mobile number" values={f.phones} onChange={(v) => set('phones', v)} errors={phoneErrors} />
        <TextField
          label="Email (optional)"
          value={f.email}
          onChangeText={(v) => set('email', v)}
          keyboardType="email-address"
          autoCapitalize="none"
          autoCorrect={false}
          placeholder="e.g. hello@aashiyana.in"
          error={errors.email}
        />
        <TextField
          label="Website (optional)"
          value={f.website}
          onChangeText={(v) => set('website', v)}
          keyboardType="url"
          autoCapitalize="none"
          autoCorrect={false}
          placeholder="e.g. aashiyana.in"
          error={errors.website}
        />
      </FormSection>

      <FormSection title="Photos">
        {HOSTEL_PHOTO_CATEGORIES.map((category) => (
          <PhotoPickerField
            key={category}
            label={HOSTEL_PHOTO_CATEGORY_LABELS[category]}
            uris={photos[category]}
            max={MAX_PHOTOS_BY_CATEGORY[category]}
            onAdd={() => void addPhotos(category)}
            onRemove={(uri) => setPhotos(category, photos[category].filter((u) => u !== uri))}
            existing={saved(category).map((p) => ({ id: p.id, source: hostelPhotoSource(p.path) }))}
            {...(onDeleteSaved ? { onRemoveExisting: onDeleteSaved } : {})}
            hint={PHOTO_HINTS[category]}
          />
        ))}
      </FormSection>
    </>
  );
}
