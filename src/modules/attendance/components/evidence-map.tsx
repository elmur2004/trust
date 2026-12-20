"use client";
import "leaflet/dist/leaflet.css";
import { Circle, CircleMarker, MapContainer, TileLayer } from "react-leaflet";

/** Site fence (gold) + best sample (ink) with its accuracy ring, for reviewing a check. */
export default function EvidenceMap({
  site,
  best,
  accuracyM,
  label,
}: {
  site: { lat: string; lng: string; radiusM: number };
  best: { lat: string; lng: string } | null;
  accuracyM: number | null;
  label: string;
}) {
  const center: [number, number] = [Number(site.lat), Number(site.lng)];
  return (
    <div
      role="region"
      aria-label={label}
      className="h-56 w-full overflow-hidden rounded-2xl border border-ink-200"
      dir="ltr"
    >
      <MapContainer center={center} zoom={16} scrollWheelZoom={false} className="h-full w-full">
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        <Circle
          center={center}
          radius={site.radiusM}
          className="geofence-circle"
          pathOptions={{ weight: 2, fillOpacity: 0.12 }}
        />
        {best ? (
          <>
            {accuracyM ? (
              <Circle
                center={[Number(best.lat), Number(best.lng)]}
                radius={accuracyM}
                className="evidence-accuracy"
                pathOptions={{ weight: 1, fillOpacity: 0.08 }}
              />
            ) : null}
            <CircleMarker
              center={[Number(best.lat), Number(best.lng)]}
              radius={6}
              className="evidence-point"
              pathOptions={{ weight: 2, fillOpacity: 1 }}
            />
          </>
        ) : null}
      </MapContainer>
    </div>
  );
}
