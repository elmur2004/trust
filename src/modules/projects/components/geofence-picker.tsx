"use client";
/**
 * Where the site is: search an address, paste a Google Maps link or coordinates, use the phone's location, drag or
 * click the pin, or type. The map is an aid only: every value can be typed when the tiles don't load.
 */
import { Crosshair, Search } from "lucide-react";
import dynamic from "next/dynamic";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { InlineError } from "@/components/trust/inline-error";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { normalizeNumberInput } from "@/lib/digits";
import type { MapPoint } from "@/lib/map-link";
import { fieldsPoint, RADIUS_MAX, RADIUS_MIN, radiusValue, searchPlace } from "../geofence";

const GeofenceMap = dynamic(() => import("./geofence-map"), {
  ssr: false,
  loading: () => <Skeleton className="h-72 w-full rounded-2xl" />,
});

export interface GeofenceValue {
  lat: string;
  lng: string;
  radiusM: string;
}

export function GeofencePicker({
  value,
  onChange,
}: {
  value: GeofenceValue;
  onChange: (patch: Partial<GeofenceValue>) => void;
}) {
  const t = useTranslations("projects.overview");
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState<"search" | "locate" | null>(null);
  const [places, setPlaces] = useState<(MapPoint & { label: string })[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const point = fieldsPoint(value.lat, value.lng);
  const radius = radiusValue(value.radiusM);

  const pick = (p: { lat: string; lng: string }) => {
    setError(null);
    setPlaces(null);
    onChange({ lat: p.lat, lng: p.lng });
  };

  const search = async () => {
    if (!q.trim() || busy) return;
    setBusy("search");
    setError(null);
    setPlaces(null);
    const r = await searchPlace(q);
    setBusy(null);
    if (r.kind === "point") pick(r.point);
    else if (r.kind === "places") setPlaces(r.places);
    else setError(t(`searchError.${r.code}`));
  };

  const locate = () => {
    if (!navigator.geolocation) return setError(t("locationError"));
    setBusy("locate");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setBusy(null);
        pick({ lat: pos.coords.latitude.toFixed(7), lng: pos.coords.longitude.toFixed(7) });
      },
      () => {
        setBusy(null);
        setError(t("locationError"));
      },
      { enableHighAccuracy: true, timeout: 15000 },
    );
  };

  return (
    <div className="space-y-3">
      <p className="text-sm font-medium text-ink-700">{t("geofence")}</p>
      <Field id="pe-search" label={t("searchLabel")} hint={t("searchHint")}>
        <div className="flex gap-2">
          <Input
            id="pe-search"
            value={q}
            maxLength={2000}
            dir="auto"
            onChange={(e) => setQ(e.target.value)}
            // inside the edit form: Enter searches, it does not save the project
            onKeyDown={(e) => {
              if (e.key !== "Enter") return;
              e.preventDefault();
              void search();
            }}
          />
          <Button type="button" variant="secondary" loading={busy === "search"} onClick={() => void search()}>
            <Search aria-hidden />
            {t("search")}
          </Button>
        </div>
      </Field>
      <div aria-live="polite">
        {places ? (
          places.length ? (
            <ul aria-label={t("results")} className="divide-y divide-ink-100 rounded-xl border border-ink-200">
              {places.map((p, i) => (
                <li key={`${p.lat},${p.lng},${i}`}>
                  <button
                    type="button"
                    onClick={() => pick(p)}
                    className="min-h-11 w-full px-3 py-2 text-start text-sm text-ink-900 hover:bg-ink-100 focus-visible:outline-2 focus-visible:outline-gold-500"
                  >
                    <bdi>{p.label}</bdi>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-ink-500">{t("noResults")}</p>
          )
        ) : null}
      </div>
      <InlineError error={error} />
      <GeofenceMap
        lat={point?.lat ?? null}
        lng={point?.lng ?? null}
        radiusM={radius}
        label={t("mapLabel")}
        onPick={(lat, lng) => pick({ lat, lng })}
      />
      <Button type="button" variant="secondary" size="sm" loading={busy === "locate"} onClick={locate}>
        <Crosshair aria-hidden />
        {busy === "locate" ? t("locating") : t("useMyLocation")}
      </Button>
      <div className="phone-pair gap-3 sm:grid-cols-2">
        <Field id="pe-lat" label={t("lat")}>
          <Input
            id="pe-lat"
            dir="ltr"
            inputMode="decimal"
            value={value.lat}
            onChange={(e) => onChange({ lat: normalizeNumberInput(e.target.value) })}
          />
        </Field>
        <Field id="pe-lng" label={t("lng")}>
          <Input
            id="pe-lng"
            dir="ltr"
            inputMode="decimal"
            value={value.lng}
            onChange={(e) => onChange({ lng: normalizeNumberInput(e.target.value) })}
          />
        </Field>
      </div>
      <Field id="pe-radius" label={t("radiusLabel")}>
        <div className="flex items-center gap-3">
          <input
            type="range"
            aria-label={t("radiusSlider")}
            min={RADIUS_MIN}
            max={RADIUS_MAX}
            step={5}
            value={radius}
            onChange={(e) => onChange({ radiusM: e.target.value })}
            className="h-11 min-w-0 flex-1 accent-ink-950"
          />
          <Input
            id="pe-radius"
            type="number"
            min={RADIUS_MIN}
            max={RADIUS_MAX}
            dir="ltr"
            className="w-24"
            value={value.radiusM}
            onChange={(e) => onChange({ radiusM: normalizeNumberInput(e.target.value) })}
          />
        </div>
      </Field>
    </div>
  );
}
