import { Platform } from 'react-native';

/**
 * Reconstitution / dosage calculator.
 *
 * Off on iOS: App Store Review Guideline 1.4.2 only allows drug dosage
 * calculators from manufacturers, hospitals, universities, insurers,
 * pharmacies or FDA-cleared apps. On iOS the user types syringe units in
 * themselves and the app never computes them.
 *
 * On for Android (and web, for development previews).
 */
export const CALCULATOR_ENABLED = Platform.OS !== 'ios';
