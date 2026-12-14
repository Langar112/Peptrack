import React, { useState, useEffect, useRef } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { useColors } from '@/hooks/useColors';
import { api, type CreateCycleInput } from '@/services/api';
import { useSettings } from '@/contexts/SettingsContext';
import { DisclaimerModal } from '@/components/DisclaimerModal';
import { CYCLE_COLORS, CYCLE_COLOR_FOREGROUND, type CycleColor } from '@/constants/colors';
import { CALCULATOR_ENABLED } from '@/constants/features';
import { confirm, notify } from '@/lib/confirm';
import { sanityWarnings } from '@/lib/sanity';
import { SyringeGauge } from '@/components/SyringeGauge';
import { TimePickerSheet, to12h } from '@/components/TimePickerSheet';
import { DatePickerSheet, formatLongDate } from '@/components/DatePickerSheet';
import { durationLabel } from '@/lib/lowSupply';
import { normalizeTimes } from '@/services/localDb';
import { findPeptide } from '@/constants/peptides';
import { calculateDosage } from '@/services/dosageCalc';
import { toLocalDateString, parseLocalDate } from '@/lib/schedule';

const DAY_OPTIONS = [
  { label: 'Mo', value: 'monday' },
  { label: 'Tu', value: 'tuesday' },
  { label: 'We', value: 'wednesday' },
  { label: 'Th', value: 'thursday' },
  { label: 'Fr', value: 'friday' },
  { label: 'Sa', value: 'saturday' },
  { label: 'Su', value: 'sunday' },
];

const EVENLY_SPACED: Record<number, string[]> = {
  1: ['monday'],
  2: ['monday', 'thursday'],
  3: ['monday', 'wednesday', 'friday'],
  4: ['monday', 'tuesday', 'thursday', 'saturday'],
  5: ['monday', 'tuesday', 'wednesday', 'friday', 'saturday'],
  6: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'],
  7: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'],
};

type FrequencyType = 'daily' | 'every_other_day' | 'specific_days' | 'times_per_week' | 'every_x_days';

function todayISO(): string {
  return toLocalDateString(new Date());
}

/** Last day of an N-week cycle (an 8-week cycle starting Mon ends on a Sun). */
function addWeeks(dateStr: string, weeks: number): string {
  const d = parseLocalDate(dateStr);
  d.setDate(d.getDate() + weeks * 7 - 1);
  return toLocalDateString(d);
}

export default function AddCycleScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const params = useLocalSearchParams<{
    prefillPeptide?: string; prefillVialAmount?: string; prefillVialUnit?: string;
    prefillBacWater?: string; prefillDose?: string; prefillDoseUnit?: string;
    prefillVolumeMl?: string; prefillSyringeUnits?: string; prefillSyringeSize?: string;
    prefillPeptideId?: string; custom?: string;
    editId?: string;
  }>();
  const { settings, updateSettings } = useSettings();
  const topPad = Platform.OS === 'web' ? 20 : insets.top;

  // Compound fields
  const [peptideName, setPeptideName] = useState(params.prefillPeptide ?? '');
  const [peptideId, setPeptideId] = useState(params.prefillPeptideId ?? '');
  const [vialAmount, setVialAmount] = useState(params.prefillVialAmount ?? '');
  const [vialUnit, setVialUnit] = useState(params.prefillVialUnit ?? 'mg');
  const [bacWater, setBacWater] = useState(params.prefillBacWater ?? '');
  const [desiredDose, setDesiredDose] = useState(params.prefillDose ?? '');
  const [doseUnit, setDoseUnit] = useState(params.prefillDoseUnit ?? 'mcg');
  const [calculatedVolumeMl, setCalculatedVolumeMl] = useState(params.prefillVolumeMl ?? '');
  const [calculatedSyringeUnits, setCalculatedSyringeUnits] = useState(params.prefillSyringeUnits ?? '');
  const [syringeSize, setSyringeSize] = useState(params.prefillSyringeSize ?? settings.defaultSyringeSize ?? '1.0');

  // Cycle info
  const [cycleName, setCycleName] = useState('');
  const [cycleColor, setCycleColor] = useState<CycleColor>('teal');
  const [startDate, setStartDate] = useState(todayISO());
  const [durationType, setDurationType] = useState<'weeks' | 'date' | 'ongoing'>('weeks');
  const [durationWeeks, setDurationWeeks] = useState('8');
  const [endDate, setEndDate] = useState('');
  const [datePicker, setDatePicker] = useState<'start' | 'end' | null>(null);

  // Schedule
  const [freqType, setFreqType] = useState<FrequencyType>('daily');
  const [selectedDays, setSelectedDays] = useState<string[]>([]);
  const [timesPerWeek, setTimesPerWeek] = useState('3');
  const [intervalDays, setIntervalDays] = useState('2');
  const [injectionTimes, setInjectionTimes] = useState<string[]>(['any']);
  // Which time chip the picker is editing: an index, 'new', or null (closed).
  const [timePicker, setTimePicker] = useState<number | 'new' | null>(null);

  const [isSaving, setIsSaving] = useState(false);
  const [isLoadingExistingCycle, setIsLoadingExistingCycle] = useState(Boolean(params.editId));
  const [showSummary, setShowSummary] = useState(false);
  const [unitDropdown, setUnitDropdown] = useState<'vial' | 'dose' | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);
  const disclaimerAccepted = settings.disclaimerAccepted;
  const [showDisclaimer, setShowDisclaimer] = useState(false);

  // Android: work out volume + syringe units from the vial numbers as you type.
  // iOS: never computed (App Store 1.4.2) — the user enters units themselves.
  useEffect(() => {
    if (!CALCULATOR_ENABLED) return;
    const calc = calculateDosage({
      vialAmount: parseFloat(vialAmount),
      vialUnit: vialUnit as any,
      bacWaterMl: parseFloat(bacWater),
      desiredDose: parseFloat(desiredDose),
      doseUnit: doseUnit as any,
      syringeCapacity: parseFloat(syringeSize) === 0.5 ? 50 : 100,
    });
    if (calc.ok) {
      setCalculatedVolumeMl(String(Math.round(calc.result.volumeMl * 10000) / 10000));
      setCalculatedSyringeUnits(String(Math.round(calc.result.syringeUnits * 10) / 10));
    }
  }, [vialAmount, vialUnit, bacWater, desiredDose, doseUnit, syringeSize]);

  // New cycle: fill in the user's OWN numbers from their last cycle of this peptide.
  const [rememberedFrom, setRememberedFrom] = useState<string | null>(null);
  useEffect(() => {
    if (params.editId || !(params.prefillPeptideId || params.prefillPeptide)) return;
    if (params.prefillDose) return; // came from the calculator with numbers already
    api.cycles.lastSetupFor(params.prefillPeptideId || null, params.prefillPeptide || null).then((last) => {
      if (!last) return;
      const opt = (v: string) => (Number(v) > 0 ? v : '');
      setDesiredDose(opt(last.desiredDose));
      setDoseUnit(last.doseUnit);
      setVialAmount(opt(last.vialAmount));
      setVialUnit(last.vialUnit);
      setBacWater(opt(last.bacWaterMl));
      if (!CALCULATOR_ENABLED) setCalculatedSyringeUnits(opt(last.syringeUnits));
      setRememberedFrom(last.startedOn);
    }).catch(() => {});
  }, []);

  useEffect(() => {
    if (!params.editId) {
      setIsLoadingExistingCycle(false);
      return;
    }

    let active = true;
    const optionalInput = (value: string) => Number(value) === 0 ? '' : value;

    api.cycles.get(params.editId)
      .then(({ cycle }) => {
        if (!active) return;
        setPeptideName(cycle.customCompoundName ?? cycle.catalogName ?? '');
        setPeptideId(cycle.peptideCatalogId ?? '');
        setVialAmount(optionalInput(cycle.vialAmount));
        setVialUnit(cycle.vialUnit);
        setBacWater(optionalInput(cycle.bacWaterMl));
        setDesiredDose(cycle.desiredDose);
        setDoseUnit(cycle.doseUnit);
        setCalculatedVolumeMl(optionalInput(cycle.calculatedVolumeMl));
        setCalculatedSyringeUnits(optionalInput(cycle.calculatedSyringeUnits));
        setSyringeSize(cycle.syringeCapacityMl);
        setCycleName(cycle.cycleName ?? '');
        if (CYCLE_COLORS.some((option) => option.value === cycle.color)) {
          setCycleColor(cycle.color as CycleColor);
        }
        setStartDate(cycle.startDate);

        if (cycle.ongoing) {
          setDurationType('ongoing');
          setDurationWeeks('');
          setEndDate('');
        } else if (cycle.durationWeeks !== null) {
          setDurationType('weeks');
          setDurationWeeks(String(cycle.durationWeeks));
          setEndDate('');
        } else {
          setDurationType('date');
          setDurationWeeks('');
          setEndDate(cycle.endDate ?? '');
        }

        const rule = cycle.scheduleRule;
        if (rule) {
          if (rule.frequencyType === 'every_x_days' && rule.intervalDays === 2) {
            setFreqType('every_other_day');
          } else if (['daily', 'specific_days', 'times_per_week', 'every_x_days'].includes(rule.frequencyType)) {
            setFreqType(rule.frequencyType as FrequencyType);
          }
          setSelectedDays(rule.daysOfWeek ?? []);
          setTimesPerWeek(rule.injectionsPerWeek != null ? String(rule.injectionsPerWeek) : '3');
          setIntervalDays(rule.intervalDays != null ? String(rule.intervalDays) : '2');
          setInjectionTimes(normalizeTimes(rule.injectionTimes));
        }
      })
      .catch(() => {
        if (active) notify('Error', 'Unable to load this cycle for editing.');
      })
      .finally(() => {
        if (active) setIsLoadingExistingCycle(false);
      });

    return () => { active = false; };
  }, [params.editId]);

  // Compute end date for display
  const computedEndDate =
    durationType === 'weeks' && startDate && durationWeeks
      ? addWeeks(startDate, parseInt(durationWeeks) || 0)
      : durationType === 'date' ? endDate
      : null;

  const computedDurationWeeks = durationType === 'weeks' ? parseInt(durationWeeks) || null : null;

  const toggleDay = (day: string) => {
    setSelectedDays((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day]
    );
  };

  const handleEvenlydistribute = () => {
    const n = freqType === 'times_per_week' ? parseInt(timesPerWeek) || 3 : selectedDays.length || 3;
    const clamped = Math.min(Math.max(n, 1), 7);
    setSelectedDays(EVENLY_SPACED[clamped] ?? EVENLY_SPACED[3]);
    Haptics.selectionAsync();
  };

  const validate = (): string | null => {
    if (!peptideName.trim()) return 'Enter the peptide or compound name.';
    const dose = Number.parseFloat(desiredDose);
    if (!Number.isFinite(dose) || dose <= 0) {
      return 'Enter a valid desired dose before saving this cycle.';
    }
    if (durationType === 'date') {
      if (!endDate) return 'Pick an end date, or choose Weeks or Ongoing.';
      if (endDate <= startDate) return 'End date must be after your first dose.';
    }
    if (!freqType) return 'Select an injection frequency before saving this cycle.';
    if ((freqType === 'specific_days' || freqType === 'times_per_week') && selectedDays.length === 0) {
      return 'Select at least one injection day before saving this cycle.';
    }
    if (new Set(selectedDays).size !== selectedDays.length) {
      return 'Select each injection day only once.';
    }
    if (freqType === 'times_per_week') {
      const count = Number.parseInt(timesPerWeek, 10);
      if (!Number.isInteger(count) || count < 1 || count > 7) {
        return 'Enter between 1 and 7 injections per week.';
      }
      if (selectedDays.length !== count) {
        return 'Select one day for each planned injection per week.';
      }
    }
    if (freqType === 'every_x_days') {
      const interval = Number.parseInt(intervalDays, 10);
      if (!Number.isInteger(interval) || interval < 1) {
        return 'Enter an injection interval of at least 1 day.';
      }
    }
    const validTime = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
    if (injectionTimes.length === 0 || injectionTimes.some((time) => time !== 'any' && !validTime.test(time))) {
      return 'Enter a valid injection time or use any time.';
    }

    const optionalNumbers = [
      { label: 'vial amount', value: vialAmount },
      { label: 'BAC water amount', value: bacWater },
      { label: 'calculated volume', value: calculatedVolumeMl },
      { label: 'calculated syringe units', value: calculatedSyringeUnits },
    ];

    for (const field of optionalNumbers) {
      if (!field.value.trim()) continue;
      const value = Number.parseFloat(field.value);
      if (!Number.isFinite(value) || value < 0) {
        return `Enter a valid ${field.label} before saving this cycle.`;
      }
    }

    return null;
  };

  // Validate, then warn about likely typos ("5000 mg?") before the summary/disclaimer.
  const trySave = async () => {
    const err = validate();
    if (err) {
      setValidationError(err);
      notify('Missing Information', err);
      return;
    }
    setValidationError(null);
    const warnings = sanityWarnings({
      vialAmount: parseFloat(vialAmount),
      vialUnit,
      bacWaterMl: parseFloat(bacWater),
      desiredDose: parseFloat(desiredDose),
      doseUnit,
      syringeUnits: parseFloat(calculatedSyringeUnits),
      syringeCapacityUnits: parseFloat(syringeSize) === 0.5 ? 50 : 100,
    });
    if (warnings.length) {
      const go = await confirm('Double-check these numbers', warnings.join('\n\n'), 'They’re right', false);
      if (!go) return;
    }
    if (!params.editId) {
      // Catch an accidental second cycle for the same peptide.
      const name = peptideName.trim().toLowerCase();
      const { cycles: existing } = await api.cycles.list();
      const twin = existing.find((c) =>
        (c.status === 'active' || c.status === 'paused') &&
        (c.customCompoundName ?? c.catalogName ?? '').trim().toLowerCase() === name,
      );
      if (twin) {
        const go = await confirm(
          `You already have a ${peptideName.trim()} cycle`,
          'Adding another will put a second set of doses on your calendar. Add it anyway?',
          'Add another',
          false,
        );
        if (!go) return;
      }
    }
    if (!disclaimerAccepted) setShowDisclaimer(true);
    else setShowSummary(true);
  };

  const savingRef = useRef(false);
  const handleSave = async () => {
    // A ref (not state) so a fast double-tap can't save the cycle twice.
    if (savingRef.current) return;
    const err = validate();
    if (err) {
      setValidationError(err);
      notify('Missing Information', err);
      return;
    }

    setValidationError(null);
    savingRef.current = true;
    setIsSaving(true);
    try {
      const scheduleRule = buildScheduleRule();
      const optionalNumber = (value: string) => {
        const parsed = Number.parseFloat(value);
        return Number.isFinite(parsed) ? parsed : 0;
      };
      const preset = findPeptide(peptideId);
      const payload: CreateCycleInput = {
        peptideCatalogId: preset && preset.name === peptideName.trim() ? preset.id : undefined,
        customCompoundName: peptideName.trim(),
        cycleName: params.editId ? cycleName.trim() || null : cycleName.trim() || undefined,
        color: cycleColor,
        vialAmount: optionalNumber(vialAmount),
        vialUnit,
        bacWaterMl: optionalNumber(bacWater),
        desiredDose: Number.parseFloat(desiredDose),
        doseUnit,
        calculatedVolumeMl: optionalNumber(calculatedVolumeMl),
        calculatedSyringeUnits: optionalNumber(calculatedSyringeUnits),
        syringeCapacityMl: Number.parseFloat(syringeSize) || 1.0,
        startDate,
        endDate: durationType === 'ongoing' ? null : computedEndDate || null,
        durationWeeks: durationType === 'weeks' ? computedDurationWeeks : null,
        ongoing: durationType === 'ongoing',
        scheduleRule,
      };

      // Reminders are rescheduled automatically after any data change.
      if (params.editId) {
        await api.cycles.update(params.editId, payload);
      } else {
        await api.cycles.create(payload);
      }

      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setShowSummary(false);
      if (router.canGoBack()) router.back();
      else router.replace('/');
    } catch (err: any) {
      notify('Error', err.message ?? 'Failed to save cycle. Please try again.');
    } finally {
      savingRef.current = false;
      setIsSaving(false);
    }
  };

  const buildScheduleRule = () => {
    const base = {
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone ?? 'local',
      injectionTimes,
    };
    if (freqType === 'daily') return { ...base, frequencyType: 'daily' };
    if (freqType === 'specific_days') return { ...base, frequencyType: 'specific_days', daysOfWeek: selectedDays };
    if (freqType === 'times_per_week') return { ...base, frequencyType: 'times_per_week', injectionsPerWeek: parseInt(timesPerWeek), daysOfWeek: selectedDays };
    if (freqType === 'every_other_day') return { ...base, frequencyType: 'every_x_days', intervalDays: 2 };
    if (freqType === 'every_x_days') return { ...base, frequencyType: 'every_x_days', intervalDays: parseInt(intervalDays) };
    return { ...base, frequencyType: 'daily' };
  };

  const totalInjections = (): number | null => {
    if (durationType === 'ongoing' || !computedEndDate) return null;
    const start = new Date(startDate + 'T00:00:00');
    const end = new Date(computedEndDate + 'T00:00:00');
    const days = Math.ceil((end.getTime() - start.getTime()) / (24 * 60 * 60 * 1000));
    if (freqType === 'daily') return days;
    if (freqType === 'specific_days') return Math.ceil(days / 7) * selectedDays.length;
    if (freqType === 'times_per_week') return Math.ceil(days / 7) * parseInt(timesPerWeek || '0');
    if (freqType === 'every_other_day') return Math.floor(days / 2) + 1;
    if (freqType === 'every_x_days') return Math.floor(days / parseInt(intervalDays || '1')) + 1;
    return null;
  };

  const s = makeStyles(colors);

  if (isLoadingExistingCycle) {
    return (
      <View style={[s.container, { paddingTop: topPad, alignItems: 'center', justifyContent: 'center' }]}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }

  return (
    <View style={[s.container, { paddingTop: topPad }]}>
      {/* Header */}
      <View style={[s.header, { borderBottomColor: colors.border }]}>
        <TouchableOpacity onPress={() => router.back()} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
          <Text style={[s.cancelBtn, { color: colors.mutedForeground }]}>Cancel</Text>
        </TouchableOpacity>
        <Text style={[s.headerTitle, { color: colors.foreground }]}>
          {params.editId ? 'Edit Cycle' : 'New Cycle'}
        </Text>
        <TouchableOpacity onPress={trySave}>
          <Text style={[s.saveBtn, { color: colors.primary }]}>Save Cycle</Text>
        </TouchableOpacity>
      </View>

      {validationError ? (
        <View
          accessibilityRole="alert"
          style={[s.validationError, { backgroundColor: colors.destructive + '16', borderColor: colors.destructive + '45' }]}
        >
          <Feather name="alert-circle" size={17} color={colors.destructive} />
          <Text style={[s.validationErrorText, { color: colors.destructive }]}>{validationError}</Text>
        </View>
      ) : null}

      <ScrollView style={s.scroll} contentContainerStyle={s.scrollContent} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>

        {/* ── Compound Info ── */}
        <Text style={s.sectionHeader}>Compound</Text>

        <View style={s.field}>
          <Text style={s.label}>Peptide / Compound Name *</Text>
          <TextInput
            style={s.input}
            value={peptideName}
            onChangeText={setPeptideName}
            placeholder={params.custom ? 'Name your peptide' : 'e.g. BPC-157'}
            placeholderTextColor={colors.mutedForeground}
            autoCapitalize="words"
            autoFocus={Boolean(params.custom) && !peptideName}
          />
          {findPeptide(peptideId)?.name === peptideName.trim() ? (
            <Text style={s.helper}>{findPeptide(peptideId)?.category}</Text>
          ) : null}
        </View>

        <View style={s.field}>
          <Text style={s.label}>Vial Amount</Text>
          <View style={s.inputRow}>
            <TextInput style={[s.input, { flex: 1 }]} value={vialAmount} onChangeText={setVialAmount} placeholder="e.g. 5" placeholderTextColor={colors.mutedForeground} keyboardType="decimal-pad" />
            <TouchableOpacity style={s.unitPill} onPress={() => setUnitDropdown('vial')}>
              <Text style={s.unitPillText}>{vialUnit}</Text>
              <Feather name="chevron-down" size={12} color={colors.primary} style={{ marginLeft: 2 }} />
            </TouchableOpacity>
          </View>
        </View>

        <View style={s.field}>
          <Text style={s.label}>BAC Water (mL)</Text>
          <TextInput style={s.input} value={bacWater} onChangeText={setBacWater} placeholder="e.g. 2" placeholderTextColor={colors.mutedForeground} keyboardType="decimal-pad" />
        </View>

        <View style={s.field}>
          <Text style={s.label}>Desired Dose *</Text>
          {rememberedFrom ? (
            <Text style={[s.helper, { marginTop: 0, marginBottom: 6, color: colors.primary }]}>
              Filled in from your last {peptideName} cycle (started {parseLocalDate(rememberedFrom).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}). Change anything that’s different.
            </Text>
          ) : (
            <Text style={[s.helper, { marginTop: 0, marginBottom: 6 }]}>The amount you take per injection.</Text>
          )}
          <View style={s.inputRow}>
            <TextInput style={[s.input, { flex: 1 }]} value={desiredDose} onChangeText={setDesiredDose} placeholder={`Your dose in ${doseUnit}`} placeholderTextColor={colors.mutedForeground} keyboardType="decimal-pad" accessibilityLabel="Dose per injection" />
            <TouchableOpacity style={s.unitPill} onPress={() => setUnitDropdown('dose')}>
              <Text style={s.unitPillText}>{doseUnit}</Text>
              <Feather name="chevron-down" size={12} color={colors.primary} style={{ marginLeft: 2 }} />
            </TouchableOpacity>
          </View>
        </View>

        {CALCULATOR_ENABLED ? (
          <View style={s.row}>
            <View style={[s.field, { flex: 1, marginRight: 8 }]}>
              <Text style={s.label}>Volume (mL)</Text>
              <TextInput style={s.input} value={calculatedVolumeMl} onChangeText={setCalculatedVolumeMl} placeholder="Auto" placeholderTextColor={colors.mutedForeground} keyboardType="decimal-pad" />
            </View>
            <View style={[s.field, { flex: 1 }]}>
              <Text style={s.label}>Syringe Units</Text>
              <TextInput style={s.input} value={calculatedSyringeUnits} onChangeText={setCalculatedSyringeUnits} placeholder="Auto" placeholderTextColor={colors.mutedForeground} keyboardType="decimal-pad" />
            </View>
          </View>
        ) : null}
        {CALCULATOR_ENABLED && parseFloat(calculatedSyringeUnits) > 0 ? (
          <View style={[s.field, { marginTop: -4 }]}>
            <SyringeGauge units={parseFloat(calculatedSyringeUnits)} capacityUnits={parseFloat(syringeSize) === 0.5 ? 50 : 100} />
          </View>
        ) : null}
        {CALCULATOR_ENABLED ? null : (
          <View style={s.field}>
            <Text style={s.label}>Syringe Units (optional)</Text>
            <TextInput style={s.input} value={calculatedSyringeUnits} onChangeText={setCalculatedSyringeUnits} placeholder="What you draw, e.g. 10" placeholderTextColor={colors.mutedForeground} keyboardType="decimal-pad" />
            <Text style={s.helper}>Shown on your reminders so you don’t have to look it up.</Text>
          </View>
        )}

        {/* ── Cycle Info ── */}
        <Text style={s.sectionHeader}>Cycle</Text>

        <View style={s.field}>
          <Text style={s.label}>Cycle Name (optional)</Text>
          <TextInput style={s.input} value={cycleName} onChangeText={setCycleName} placeholder="e.g. Spring Protocol" placeholderTextColor={colors.mutedForeground} />
        </View>

        <View style={s.field}>
          <Text style={s.label}>Color</Text>
          <View style={s.colorOptions}>
            {CYCLE_COLORS.map((option) => {
              const isSelected = cycleColor === option.value;
              return (
                <TouchableOpacity
                  key={option.value}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: isSelected }}
                  accessibilityLabel={`${option.label} cycle color`}
                  onPress={() => { setCycleColor(option.value); Haptics.selectionAsync(); }}
                  style={[s.colorOption, isSelected && { borderColor: option.color, backgroundColor: option.color + '14' }]}
                >
                  <View style={[s.colorSwatch, { backgroundColor: option.color }, isSelected && s.colorSwatchSelected]}>
                    {isSelected ? <Feather name="check" size={13} color={CYCLE_COLOR_FOREGROUND} /> : null}
                  </View>
                  <Text style={[s.colorOptionText, isSelected && { color: colors.foreground }]}>{option.label}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>

        <View style={s.field}>
          <Text style={s.label}>First Dose On</Text>
          <TouchableOpacity style={[s.input, s.dateBtn]} onPress={() => setDatePicker('start')} accessibilityRole="button" accessibilityLabel="First dose date">
            <Text style={{ fontSize: 15, fontFamily: 'Inter_500Medium', color: colors.foreground }}>{formatLongDate(startDate)}</Text>
            <Feather name="calendar" size={18} color={colors.mutedForeground} />
          </TouchableOpacity>
          <Text style={s.helper}>Every-X-days schedules count from this date. To alternate two peptides, start one a day later.</Text>
        </View>

        <View style={s.field}>
          <Text style={s.label}>Duration</Text>
          <View style={s.segmented}>
            {(['weeks', 'date', 'ongoing'] as const).map((t) => (
              <TouchableOpacity
                key={t}
                style={[s.segment, durationType === t && { backgroundColor: colors.primary }]}
                onPress={() => { setDurationType(t); Haptics.selectionAsync(); }}
              >
                <Text style={[s.segmentText, durationType === t && { color: colors.primaryForeground }]}>
                  {t === 'weeks' ? 'Weeks' : t === 'date' ? 'End Date' : 'Ongoing'}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
          {durationType === 'weeks' && (
            <TextInput
              style={[s.input, { marginTop: 8 }]}
              value={durationWeeks}
              onChangeText={setDurationWeeks}
              placeholder="Number of weeks"
              placeholderTextColor={colors.mutedForeground}
              keyboardType="number-pad"
            />
          )}
          {durationType === 'date' && (
            <TouchableOpacity style={[s.input, s.dateBtn, { marginTop: 8 }]} onPress={() => setDatePicker('end')} accessibilityRole="button" accessibilityLabel="End date">
              <Text style={{ fontSize: 15, fontFamily: 'Inter_500Medium', color: endDate ? colors.foreground : colors.mutedForeground }}>
                {endDate ? formatLongDate(endDate) : 'Pick an end date'}
              </Text>
              <Feather name="calendar" size={18} color={colors.mutedForeground} />
            </TouchableOpacity>
          )}
          {durationType === 'date' && endDate ? (
            durationLabel(startDate, endDate) ? (
              <View style={[s.lengthNote, { backgroundColor: colors.primary + '14', borderColor: colors.primary + '40' }]}>
                <Feather name="clock" size={14} color={colors.primary} />
                <Text style={{ fontSize: 13, fontFamily: 'Inter_600SemiBold', color: colors.primary }}>
                  This cycle will last {durationLabel(startDate, endDate)}
                </Text>
              </View>
            ) : (
              <Text style={[s.helper, { color: colors.destructive }]}>End date must be after your first dose.</Text>
            )
          ) : null}
          {durationType === 'weeks' && computedEndDate && (
            <Text style={s.helper}>Ends: {new Date(computedEndDate + 'T00:00:00').toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' })}</Text>
          )}
          <DatePickerSheet
            visible={datePicker !== null}
            title={datePicker === 'end' ? 'End date' : 'First dose'}
            value={datePicker === 'end' ? endDate : startDate}
            minDate={datePicker === 'end' ? startDate : undefined}
            footer={datePicker === 'end' ? (d) => { const l = durationLabel(startDate, d); return l ? `Lasts ${l}` : null; } : undefined}
            onClose={() => setDatePicker(null)}
            onDone={(d) => {
              if (datePicker === 'end') setEndDate(d);
              else setStartDate(d);
              setDatePicker(null);
            }}
          />
        </View>

        {/* ── Frequency ── */}
         <Text style={s.sectionHeader}>Frequency *</Text>

        <View style={s.field}>
          {([
            { value: 'daily', label: 'Every day' },
            { value: 'every_other_day', label: 'Every other day' },
            { value: 'specific_days', label: 'Specific days of the week' },
            { value: 'times_per_week', label: 'X times per week' },
            { value: 'every_x_days', label: 'Every X days' },
          ] as const).map((opt) => (
            <TouchableOpacity
              key={opt.value}
              style={[s.freqOption, freqType === opt.value && { backgroundColor: colors.primary + '10', borderColor: colors.primary }]}
              onPress={() => { setFreqType(opt.value); Haptics.selectionAsync(); }}
              activeOpacity={0.7}
            >
              <View style={[s.freqRadio, freqType === opt.value && { backgroundColor: colors.primary, borderColor: colors.primary }]}>
                {freqType === opt.value && <View style={s.freqRadioDot} />}
              </View>
              <Text style={[s.freqOptionText, freqType === opt.value && { color: colors.primary, fontFamily: 'Inter_600SemiBold' }]}>{opt.label}</Text>
            </TouchableOpacity>
          ))}
        </View>

        {/* Day selectors */}
        {(freqType === 'specific_days' || freqType === 'times_per_week') && (
          <View style={s.field}>
            {freqType === 'times_per_week' && (
              <>
                <Text style={s.label}>Injections per week</Text>
                <TextInput
                  style={[s.input, { marginBottom: 12 }]}
                  value={timesPerWeek}
                  onChangeText={setTimesPerWeek}
                  placeholder="e.g. 3"
                  placeholderTextColor={colors.mutedForeground}
                  keyboardType="number-pad"
                />
              </>
            )}
            <Text style={s.label}>Select days</Text>
            <View style={s.dayRow}>
              {DAY_OPTIONS.map((d) => (
                <TouchableOpacity
                  key={d.value}
                  style={[s.dayChip, selectedDays.includes(d.value) && { backgroundColor: colors.primary, borderColor: colors.primary }]}
                  onPress={() => { toggleDay(d.value); Haptics.selectionAsync(); }}
                >
                  <Text style={[s.dayChipText, selectedDays.includes(d.value) && { color: colors.primaryForeground }]}>{d.label}</Text>
                </TouchableOpacity>
              ))}
            </View>
            <TouchableOpacity style={s.distributeBtn} onPress={handleEvenlydistribute}>
              <Feather name="shuffle" size={14} color={colors.primary} />
              <Text style={s.distributeBtnText}>Evenly distribute</Text>
            </TouchableOpacity>
          </View>
        )}

        {freqType === 'every_x_days' && (
          <View style={s.field}>
            <Text style={s.label}>Interval (days)</Text>
            <TextInput
              style={s.input}
              value={intervalDays}
              onChangeText={setIntervalDays}
              placeholder="e.g. 2"
              placeholderTextColor={colors.mutedForeground}
              keyboardType="number-pad"
            />
            <Text style={s.helper}>{intervalDays ? `Every ${intervalDays} days` : 'Every ? days'}</Text>
          </View>
        )}

        {/* Time of day */}
        <Text style={s.sectionHeader}>Time of Day</Text>
        <View style={s.field}>
          <View style={s.timeRow}>
            {injectionTimes.map((t, i) => (
              <View key={i} style={s.timeChip}>
                <TouchableOpacity onPress={() => setTimePicker(i)} accessibilityRole="button" accessibilityLabel={`Change time ${to12h(t)}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Feather name="clock" size={14} color={colors.primary} />
                  <Text style={{ fontSize: 15, fontFamily: 'Inter_600SemiBold', color: colors.foreground }}>{to12h(t)}</Text>
                </TouchableOpacity>
                {injectionTimes.length > 1 && (
                  <TouchableOpacity onPress={() => setInjectionTimes((prev) => prev.filter((_, j) => j !== i))} accessibilityLabel={`Remove ${to12h(t)}`} hitSlop={{ top: 10, bottom: 10, left: 8, right: 8 }}>
                    <Feather name="x" size={14} color={colors.mutedForeground} />
                  </TouchableOpacity>
                )}
              </View>
            ))}
            <TouchableOpacity style={s.addTimeBtn} onPress={() => setTimePicker('new')}>
              <Feather name="plus" size={16} color={colors.primary} />
              <Text style={{ fontSize: 13, fontFamily: 'Inter_500Medium', color: colors.primary }}>Add time</Text>
            </TouchableOpacity>
          </View>
          <Text style={s.helper}>Tap a time to change it. "Any time" reminds you at your usual hour from Settings.</Text>
          <TimePickerSheet
            visible={timePicker !== null}
            value={typeof timePicker === 'number' ? injectionTimes[timePicker] : 'any'}
            onClose={() => setTimePicker(null)}
            onDone={(time) => {
              setInjectionTimes((prev) => {
                let next = typeof timePicker === 'number' ? prev.map((x, j) => (j === timePicker ? time : x)) : [...prev, time];
                // "Any time" only makes sense alone; a specific time replaces it.
                if (time !== 'any') next = next.filter((x) => x !== 'any');
                else next = ['any'];
                return Array.from(new Set(next)).sort();
              });
              setTimePicker(null);
            }}
          />
        </View>

        {/* Save button */}
        <TouchableOpacity
          style={[s.saveButton, { backgroundColor: colors.primary }, isSaving && { opacity: 0.7 }]}
          onPress={trySave}
          disabled={isSaving}
          activeOpacity={0.8}
        >
          {isSaving ? (
            <ActivityIndicator color={colors.primaryForeground} />
          ) : (
            <>
              <Feather name="check" size={18} color={colors.primaryForeground} />
              <Text style={s.saveButtonText}>{params.editId ? 'Update Cycle' : 'Save Cycle'}</Text>
            </>
          )}
        </TouchableOpacity>

        <View style={{ height: Platform.OS === 'web' ? 80 : 60 }} />
      </ScrollView>

      {/* Unit Dropdown Modal */}
      <Modal visible={unitDropdown !== null} transparent animationType="fade" onRequestClose={() => setUnitDropdown(null)}>
        <TouchableOpacity style={s.dropdownBackdrop} activeOpacity={1} onPress={() => setUnitDropdown(null)}>
          <View style={[s.dropdownSheet, { backgroundColor: colors.card }]}>
            <Text style={[s.dropdownTitle, { color: colors.mutedForeground }]}>
              {unitDropdown === 'vial' ? 'Vial Unit' : 'Dose Unit'}
            </Text>
            {(unitDropdown === 'vial' ? ['mg', 'mcg', 'IU'] : ['mcg', 'mg', 'IU']).map((unit) => {
              const selected = unitDropdown === 'vial' ? vialUnit === unit : doseUnit === unit;
              return (
                <TouchableOpacity
                  key={unit}
                  style={[s.dropdownOption, selected && { backgroundColor: colors.primary + '15' }]}
                  onPress={() => {
                    if (unitDropdown === 'vial') setVialUnit(unit);
                    else setDoseUnit(unit);
                    setUnitDropdown(null);
                    Haptics.selectionAsync();
                  }}
                >
                  <Text style={[s.dropdownOptionText, { color: selected ? colors.primary : colors.foreground }]}>{unit}</Text>
                  {selected && <Feather name="check" size={16} color={colors.primary} />}
                </TouchableOpacity>
              );
            })}
          </View>
        </TouchableOpacity>
      </Modal>

      {/* Summary Modal */}
      <Modal visible={showSummary} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setShowSummary(false)}>
        <View style={[s.modal, { backgroundColor: colors.background }]}>
          <View style={s.modalHeader}>
            <TouchableOpacity onPress={() => setShowSummary(false)}>
              <Text style={{ fontSize: 16, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>Back</Text>
            </TouchableOpacity>
            <Text style={s.modalTitle}>Cycle Summary</Text>
            <View style={{ width: 50 }} />
          </View>
          <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 60 }}>
            {[
              { label: 'Compound', value: peptideName },
              { label: 'Dose', value: `${desiredDose} ${doseUnit}` },
              { label: 'Syringe Units', value: parseFloat(calculatedSyringeUnits) > 0 ? `${parseFloat(calculatedSyringeUnits).toFixed(1)} units` : '—' },
               {
                 label: 'Vial',
                 value: vialAmount || bacWater
                   ? `${vialAmount || '—'} ${vialUnit} / ${bacWater || '—'} mL BAC water`
                   : 'Not provided',
               },
              { label: 'First Dose', value: startDate },
              { label: 'End Date', value: durationType === 'ongoing' ? 'Ongoing' : computedEndDate ?? '—' },
              { label: 'Schedule', value: freqType === 'daily' ? 'Every day' : freqType === 'specific_days' ? selectedDays.join(', ') : freqType === 'times_per_week' ? `${timesPerWeek}x/week (${selectedDays.join(', ')})` : freqType === 'every_other_day' ? 'Every other day' : `Every ${intervalDays} days` },
              { label: 'Time', value: injectionTimes.map(to12h).join(', ') },
              ...(totalInjections() !== null ? [{ label: 'Total Injections', value: String(totalInjections()) }] : []),
            ].map(({ label, value }) => (
              <View key={label} style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border }}>
                <Text style={{ fontSize: 14, fontFamily: 'Inter_400Regular', color: colors.mutedForeground, flex: 1 }}>{label}</Text>
                <Text style={{ fontSize: 14, fontFamily: 'Inter_600SemiBold', color: colors.foreground, flex: 2, textAlign: 'right' }}>{value}</Text>
              </View>
            ))}
            <TouchableOpacity
              style={[s.saveButton, { backgroundColor: colors.primary, marginTop: 24 }, isSaving && { opacity: 0.7 }]}
              onPress={handleSave}
              disabled={isSaving}
            >
              {isSaving ? <ActivityIndicator color={colors.primaryForeground} /> : (
                <>
                  <Feather name="calendar" size={18} color={colors.primaryForeground} />
                  <Text style={s.saveButtonText}>{params.editId ? 'Update Cycle' : 'Save Cycle'}</Text>
                </>
              )}
            </TouchableOpacity>
          </ScrollView>
        </View>
      </Modal>

      {/* Safety disclaimer — shown once, on the first save */}
      <DisclaimerModal
        visible={showDisclaimer}
        onAccept={async () => {
          try {
            await updateSettings({ disclaimerAccepted: true });
          } catch {
            notify('Could Not Save Acceptance', 'Please try again.');
            return;
          }
          setShowDisclaimer(false);
          setShowSummary(true);
        }}
        onDecline={() => {
          setShowDisclaimer(false);
        }}
      />
    </View>
  );
}

function makeStyles(colors: ReturnType<typeof useColors>) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.background },
    header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingBottom: 14, borderBottomWidth: StyleSheet.hairlineWidth },
    validationError: { flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: 20, marginTop: 12, padding: 12, borderRadius: colors.radius - 4, borderWidth: 1 },
    validationErrorText: { flex: 1, fontSize: 13, fontFamily: 'Inter_500Medium', lineHeight: 18 },
    cancelBtn: { fontSize: 16, fontFamily: 'Inter_400Regular' },
    headerTitle: { fontSize: 17, fontFamily: 'Inter_700Bold' },
    saveBtn: { fontSize: 16, fontFamily: 'Inter_600SemiBold' },
    scroll: { flex: 1 },
    scrollContent: { paddingHorizontal: 20, paddingTop: 20 },
    sectionHeader: { fontSize: 16, fontFamily: 'Inter_700Bold', color: colors.foreground, marginBottom: 14, marginTop: 8, letterSpacing: -0.3 },
    field: { marginBottom: 16 },
    colorOptions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    colorOption: { flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderColor: colors.border, borderRadius: 16, paddingHorizontal: 9, paddingVertical: 7, backgroundColor: colors.card },
    colorSwatch: { width: 18, height: 18, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
    colorSwatchSelected: { borderWidth: 1, borderColor: colors.primaryForeground },
    colorOptionText: { fontSize: 12, fontFamily: 'Inter_500Medium', color: colors.mutedForeground },
    label: { fontSize: 12, fontFamily: 'Inter_600SemiBold', color: colors.mutedForeground, textTransform: 'uppercase', letterSpacing: 0.8, marginBottom: 8 },
    dateBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  lengthNote: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 8, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10, borderWidth: 1, alignSelf: 'flex-start' },
  helper: { fontSize: 12, fontFamily: 'Inter_400Regular', color: colors.mutedForeground, marginTop: 6 },
    input: { backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, borderRadius: colors.radius, paddingHorizontal: 16, paddingVertical: 13, fontSize: 15, fontFamily: 'Inter_400Regular', color: colors.foreground },
    row: { flexDirection: 'row' },
    inputRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    unitPill: { backgroundColor: colors.primary + '18', borderRadius: 8, paddingHorizontal: 12, paddingVertical: 13, borderWidth: 1, borderColor: colors.primary + '40' },
    unitPillText: { fontSize: 14, fontFamily: 'Inter_600SemiBold', color: colors.primary },
    segmented: { flexDirection: 'row', backgroundColor: colors.muted, borderRadius: colors.radius - 4, padding: 3 },
    segment: { flex: 1, alignItems: 'center', paddingVertical: 8, borderRadius: colors.radius - 6 },
    segmentText: { fontSize: 13, fontFamily: 'Inter_500Medium', color: colors.mutedForeground },
    freqOption: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: colors.radius, borderWidth: 1.5, borderColor: colors.border, marginBottom: 8, backgroundColor: colors.card },
    freqRadio: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
    freqRadioDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.primaryForeground },
    freqOptionText: { fontSize: 15, fontFamily: 'Inter_400Regular', color: colors.foreground, flex: 1 },
    dayRow: { flexDirection: 'row', gap: 6 },
    dayChip: { width: 38, height: 38, borderRadius: 10, borderWidth: 1.5, borderColor: colors.border, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.card },
    dayChipText: { fontSize: 12, fontFamily: 'Inter_600SemiBold', color: colors.foreground },
    distributeBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 10 },
    distributeBtnText: { fontSize: 13, fontFamily: 'Inter_500Medium', color: colors.primary },
    timeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' },
    timeChip: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: colors.muted, borderRadius: colors.radius - 4, paddingHorizontal: 12, paddingVertical: 10 },
    addTimeBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: colors.primary + '18', borderRadius: colors.radius - 4, paddingHorizontal: 12, paddingVertical: 10 },
    saveButton: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', borderRadius: colors.radius, paddingVertical: 16, gap: 8, marginTop: 8, minHeight: 52 },
    saveButtonText: { fontSize: 16, fontFamily: 'Inter_700Bold', color: colors.primaryForeground },
    // Unit dropdown
    dropdownBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'center', alignItems: 'center', padding: 40 },
    dropdownSheet: { borderRadius: 14, overflow: 'hidden', width: '100%', maxWidth: 280 },
    dropdownTitle: { fontSize: 12, fontFamily: 'Inter_600SemiBold', textTransform: 'uppercase', letterSpacing: 0.8, paddingHorizontal: 20, paddingTop: 16, paddingBottom: 8 },
    dropdownOption: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingVertical: 16 },
    dropdownOptionText: { fontSize: 16, fontFamily: 'Inter_500Medium' },
    // Modal
    modal: { flex: 1, paddingTop: 20 },
    modalHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingBottom: 16, borderBottomWidth: 1, borderBottomColor: colors.border },
    modalTitle: { fontSize: 18, fontFamily: 'Inter_700Bold', color: colors.foreground },
  });
}
