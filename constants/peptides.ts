/**
 * Preset peptide list shown in "Add Cycle".
 *
 * Names and a default unit only. Deliberately NO doses, protocols, benefits
 * or vendor links — the app is a tracker, not a source of dosing advice.
 * Keeping it that way is what keeps us on the right side of App Store 1.4.1/1.4.2
 * and Google Play's Health + Unapproved Substances policies.
 */

export type PeptideCategory =
  | 'Metabolic & GLP-1'
  | 'Recovery & Repair'
  | 'Growth Hormone'
  | 'Cognitive & Mood'
  | 'Longevity'
  | 'Immune'
  | 'Skin, Hair & Tanning'
  | 'Sexual Health & Hormonal'
  | 'Sleep'
  | 'Other';

export interface PeptidePreset {
  id: string;
  name: string;
  category: PeptideCategory;
  /** Unit the vial is usually labelled in — pre-fills the form, user can change it. */
  defaultUnit: 'mg' | 'mcg' | 'IU';
  aliases?: string[];
}

export const PEPTIDE_CATEGORIES: PeptideCategory[] = [
  'Metabolic & GLP-1',
  'Recovery & Repair',
  'Growth Hormone',
  'Cognitive & Mood',
  'Longevity',
  'Immune',
  'Skin, Hair & Tanning',
  'Sexual Health & Hormonal',
  'Sleep',
  'Other',
];

const p = (
  id: string,
  name: string,
  category: PeptideCategory,
  defaultUnit: PeptidePreset['defaultUnit'] = 'mg',
  aliases?: string[],
): PeptidePreset => ({ id, name, category, defaultUnit, aliases });

export const PEPTIDES: PeptidePreset[] = [
  // Metabolic & GLP-1
  p('semaglutide', 'Semaglutide', 'Metabolic & GLP-1', 'mg', ['ozempic', 'wegovy', 'glp-1']),
  p('tirzepatide', 'Tirzepatide', 'Metabolic & GLP-1', 'mg', ['mounjaro', 'zepbound']),
  p('retatrutide', 'Retatrutide', 'Metabolic & GLP-1', 'mg'),
  p('liraglutide', 'Liraglutide', 'Metabolic & GLP-1', 'mg', ['saxenda', 'victoza']),
  p('cagrilintide', 'Cagrilintide', 'Metabolic & GLP-1', 'mg'),
  p('aod-9604', 'AOD-9604', 'Metabolic & GLP-1', 'mg'),
  p('tesamorelin', 'Tesamorelin', 'Metabolic & GLP-1', 'mg', ['egrifta']),

  // Recovery & Repair
  p('bpc-157', 'BPC-157', 'Recovery & Repair', 'mg'),
  p('tb-500', 'TB-500', 'Recovery & Repair', 'mg', ['thymosin beta-4', 'tb4']),
  p('bpc-tb-blend', 'BPC-157 / TB-500 Blend', 'Recovery & Repair', 'mg', ['wolverine']),
  p('kpv', 'KPV', 'Recovery & Repair', 'mg'),
  p('peg-mgf', 'PEG-MGF', 'Recovery & Repair', 'mg'),
  p('mgf', 'MGF', 'Recovery & Repair', 'mg', ['mechano growth factor']),
  p('ara-290', 'ARA-290', 'Recovery & Repair', 'mg', ['cibinetide']),

  // Growth Hormone
  p('cjc-1295-no-dac', 'CJC-1295 (no DAC)', 'Growth Hormone', 'mg', ['mod grf 1-29']),
  p('cjc-1295-dac', 'CJC-1295 with DAC', 'Growth Hormone', 'mg'),
  p('ipamorelin', 'Ipamorelin', 'Growth Hormone', 'mg'),
  p('cjc-ipa-blend', 'CJC-1295 / Ipamorelin Blend', 'Growth Hormone', 'mg'),
  p('sermorelin', 'Sermorelin', 'Growth Hormone', 'mg'),
  p('ghrp-2', 'GHRP-2', 'Growth Hormone', 'mg'),
  p('ghrp-6', 'GHRP-6', 'Growth Hormone', 'mg'),
  p('hexarelin', 'Hexarelin', 'Growth Hormone', 'mg'),
  p('hgh', 'HGH (Somatropin)', 'Growth Hormone', 'IU', ['somatropin', 'growth hormone']),
  p('igf-1-lr3', 'IGF-1 LR3', 'Growth Hormone', 'mcg'),

  // Cognitive & Mood
  p('semax', 'Semax', 'Cognitive & Mood', 'mg'),
  p('selank', 'Selank', 'Cognitive & Mood', 'mg'),
  p('na-semax-amidate', 'N-Acetyl Semax Amidate', 'Cognitive & Mood', 'mg'),

  // Longevity
  p('epitalon', 'Epitalon', 'Longevity', 'mg', ['epithalon']),
  p('mots-c', 'MOTS-c', 'Longevity', 'mg'),
  p('ss-31', 'SS-31', 'Longevity', 'mg', ['elamipretide']),
  p('humanin', 'Humanin', 'Longevity', 'mg'),
  p('nad', 'NAD+', 'Longevity', 'mg'),
  p('foxo4-dri', 'FOXO4-DRI', 'Longevity', 'mg'),

  // Immune
  p('thymosin-alpha-1', 'Thymosin Alpha-1', 'Immune', 'mg', ['ta1', 'zadaxin']),
  p('thymalin', 'Thymalin', 'Immune', 'mg'),
  p('ll-37', 'LL-37', 'Immune', 'mg'),

  // Skin, Hair & Tanning
  p('ghk-cu', 'GHK-Cu', 'Skin, Hair & Tanning', 'mg', ['copper peptide']),
  p('melanotan-1', 'Melanotan I', 'Skin, Hair & Tanning', 'mg', ['afamelanotide']),
  p('melanotan-2', 'Melanotan II', 'Skin, Hair & Tanning', 'mg', ['mt2']),

  // Sexual Health & Hormonal
  p('pt-141', 'PT-141', 'Sexual Health & Hormonal', 'mg', ['bremelanotide']),
  p('kisspeptin-10', 'Kisspeptin-10', 'Sexual Health & Hormonal', 'mg'),
  p('oxytocin', 'Oxytocin', 'Sexual Health & Hormonal', 'IU'),
  p('hcg', 'HCG', 'Sexual Health & Hormonal', 'IU'),
  p('gonadorelin', 'Gonadorelin', 'Sexual Health & Hormonal', 'mg'),

  // Sleep
  p('dsip', 'DSIP', 'Sleep', 'mg', ['delta sleep-inducing peptide']),
];

export function findPeptide(id?: string | null): PeptidePreset | undefined {
  if (!id) return undefined;
  return PEPTIDES.find((pep) => pep.id === id);
}

export function searchPeptides(query: string): PeptidePreset[] {
  const q = query.trim().toLowerCase();
  if (!q) return PEPTIDES;
  return PEPTIDES.filter(
    (pep) =>
      pep.name.toLowerCase().includes(q) ||
      pep.category.toLowerCase().includes(q) ||
      (pep.aliases ?? []).some((a) => a.includes(q)),
  );
}
