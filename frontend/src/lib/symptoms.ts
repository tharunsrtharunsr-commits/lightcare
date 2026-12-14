export interface SymptomFilterChip {
  label: string;
  query: string;
}

export const COMMON_HEALTH_FILTERS: SymptomFilterChip[] = [
  { label: 'Fever & Cold', query: 'fever' },
  { label: 'Common Diseases', query: 'common diseases' },
  { label: 'Cough & Flu', query: 'cough' },
  { label: 'Headache & Migraine', query: 'headache' },
  { label: 'Skin & Rash', query: 'skin rash' },
  { label: 'Child Fever & Care', query: 'child fever' },
  { label: 'BP & Chest Care', query: 'bp' },
  { label: 'Joint & Back Pain', query: 'joint pain' },
  { label: 'Women & Maternity', query: 'pregnancy' },
  { label: 'Eye Redness & Vision', query: 'eye' },
  { label: 'Ear & Throat (ENT)', query: 'ear pain' },
  { label: 'Stress & Sleep', query: 'stress' },
];
