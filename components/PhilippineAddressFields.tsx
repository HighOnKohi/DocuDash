import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';

import { SelectField, type SelectOption } from '@/components/SelectField';
import { useTheme } from '@/contexts/ThemeContext';
import {
  composePhilippineAddress,
  fetchBarangays,
  fetchCitiesByProvince,
  fetchCitiesByRegion,
  fetchProvinces,
  fetchRegions,
  type PhLocationOption,
} from '@/services/locationService';

export interface PhilippineAddressValue {
  manualAddressMode: boolean;
  manualAddress: string;
  streetAddress: string;
  region: PhLocationOption | null;
  province: PhLocationOption | null;
  hasProvinces: boolean;
  city: PhLocationOption | null;
  barangay: PhLocationOption | null;
}

export const INITIAL_PHILIPPINE_ADDRESS_VALUE: PhilippineAddressValue = {
  manualAddressMode: false,
  manualAddress: '',
  streetAddress: '',
  region: null,
  province: null,
  hasProvinces: true,
  city: null,
  barangay: null,
};

export type ResolvedPhilippineAddressResult =
  | {
      ok: true;
      address: string;
      barangayCode: string | null;
      barangayName?: string;
      cityMunicipality?: string;
      province?: string;
      region?: string;
    }
  | {
      ok: false;
      error: string;
    };

export function validateAndResolvePhilippineAddress(
  value: PhilippineAddressValue
): ResolvedPhilippineAddressResult {
  if (value.manualAddressMode) {
    const trimmed = value.manualAddress.trim();
    if (trimmed.length < 5) {
      return {
        ok: false,
        error: 'Please enter your complete barangay address (at least 5 characters).',
      };
    }
    return {
      ok: true,
      address: trimmed,
      barangayCode: null,
    };
  }

  if (!value.region) {
    return { ok: false, error: 'Please select your Region.' };
  }
  if (value.hasProvinces && !value.province) {
    return { ok: false, error: 'Please select your Province.' };
  }
  if (!value.city) {
    return { ok: false, error: 'Please select your City or Municipality.' };
  }
  if (!value.barangay) {
    return { ok: false, error: 'Please select your Barangay.' };
  }
  if (value.streetAddress.trim().length < 2) {
    return { ok: false, error: 'Please enter your house/unit number, street, or purok.' };
  }

  const composed = composePhilippineAddress({
    streetAddress: value.streetAddress,
    barangay: value.barangay.name,
    city: value.city.name,
    province: value.hasProvinces ? value.province?.name : undefined,
    region: value.region.name,
  });

  return {
    ok: true,
    address: composed,
    barangayCode: value.barangay.code,
    barangayName: value.barangay.name,
    cityMunicipality: value.city.name,
    province: value.hasProvinces ? value.province?.name : undefined,
    region: value.region.name,
  };
}

function toSelectOptions(items: PhLocationOption[]): SelectOption[] {
  return items.map((item) => ({
    value: item.code,
    label: item.name,
    subtitle: item.subtitle,
  }));
}

interface PhilippineAddressFieldsProps {
  value: PhilippineAddressValue;
  onChange: (next: PhilippineAddressValue) => void;
  disabled?: boolean;
}

/**
 * Reusable Philippine PSGC Region -> Province -> City/Municipality -> Barangay
 * address selector with manual fallback and full address preview.
 */
export function PhilippineAddressFields({
  value,
  onChange,
  disabled = false,
}: PhilippineAddressFieldsProps) {
  const { colors } = useTheme();

  const [focusedField, setFocusedField] = useState<'manualAddress' | 'street' | null>(null);

  const [regions, setRegions] = useState<PhLocationOption[]>([]);
  const [regionsLoading, setRegionsLoading] = useState(true);
  const [regionsError, setRegionsError] = useState<string | null>(null);
  const [regionRetryKey, setRegionRetryKey] = useState(0);

  const [provinces, setProvinces] = useState<PhLocationOption[]>([]);
  const [provincesLoading, setProvincesLoading] = useState(false);
  const [provincesError, setProvincesError] = useState<string | null>(null);
  const [provinceRetryKey, setProvinceRetryKey] = useState(0);

  const [cities, setCities] = useState<PhLocationOption[]>([]);
  const [citiesLoading, setCitiesLoading] = useState(false);
  const [citiesError, setCitiesError] = useState<string | null>(null);
  const [cityRetryKey, setCityRetryKey] = useState(0);

  const [barangays, setBarangays] = useState<PhLocationOption[]>([]);
  const [barangaysLoading, setBarangaysLoading] = useState(false);
  const [barangaysError, setBarangaysError] = useState<string | null>(null);
  const [barangayRetryKey, setBarangayRetryKey] = useState(0);

  const regionCode = value.region?.code ?? null;
  const regionName = value.region?.name ?? '';
  const provinceCode = value.province?.code ?? null;
  const cityCode = value.city?.code ?? null;

  // 1. Load regions
  useEffect(() => {
    let cancelled = false;

    void fetchRegions()
      .then((list) => {
        if (!cancelled) {
          setRegions(list);
          setRegionsLoading(false);
        }
      })
      .catch((error) => {
        if (!cancelled) {
          setRegionsError(
            error instanceof Error ? error.message : 'Unable to load Philippine regions.'
          );
          setRegionsLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [regionRetryKey]);

  // 2. Load provinces for selected region (or cities directly when region has no provinces, e.g. NCR)
  useEffect(() => {
    if (!regionCode) {
      return;
    }

    let cancelled = false;

    void fetchProvinces(regionCode)
      .then(async (provList) => {
        if (cancelled) return;
        setProvinces(provList);
        setProvincesLoading(false);

        if (provList.length === 0) {
          onChange({
            ...value,
            hasProvinces: false,
            province: null,
          });
          setCitiesLoading(true);
          try {
            const regionCities = await fetchCitiesByRegion(regionCode);
            if (!cancelled) {
              setCities(regionCities);
              setCitiesLoading(false);
            }
          } catch (error) {
            if (!cancelled) {
              setCitiesError(
                error instanceof Error ? error.message : 'Unable to load cities/municipalities.'
              );
              setCitiesLoading(false);
            }
          }
        } else if (!value.hasProvinces) {
          onChange({
            ...value,
            hasProvinces: true,
          });
        }
      })
      .catch((error) => {
        if (!cancelled) {
          setProvincesError(
            error instanceof Error ? error.message : 'Unable to load provinces.'
          );
          setProvincesLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
    // Intentionally keyed on regionCode & provinceRetryKey so typing streetAddress does not refetch PSGC data.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [regionCode, provinceRetryKey]);

  // 3. Load cities when province changes
  useEffect(() => {
    if (!regionCode || !value.hasProvinces || !provinceCode) {
      return;
    }

    let cancelled = false;

    void fetchCitiesByProvince(provinceCode)
      .then((list) => {
        if (!cancelled) {
          setCities(list);
          setCitiesLoading(false);
        }
      })
      .catch((error) => {
        if (!cancelled) {
          setCitiesError(
            error instanceof Error ? error.message : 'Unable to load cities/municipalities.'
          );
          setCitiesLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [regionCode, provinceCode, value.hasProvinces, cityRetryKey]);

  // 4. Retry loading cities directly when region has no provinces
  useEffect(() => {
    if (!regionCode || value.hasProvinces || cityRetryKey === 0) {
      return;
    }

    let cancelled = false;

    void fetchCitiesByRegion(regionCode)
      .then((list) => {
        if (!cancelled) {
          setCities(list);
          setCitiesLoading(false);
        }
      })
      .catch((error) => {
        if (!cancelled) {
          setCitiesError(
            error instanceof Error ? error.message : 'Unable to load cities/municipalities.'
          );
          setCitiesLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [regionCode, value.hasProvinces, cityRetryKey]);

  // 5. Load barangays when city changes
  useEffect(() => {
    if (!cityCode || !regionCode) {
      return;
    }

    let cancelled = false;

    void fetchBarangays(cityCode, regionCode)
      .then((list) => {
        if (!cancelled) {
          setBarangays(list);
          setBarangaysLoading(false);
        }
      })
      .catch((error) => {
        if (!cancelled) {
          setBarangaysError(
            error instanceof Error ? error.message : 'Unable to load barangays.'
          );
          setBarangaysLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [cityCode, regionCode, barangayRetryKey]);

  const handleSelectRegion = useCallback(
    (option: SelectOption) => {
      setProvinces([]);
      setCities([]);
      setBarangays([]);
      setProvincesLoading(true);
      setCitiesLoading(false);
      setBarangaysLoading(false);
      setProvincesError(null);
      setCitiesError(null);
      setBarangaysError(null);
      onChange({
        ...value,
        region: { code: option.value, name: option.label },
        province: null,
        hasProvinces: true,
        city: null,
        barangay: null,
      });
    },
    [onChange, value]
  );

  const handleSelectProvince = useCallback(
    (option: SelectOption) => {
      setCities([]);
      setBarangays([]);
      setCitiesLoading(true);
      setBarangaysLoading(false);
      setCitiesError(null);
      setBarangaysError(null);
      onChange({
        ...value,
        province: { code: option.value, name: option.label },
        city: null,
        barangay: null,
      });
    },
    [onChange, value]
  );

  const handleSelectCity = useCallback(
    (option: SelectOption) => {
      setBarangays([]);
      setBarangaysLoading(true);
      setBarangaysError(null);
      onChange({
        ...value,
        city: { code: option.value, name: option.label },
        barangay: null,
      });
    },
    [onChange, value]
  );

  const handleSelectBarangay = useCallback(
    (option: SelectOption) => {
      onChange({
        ...value,
        barangay: {
          code: option.value,
          name: option.label,
          subtitle: option.subtitle,
        },
      });
    },
    [onChange, value]
  );

  const handleRetryRegions = useCallback(() => {
    setRegionsLoading(true);
    setRegionsError(null);
    setRegionRetryKey((k) => k + 1);
  }, []);

  const handleRetryProvinces = useCallback(() => {
    setProvincesLoading(true);
    setProvincesError(null);
    setProvinceRetryKey((k) => k + 1);
  }, []);

  const handleRetryCities = useCallback(() => {
    setCitiesLoading(true);
    setCitiesError(null);
    setCityRetryKey((k) => k + 1);
  }, []);

  const handleRetryBarangays = useCallback(() => {
    setBarangaysLoading(true);
    setBarangaysError(null);
    setBarangayRetryKey((k) => k + 1);
  }, []);

  const regionOptions = useMemo(() => toSelectOptions(regions), [regions]);
  const provinceOptions = useMemo(() => toSelectOptions(provinces), [provinces]);
  const cityOptions = useMemo(() => toSelectOptions(cities), [cities]);
  const barangayOptions = useMemo(() => toSelectOptions(barangays), [barangays]);

  const composedAddressPreview = useMemo(() => {
    if (value.manualAddressMode || !value.region) {
      return '';
    }
    return composePhilippineAddress({
      streetAddress: value.streetAddress,
      barangay: value.barangay?.name ?? '',
      city: value.city?.name ?? '',
      province: value.hasProvinces ? (value.province?.name ?? '') : '',
      region: regionName,
    });
  }, [value, regionName]);

  return (
    <View className="gap-3">
      <View className="flex-row items-center justify-between gap-2">
        <Text className="text-xs font-bold uppercase tracking-wider text-ink-subtle">
          Philippine Address
        </Text>
        <Pressable
          onPress={() =>
            onChange({
              ...value,
              manualAddressMode: !value.manualAddressMode,
            })
          }
          disabled={disabled}
          hitSlop={6}
          accessibilityRole="button"
        >
          <Text className="text-xs font-semibold text-primary">
            {value.manualAddressMode
              ? 'Use Philippines location selector'
              : 'Enter address manually instead'}
          </Text>
        </Pressable>
      </View>

      {value.manualAddressMode ? (
        <View
          className={`rounded-2xl border bg-surface-input px-4 py-3 ${
            focusedField === 'manualAddress' ? 'border-primary' : 'border-transparent'
          } ${disabled ? 'opacity-70' : ''}`}
        >
          <Text className="text-xs font-semibold text-primary">Complete barangay address</Text>
          <TextInput
            value={value.manualAddress}
            onChangeText={(text) => onChange({ ...value, manualAddress: text })}
            placeholder="Blk 4 Lot 12, Purok 3, Barangay, City, Province"
            placeholderTextColor={colors.inkSubtle}
            multiline
            numberOfLines={3}
            maxLength={300}
            editable={!disabled}
            onFocus={() => setFocusedField('manualAddress')}
            onBlur={() => setFocusedField(null)}
            textAlignVertical="top"
            className="mt-1 min-h-[76px] p-0 text-base font-medium text-ink"
            accessibilityLabel="Complete barangay address"
          />
        </View>
      ) : (
        <>
          <SelectField
            label="Region"
            placeholder="Select Region"
            value={value.region?.code ?? null}
            displayValue={value.region?.name}
            options={regionOptions}
            onSelect={handleSelectRegion}
            loading={regionsLoading}
            disabled={disabled}
            error={regionsError}
            searchPlaceholder="Search Philippine region..."
            onRetry={handleRetryRegions}
          />

          {value.region && value.hasProvinces ? (
            <SelectField
              label="Province"
              placeholder="Select Province"
              value={value.province?.code ?? null}
              displayValue={value.province?.name}
              options={provinceOptions}
              onSelect={handleSelectProvince}
              loading={provincesLoading}
              disabled={disabled || !value.region || provincesLoading}
              error={provincesError}
              searchPlaceholder="Search province..."
              onRetry={handleRetryProvinces}
            />
          ) : null}

          <SelectField
            label="City / Municipality"
            placeholder={
              value.region
                ? value.hasProvinces && !value.province
                  ? 'Select a Province first'
                  : 'Select City or Municipality'
                : 'Select a Region first'
            }
            value={value.city?.code ?? null}
            displayValue={value.city?.name}
            options={cityOptions}
            onSelect={handleSelectCity}
            loading={citiesLoading}
            disabled={
              disabled ||
              !value.region ||
              provincesLoading ||
              (value.hasProvinces && !value.province)
            }
            error={citiesError}
            searchPlaceholder="Search city or municipality..."
            onRetry={handleRetryCities}
          />

          <SelectField
            label="Barangay"
            placeholder={
              value.city ? 'Select Barangay' : 'Select a City / Municipality first'
            }
            value={value.barangay?.code ?? null}
            displayValue={value.barangay?.name}
            options={barangayOptions}
            onSelect={handleSelectBarangay}
            loading={barangaysLoading}
            disabled={disabled || !value.city}
            error={barangaysError}
            searchPlaceholder="Search barangay..."
            onRetry={handleRetryBarangays}
          />

          <View
            className={`rounded-2xl border bg-surface-input px-4 py-3 ${
              focusedField === 'street' ? 'border-primary' : 'border-transparent'
            } ${disabled ? 'opacity-70' : ''}`}
          >
            <Text className="text-xs font-semibold text-primary">
              House / Unit No., Street, Purok / Subdivision
            </Text>
            <TextInput
              value={value.streetAddress}
              onChangeText={(text) => onChange({ ...value, streetAddress: text })}
              placeholder="e.g. Blk 4 Lot 12, Purok 3, Rizal St."
              placeholderTextColor={colors.inkSubtle}
              maxLength={140}
              editable={!disabled}
              onFocus={() => setFocusedField('street')}
              onBlur={() => setFocusedField(null)}
              className="mt-1 min-h-[26px] p-0 text-base font-medium text-ink"
              accessibilityLabel="House number, street, or purok"
            />
          </View>

          {composedAddressPreview ? (
            <View className="flex-row items-start gap-2 rounded-xl bg-surface-muted px-3.5 py-2.5">
              <MaterialIcons
                name="location-on"
                size={16}
                color={colors.primary}
                style={{ marginTop: 2 }}
              />
              <Text className="flex-1 text-xs leading-4 text-ink-muted">
                {composedAddressPreview}
              </Text>
            </View>
          ) : null}
        </>
      )}
    </View>
  );
}
