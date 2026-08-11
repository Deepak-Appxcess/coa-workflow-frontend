"use client";

import React, { useState } from "react";
import { Input, Select } from "antd";
import { PhoneOutlined } from "@ant-design/icons";

/**
 * Phone field: a country picker joined to a national-number box.
 *
 * The value is a single string — `"+91 9876543210"` — so it drops straight into
 * an antd `Form.Item name="phone"` and into the API's `phone` field (a plain
 * string, 40 chars) without any change on the server.
 *
 * Each country carries the national-number lengths it actually uses, which is
 * what makes "an Indian number is exactly 10 digits" enforceable rather than a
 * hint: the box refuses an eleventh digit and `validatePhone` rejects a short one.
 */
export type PhoneCountry = {
  iso: string;
  name: string;
  dial: string;
  /** Valid national-number lengths (the part after the dial code). */
  lengths: number[];
  /** Country dials a leading 0 domestically, so a pasted 0 is not part of the
   *  number. Italy is the exception — there the 0 is significant. */
  trunkZero?: boolean;
};

/** The four most-used first, then alphabetical. Order also settles a shared
 *  dial code: +1 resolves to the US rather than Canada because it comes first. */
export const PHONE_COUNTRIES: PhoneCountry[] = [
  { iso: "US", name: "United States", dial: "+1", lengths: [10] },
  { iso: "CA", name: "Canada", dial: "+1", lengths: [10] },
  { iso: "IN", name: "India", dial: "+91", lengths: [10], trunkZero: true },
  { iso: "GB", name: "United Kingdom", dial: "+44", lengths: [9, 10], trunkZero: true },
  { iso: "AU", name: "Australia", dial: "+61", lengths: [9], trunkZero: true },
  { iso: "AE", name: "United Arab Emirates", dial: "+971", lengths: [9], trunkZero: true },
  { iso: "BD", name: "Bangladesh", dial: "+880", lengths: [10], trunkZero: true },
  { iso: "BR", name: "Brazil", dial: "+55", lengths: [10, 11] },
  { iso: "CN", name: "China", dial: "+86", lengths: [11] },
  { iso: "FR", name: "France", dial: "+33", lengths: [9], trunkZero: true },
  { iso: "DE", name: "Germany", dial: "+49", lengths: [10, 11], trunkZero: true },
  { iso: "ID", name: "Indonesia", dial: "+62", lengths: [9, 10, 11], trunkZero: true },
  { iso: "IE", name: "Ireland", dial: "+353", lengths: [9], trunkZero: true },
  { iso: "IL", name: "Israel", dial: "+972", lengths: [9], trunkZero: true },
  { iso: "IT", name: "Italy", dial: "+39", lengths: [9, 10] },
  { iso: "JP", name: "Japan", dial: "+81", lengths: [9, 10], trunkZero: true },
  { iso: "KE", name: "Kenya", dial: "+254", lengths: [9], trunkZero: true },
  { iso: "MY", name: "Malaysia", dial: "+60", lengths: [9, 10], trunkZero: true },
  { iso: "MX", name: "Mexico", dial: "+52", lengths: [10] },
  { iso: "NL", name: "Netherlands", dial: "+31", lengths: [9], trunkZero: true },
  { iso: "NZ", name: "New Zealand", dial: "+64", lengths: [8, 9], trunkZero: true },
  { iso: "NG", name: "Nigeria", dial: "+234", lengths: [10], trunkZero: true },
  { iso: "PK", name: "Pakistan", dial: "+92", lengths: [10], trunkZero: true },
  { iso: "PH", name: "Philippines", dial: "+63", lengths: [10], trunkZero: true },
  { iso: "SA", name: "Saudi Arabia", dial: "+966", lengths: [9], trunkZero: true },
  { iso: "SG", name: "Singapore", dial: "+65", lengths: [8] },
  { iso: "ZA", name: "South Africa", dial: "+27", lengths: [9], trunkZero: true },
  { iso: "KR", name: "South Korea", dial: "+82", lengths: [9, 10], trunkZero: true },
  { iso: "ES", name: "Spain", dial: "+34", lengths: [9] },
  { iso: "LK", name: "Sri Lanka", dial: "+94", lengths: [9], trunkZero: true },
  { iso: "CH", name: "Switzerland", dial: "+41", lengths: [9], trunkZero: true },
  { iso: "TH", name: "Thailand", dial: "+66", lengths: [9], trunkZero: true },
];

/** Country assumed for a value saved without a dial code. */
const DEFAULT_ISO = "US";

const digitsOnly = (s: string) => s.replace(/\D/g, "");

export const countryByIso = (iso?: string): PhoneCountry =>
  PHONE_COUNTRIES.find(c => c.iso === iso) ??
  (PHONE_COUNTRIES.find(c => c.iso === DEFAULT_ISO) as PhoneCountry);

const maxLengthOf = (c: PhoneCountry) => Math.max(...c.lengths);

/** Split a stored value into its country and national number.
 *
 * A dial code not in the list above cannot be represented, so its digits are
 * kept as the national number under the default country — the length check then
 * flags it rather than the number being silently rewritten on save. */
export const parsePhone = (value?: string | null): { iso: string; national: string } => {
  const raw = (value ?? "").trim();
  if (!raw) return { iso: DEFAULT_ISO, national: "" };
  const digits = digitsOnly(raw);
  if (raw.startsWith("+")) {
    // Longest dial code wins, so +971 is not read as +97 or +9.
    const match = [...PHONE_COUNTRIES]
      .sort((a, b) => b.dial.length - a.dial.length)
      .find(c => digits.startsWith(digitsOnly(c.dial)));
    if (match) return { iso: match.iso, national: digits.slice(digitsOnly(match.dial).length) };
  }
  return { iso: DEFAULT_ISO, national: digits };
};

/** Clean whatever was typed or pasted into a national number for this country.
 *
 * `existing` is the number already in the box. It only ever raises the cap: a
 * number carried over from a country with longer formats survives a switch so
 * `validatePhone` can name its real length, and shrinks back under the cap as
 * digits are deleted. Without it, picking Singapore while holding a ten-digit
 * US number would silently drop two digits and call the result valid. */
export const normalizeNational = (country: PhoneCountry, raw: string, existing = ""): string => {
  let d = digitsOnly(raw);
  const cc = digitsOnly(country.dial);
  // Pasting a full "+91 98765 43210" into the number box should not keep the 91.
  // Only what was just typed is treated that way — an untouched number being
  // re-homed under a new country never had a dial code in it to begin with.
  if (d !== digitsOnly(existing) && d.length > maxLengthOf(country) && d.startsWith(cc)) {
    d = d.slice(cc.length);
  }
  if (country.trunkZero) d = d.replace(/^0+/, "");
  return d.slice(0, Math.max(maxLengthOf(country), digitsOnly(existing).length));
};

export const formatPhone = (iso: string, national: string): string => {
  const c = countryByIso(iso);
  return national ? `${c.dial} ${national}` : "";
};

/**
 * antd rule validator. Blank passes — the field is optional; make it required
 * with a separate `{ required: true }` rule where that is wanted.
 */
export const validatePhone = async (_rule: unknown, value?: string): Promise<void> => {
  const { iso, national } = parsePhone(value);
  if (!national) return;
  const country = countryByIso(iso);
  if (!country.lengths.includes(national.length)) {
    const expected = country.lengths.join(" or ");
    throw new Error(
      `${country.name} numbers are ${expected} digits — you entered ${national.length}`
    );
  }
};

type PhoneInputProps = {
  /** Supplied by Form.Item. */
  value?: string;
  onChange?: (value: string) => void;
  disabled?: boolean;
};

export const PhoneInput: React.FC<PhoneInputProps> = ({ value, onChange, disabled }) => {
  const { iso: valueIso, national } = parsePhone(value);

  // The picked country is held here rather than read back out of `value`, which
  // cannot represent every choice: an empty number formats to "" and +1 always
  // parses as the US, so both picks would snap back the instant they were made.
  const [iso, setIso] = useState(valueIso);
  const [seen, setSeen] = useState(value);
  if (seen !== value) {
    setSeen(value);
    // A value set from outside — form load, reset, a different profile — carries
    // its own dial code and wins. One we just emitted agrees with the pick and so
    // leaves Canada as Canada.
    if (countryByIso(iso).dial !== countryByIso(valueIso).dial) setIso(valueIso);
  }

  const country = countryByIso(iso);

  const emit = (nextIso: string, raw: string) => {
    const next = countryByIso(nextIso);
    setIso(next.iso);
    onChange?.(formatPhone(next.iso, normalizeNational(next, raw, national)));
  };

  return (
    <Input
      disabled={disabled}
      value={national}
      // The value is capped in normalizeNational() rather than with maxLength, so a
      // pasted number that still carries its dial code can be cleaned up
      // instead of being chopped to the first ten characters by the browser.
      onChange={e => emit(country.iso, e.target.value)}
      inputMode="tel"
      autoComplete="tel-national"
      placeholder={"9".repeat(maxLengthOf(country))}
      prefix={<PhoneOutlined className="text-slate-400 dark:text-slate-400" />}
      addonBefore={
        <Select
          value={country.iso}
          disabled={disabled}
          onChange={next => emit(next, national)}
          showSearch
          optionFilterProp="label"
          popupMatchSelectWidth={260}
          style={{ width: 104 }}
          aria-label="Country calling code"
          options={PHONE_COUNTRIES.map(c => ({
            value: c.iso,
            // Searchable by country name and by dial code ("india", "+91", "91").
            label: `${c.name} ${c.dial}`,
          }))}
          labelRender={opt => {
            const c = countryByIso(String(opt.value));
            return <span className="tabular-nums">{c.iso} {c.dial}</span>;
          }}
          optionRender={opt => {
            const c = countryByIso(String(opt.value));
            return (
              <span className="flex items-center justify-between gap-3">
                <span className="truncate">{c.name}</span>
                <span className="text-slate-400 tabular-nums shrink-0">{c.dial}</span>
              </span>
            );
          }}
        />
      }
    />
  );
};
